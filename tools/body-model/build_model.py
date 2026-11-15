"""Arma el maniquí de "Mi progreso" a partir del paquete Human Base Meshes v1.4.1 (Blender Studio y comunidad, CC0).

Uso (Blender 5.3 en modo fondo; el .blend del paquete nunca se guarda, solo se lee):
  blender -b <human_base_meshes_bundle.blend> --python tools/body-model/build_model.py -- <salida> [<renders>] [male|female]

Por sexo escribe en <salida>:
  body-<sexo>.bin          malla, UV, región por vértice, peso del brazo, oclusión y huesos (formato en el README)
  body-<sexo>-normal.webp  mapa de normales en espacio tangente con el detalle del nivel máximo del multires
Siempre vuelve a leer lo que escribió y lo compara (autochequeo del formato); con <renders>, además, renderiza esa
malla leída del archivo con su mapa. Con male o female arma uno solo.
"""

import gzip
import math
import os
import struct
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, kdtree
from mathutils.bvhtree import BVHTree

# --- Ajustes (medidos sobre el paquete v1.4.1; ver README) ---------------------------------------------------------
LEVEL = 1  # nivel del multires que se exporta: ~42k vértices y ~85k triángulos (el 2 son 338k triángulos: muy pesado)
TEX = 2048  # el mapa de normales; a 1024 la cara y las manos se ven blandas
WEBP_QUALITY = 90
ARM_DEG = 16.0  # ángulo final del brazo (hombro -> codo) con la vertical, como en la referencia
CLAVICLE_SHARE = 0.25  # parte del giro que hace la clavícula: todo en el hombro pellizca el deltoides
RIG_SCALE = 10.0  # escala de trabajo de los pesos automáticos (ver lower_arms)
UNDERBUST = {"male": 0.665, "female": 0.655}  # altura (fracción) que separa pecho de abdomen
GLUTE_NY = 0.2  # en la pelvis, glúteo = normal que mira hacia atrás más que esto
NECK_HALF = 0.075  # medio ancho máximo del cuello (m, para 1,69 m)
NECK_SLOPE = (0.6, 0.45)  # cuánto suben hacia la nuca el borde de abajo y el de arriba del cuello (dz/dy)
UV_FIT = 0.985  # las islas ocupan [0, 0,985]: la esquina libre lleva una normal plana para los ojos
FLAT_UV = 0.998
BAKE_EXTRUSION = (0.0015, 0.006)  # m: jaula por vértice, de lo mínimo a lo máximo (ver make_cage)
BAKE_MAX_RAY = 0.025
AO_DISTANCE = 0.12  # m
NIPPLE_R = {"male": (0.016, 0.032), "female": (0.022, 0.042)}  # radio alisado del todo y radio donde ya no toca (m)
END_RATIO = 0.3  # cara, manos y pies: lo que queda de sus caras (ver decimate_ends)
EYE_KEEP = 0.028  # m: alrededor del centro de cada ojo la malla no se toca
FINGER_CURL = (0.5, 26.0)  # dónde arrancan a cerrar los dedos (fracción de la mano desde la muñeca) y el giro en la punta (°)

MAGIC = b"GBMB"
VERSION = 2  # 2: suma las tangentes (15/11/2026)

# Grupos de caras (.sculpt_face_set) del cuerpo realista; los dos sexos tienen los mismos ids (lo verifica el script).
PARTS = ("head", "torso", "abdomen", "pelvis", "upper_arm", "forearm", "hand", "thigh", "calf", "foot")
PART_OF_FACE_SET = {}
for _ids, _part in (
    ((17, 22, 2, 3, 4, 5, 7, 8), "head"),  # cabeza y cuello, cara, párpados, orejas, nariz, boca
    ((1,), "torso"),  # pecho, espalda y abdomen alto (z de 0,63 a 0,92 de la altura)
    ((19,), "abdomen"),  # franja baja del abdomen y la cintura
    ((18,), "pelvis"),  # pelvis con glúteos y entrepierna
    ((20, 21), "upper_arm"),
    ((11, 12), "forearm"),
    ((9, 10, *range(64, 104)), "hand"),  # palma y falanges con uñas
    ((23, 24), "thigh"),
    ((15, 16), "calf"),
    ((13, 14, *range(25, 64)), "foot"),  # pie, dedos y uñas
):
    for _i in _ids:
        PART_OF_FACE_SET[_i] = _part

# Regiones exportadas. "_l" = lado izquierdo del cuerpo (+X). La 0 tiene que ser la cabeza: los ojos caen ahí solos.
REGIONS = (
    "head", "neck", "chest", "abdomen", "pelvis", "glute_l", "glute_r",
    "upper_arm_l", "upper_arm_r", "forearm_l", "forearm_r", "hand_l", "hand_r",
    "thigh_l", "thigh_r", "calf_l", "calf_r", "foot_l", "foot_r",
)  # fmt: skip
REG = {n: i for i, n in enumerate(REGIONS)}
ARM_GROUPS = ("upper_arm", "forearm", "hand")


# --- Utilidades ------------------------------------------------------------------------------------------------------
def scene():
    return bpy.context.scene


def link(obj):
    scene().collection.objects.link(obj)
    return obj


def depsgraph():
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    return dg


def selected(active, objs):
    vl = bpy.context.view_layer
    vl.update()  # después de borrar objetos, sin esto la lista puede traer un None hasta que se resincroniza
    for o in vl.objects:
        if o:
            o.select_set(False)
    for o in objs:
        o.select_set(True)
    vl.objects.active = active
    return bpy.context.temp_override(
        active_object=active, object=active, selected_objects=objs, selected_editable_objects=objs
    )


def get(seq, prop, dtype, width=1):
    a = np.empty(len(seq) * width, dtype)
    seq.foreach_get(prop, a)
    return a.reshape(-1, width) if width > 1 else a


def coords(me):
    return get(me.vertices, "co", np.float64, 3)


def corner_verts(me):
    return get(me.loops, "vertex_index", np.int64)


def uvs(me):
    return get(me.uv_layers["UVMap"].data, "uv", np.float64, 2)


def set_uvs(me, uv):
    me.uv_layers["UVMap"].data.foreach_set("uv", np.ascontiguousarray(uv, np.float32).ravel())


def new_material(name):
    mat = bpy.data.materials.new(name)
    if not getattr(mat, "use_nodes", True):  # en 5.x los materiales siempre usan nodos
        mat.use_nodes = True
    return mat, mat.node_tree


# --- 1) Malla baja: el multires aplicado en LEVEL ---------------------------------------------------------------------
def make_low(sex):
    src = bpy.data.objects[f"GEO-body_{sex}_realistic"]
    hi = link(src.copy())  # comparte la malla con el original, que no se toca
    hi.name = f"hi_{sex}"
    hi.parent = None
    hi.matrix_world = Matrix.Identity(4)  # coordenadas locales: el cuerpo ya viene centrado en x = 0
    mr = next(m for m in hi.modifiers if m.type == "MULTIRES")
    mr.levels = LEVEL
    low = link(bpy.data.objects.new(f"low_{sex}", bpy.data.meshes.new_from_object(hi.evaluated_get(depsgraph()))))
    me = low.data
    for name in ("custom_normal", "sharp_face", "sharp_edge", ".sculpt_mask"):
        a = me.attributes.get(name)
        if a:  # normales a medida o caras planas: el cliente calcula normales lisas y el horneado tiene que coincidir
            me.attributes.remove(a)
    me.shade_smooth()
    return src, hi, low, mr.total_levels


def decimate_ends(src, low):
    """Menos vértices en la cara, las manos y los pies: son dos tercios de la malla y no se deforman (el detalle lo da
    el mapa de normales). Se dejan enteros el cuello (tiene la cinta del cuello), los párpados alrededor de los ojos
    (si no, el globo asoma) y una franja de dos anillos contra el resto del cuerpo (ahí la malla tiene que seguir
    siendo la misma de los dos lados del borde). Simétrico en x. Devuelve los vértices antes y después."""
    me = low.data
    n0 = len(me.vertices)
    co = coords(me)
    fs = get(me.attributes[".sculpt_face_set"].data, "value", np.int64)
    part = np.array([PART_OF_FACE_SET.get(int(i), "torso") for i in fs])
    ends = np.isin(part, ("head", "hand", "foot"))
    ls = get(me.polygons, "loop_start", np.int64)
    lt = get(me.polygons, "loop_total", np.int64)
    cv = corner_verts(me)
    face_of_corner = np.repeat(np.arange(len(fs)), lt)
    # Vértices que tocan alguna cara del resto del cuerpo, y dos anillos alrededor.
    keep_v = np.zeros(len(co), bool)
    keep_v[cv[~ends[face_of_corner]]] = True
    e = get(me.edges, "vertices", np.int64, 2)
    for _ in range(2):
        grow = keep_v.copy()
        grow[e[keep_v[e[:, 0]], 1]] = True
        grow[e[keep_v[e[:, 1]], 0]] = True
        keep_v = grow
    face_ok = ends & ~np.logical_or.reduceat(keep_v[cv], ls)
    center = np.add.reduceat(co[cv], ls) / lt[:, None]
    face_pts = co[cv[fs[face_of_corner] == 22]]
    chin = face_pts[face_pts[:, 2].argmin()]
    # El cuello entero (con el plano de arriba de compute_regions, que sube hacia la nuca) y un centímetro más.
    face_ok &= ~((part == "head") & (center[:, 2] < chin[2] + 0.01 + NECK_SLOPE[1] * (center[:, 1] - chin[1])))
    to_body = src.matrix_world.inverted()
    for eye in (c for c in src.children if c.type == "MESH"):
        c = to_body @ eye.matrix_world @ (sum((Vector(b) for b in eye.bound_box), Vector()) / 8)
        face_ok &= np.linalg.norm(center - np.array(c), axis=1) > EYE_KEEP
    with selected(low, [low]):
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_mode(type="FACE")
        bpy.ops.mesh.select_all(action="DESELECT")
        bm = bmesh.from_edit_mesh(me)  # la selección por caras se pone acá: en modo objeto no llega bien
        bm.faces.ensure_lookup_table()
        for i in np.flatnonzero(face_ok).tolist():
            bm.faces[i].select_set(True)
        bmesh.update_edit_mesh(me)
        bpy.ops.mesh.decimate(ratio=END_RATIO, use_symmetry=True, symmetry_axis="X")
        bpy.ops.mesh.select_all(action="DESELECT")
        bpy.ops.object.mode_set(mode="OBJECT")
    me.shade_smooth()
    return n0, len(me.vertices)


# --- 2) Regiones y articulaciones desde los grupos de caras ---------------------------------------------------------
def face_set_info(me):
    fs = get(me.attributes[".sculpt_face_set"].data, "value", np.int64)
    unknown = sorted(set(fs.tolist()) - set(PART_OF_FACE_SET))
    if unknown:
        raise RuntimeError(f"grupos de caras desconocidos (¿otra versión del paquete?): {unknown}")
    lut = np.full(fs.max() + 1, -1)
    for k, p in PART_OF_FACE_SET.items():
        if k <= fs.max():
            lut[k] = PARTS.index(p)
    face_of_corner = np.repeat(np.arange(len(fs)), get(me.polygons, "loop_total", np.int64))
    cv = corner_verts(me)
    counts = np.zeros((len(me.vertices), len(PARTS)), np.int32)
    np.add.at(counts, (cv, lut[fs[face_of_corner]]), 1)
    touches_fs = lambda i: np.isin(np.arange(len(me.vertices)), cv[fs[face_of_corner] == i])  # noqa: E731
    return counts, touches_fs


def compute_regions(me, counts, touches_fs, sex):
    co = coords(me)
    nrm = get(me.vertices, "normal", np.float64, 3)
    part = counts.argmax(1)  # el grupo con más caras alrededor del vértice
    P = {p: part == i for i, p in enumerate(PARTS)}
    z0, z1 = co[:, 2].min(), co[:, 2].max()
    H = z1 - z0
    left = co[:, 0] > 0
    R = np.zeros(len(co), np.uint8)

    def by_side(base, mask):
        R[mask] = np.where(left[mask], REG[base + "_l"], REG[base + "_r"])

    R[P["head"]] = REG["head"]
    R[P["torso"]] = np.where(co[P["torso"], 2] < z0 + UNDERBUST[sex] * H, REG["abdomen"], REG["chest"])
    R[P["abdomen"]] = REG["abdomen"]
    R[P["pelvis"]] = REG["pelvis"]
    by_side("glute", P["pelvis"] & (nrm[:, 1] > GLUTE_NY))  # +y es atrás
    for base in ("upper_arm", "forearm", "hand", "thigh", "calf", "foot"):
        by_side(base, P[base])

    # Cuello: entre dos planos que suben hacia la nuca, del mentón (abajo de la cara) a la horquilla del esternón
    # (lo más bajo del grupo cabeza), y sin salirse hacia los trapecios.
    face, headset = touches_fs(22), touches_fs(17)
    chin = co[face][co[face][:, 2].argmin()]
    notch = co[headset][co[headset][:, 2].argmin()]
    z_lo = notch[2] + NECK_SLOPE[0] * (co[:, 1] - notch[1])
    z_hi = chin[2] + NECK_SLOPE[1] * (co[:, 1] - chin[1])
    neck = (P["head"] | P["torso"]) & (co[:, 2] > z_lo) & (co[:, 2] < z_hi)
    neck &= np.abs(co[:, 0]) < NECK_HALF * H / 1.69
    R[neck] = REG["neck"]
    R[P["torso"] & (co[:, 2] >= z_hi)] = REG["head"]  # el grupo del tronco tiene unas caras sueltas en la nuca
    R[P["head"] & (co[:, 2] < z_hi) & ~neck] = REG["chest"]  # y el de la cabeza baja hasta las clavículas
    return R, chin


def compute_joints(me, counts, chin):
    co = coords(me)
    T = counts > 0
    J = {}

    def ring(a, b, mask):
        m = T[:, PARTS.index(a)] & T[:, PARTS.index(b)] & mask
        if m.sum() < 8:
            raise RuntimeError(f"no se encontró el borde {a}/{b}")
        return Vector(co[m].mean(0))

    for s, sign in (("l", 1), ("r", -1)):
        side = co[:, 0] * sign > 0
        J[f"shoulder_{s}"] = ring("torso", "upper_arm", side)
        J[f"elbow_{s}"] = ring("upper_arm", "forearm", side)
        J[f"wrist_{s}"] = ring("forearm", "hand", side)
        hand = T[:, PARTS.index("hand")] & side
        J[f"hand_tip_{s}"] = Vector(co[hand][np.linalg.norm(co[hand] - J[f"wrist_{s}"], axis=1).argmax()])
        J[f"hip_{s}"] = ring("pelvis", "thigh", side)
        J[f"knee_{s}"] = ring("thigh", "calf", side)
        J[f"ankle_{s}"] = ring("calf", "foot", side)
        foot = T[:, PARTS.index("foot")] & side
        J[f"toe_{s}"] = Vector(co[foot][co[foot][:, 1].argmin()])
        sh = J[f"shoulder_{s}"]
        # Articulación esternoclavicular: adelante y abajo del hombro, casi en el medio.
        J[f"sc_{s}"] = Vector((sign * 0.025, sh.y - 0.03, sh.z - 0.03))
    torso = T[:, PARTS.index("torso")]
    cy = float(co[torso][:, 1].mean())
    hip_z = (J["hip_l"].z + J["hip_r"].z) / 2
    J["pelvis"] = Vector((0, cy, hip_z + 0.06))
    J["chest"] = Vector((0, cy, J["shoulder_l"].z - 0.06))
    J["neck_top"] = Vector((0, chin[1] + 0.07, chin[2] + 0.02))
    J["head_top"] = Vector((0, chin[1] + 0.07, co[:, 2].max()))
    return J


# --- 2b) Maniquí, no lámina de anatomía: sin pezones ------------------------------------------------------------------
def find_nipples(me):
    """El relieve más puntiagudo de cada lado del pecho, medido sobre la malla fina (en el hombre el pezón no es lo
    más adelantado del pectoral)."""
    co = coords(me)
    nrm = get(me.vertices, "normal", np.float64, 3)
    e = get(me.edges, "vertices", np.int64, 2)
    a, b = e[:, 0], e[:, 1]
    n = len(co)
    deg = np.maximum(np.bincount(a, minlength=n) + np.bincount(b, minlength=n), 1)
    avg = lambda f: (np.bincount(a, f[b], n) + np.bincount(b, f[a], n)) / deg  # noqa: E731
    bump = np.einsum("ij,ij->i", co - np.stack([avg(co[:, i]) for i in range(3)], 1), nrm)  # > 0 donde sobresale
    for _ in range(4):
        bump = avg(bump)  # sin el ruido fino de la escultura
    z0 = co[:, 2].min()
    H = co[:, 2].max() - z0
    band = (co[:, 2] > z0 + 0.66 * H) & (co[:, 2] < z0 + 0.78 * H) & (nrm[:, 1] < -0.5)  # adelante: -y
    out = []
    for sign in (1, -1):
        m = band & (co[:, 0] * sign > 0.04 * H / 1.69) & (co[:, 0] * sign < 0.16 * H / 1.69)
        out.append(co[m][bump[m].argmax()])
    return out


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def flatten_spots(me, centers, r_in, r_out):
    """Borra el relieve alrededor de cada centro: ajusta una superficie cuadrática al anillo de piel de afuera y lleva
    lo de adentro sobre ella. La curva del busto o del pectoral queda; el pezón no. Devuelve cuánto se movió (m).
    Un alisado iterativo (Taubin) apenas lo bajaba medio milímetro: conserva los relieves de ese tamaño."""
    co = coords(me)
    moved = 0.0
    for c in centers:
        p = co - c
        near = np.linalg.norm(p, axis=1) < r_out * 1.4
        n = get(me.vertices, "normal", np.float64, 3)[near].mean(0)
        n /= np.linalg.norm(n)
        t1 = np.cross(n, (0.0, 0.0, 1.0))
        t1 /= np.linalg.norm(t1)
        t2 = np.cross(n, t1)
        u, v, h = p @ t1, p @ t2, p @ n
        r = np.hypot(u, v)
        ring = near & (r > r_in) & (r < r_out * 1.4)
        A = np.stack([np.ones_like(u), u, v, u * u, u * v, v * v], 1)
        coef = np.linalg.lstsq(A[ring], h[ring], rcond=None)[0]
        w = np.where(near, 1 - smoothstep(r_in, r_out, r), 0.0)
        dh = w * (A @ coef - h)
        co += dh[:, None] * n
        moved = max(moved, float(np.abs(dh).max()))
    me.vertices.foreach_set("co", co.astype(np.float32).ravel())
    me.update()
    return moved


def make_high(hi):
    """El nivel máximo del multires como malla común, para poder alisarla igual que la baja antes de hornear."""
    mr = next(m for m in hi.modifiers if m.type == "MULTIRES")
    mr.levels = mr.total_levels
    return link(bpy.data.objects.new(hi.name + "_mesh", bpy.data.meshes.new_from_object(hi.evaluated_get(depsgraph()))))


def symmetrize(me):
    """Promedia cada vértice con su espejo (x -> -x): el escaneo es asimétrico (en la mujer, un pecho más grande y más
    bajo que el otro, hasta 7,6 mm). El espejo sale de las UV y no de la posición: la mitad derecha usa las mismas UV que
    la izquierda dos baldosas UDIM más abajo, en todos los niveles del multires (la posición no sirve: la asimetría es
    más grande que la distancia entre vértices del nivel fino). Devuelve cuánto se movió lo que más se movió (m)."""
    co = coords(me)
    cv = corner_verts(me)
    uv = uvs(me)
    tree = kdtree.KDTree(len(uv))
    for i, (u, v) in enumerate(uv.tolist()):
        tree.insert((u, v, 0.0), i)
    tree.balance()
    first = np.full(len(co), -1)
    first[cv[::-1]] = np.arange(len(cv))[::-1]
    mirror = np.empty(len(co), np.int64)
    for i, c in enumerate(first.tolist()):
        u, v = uv[c]
        _, k, d = tree.find((u, v - 2 if v >= 2 else v + 2, 0.0))
        if d > 1e-4:
            raise RuntimeError(f"vértice {i} sin espejo en las UV (¿otra versión del paquete?)")
        mirror[i] = cv[k]
    if not (mirror[mirror] == np.arange(len(co))).all():
        raise RuntimeError("el espejo de las UV no es simétrico")
    out = 0.5 * (co + co[mirror] * (-1.0, 1.0, 1.0))
    out[mirror == np.arange(len(co)), 0] = 0.0  # la línea media queda en x = 0
    me.vertices.foreach_set("co", out.astype(np.float32).ravel())
    me.update()
    return float(np.abs(out - co).max())


# --- 3) UV en un solo mapa y horneado de normales ---------------------------------------------------------------------
def weld_uvs(me, tol=1e-4):
    """Une las UV casi iguales de cada vértice. El multires las subdivide con ruido de coma flotante por esquina, y el
    empaquetador (y la exportación) veían miles de islas sueltas: el mapa quedaba usado al 6 %."""
    uv = uvs(me)
    cv = corner_verts(me)
    order = np.argsort(cv, kind="stable")
    bounds = np.flatnonzero(np.diff(cv[order])) + 1
    for group in np.split(order, bounds):
        reps = []
        for c in group.tolist():
            for r in reps:
                if abs(uv[c, 0] - uv[r, 0]) < tol and abs(uv[c, 1] - uv[r, 1]) < tol:
                    uv[c] = uv[r]
                    break
            else:
                reps.append(c)
    set_uvs(me, uv)


def pack_uvs(low):
    # Las UV del paquete son UDIM (24 baldosas de 0 a 9 en u y de 0 a 4 en v). Empaquetadas desde sus coordenadas
    # originales caen en la baldosa 0; si antes se escalan, el empaquetador las deja en su caja y no llena el mapa.
    weld_uvs(low.data)
    scene().tool_settings.use_uv_select_sync = False  # con la selección sincronizada se cae en modo fondo
    with selected(low, [low]):
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.pack_islands(
            udim_source="CLOSEST_UDIM", rotate=True, scale=True,
            margin_method="FRACTION", margin=0.006, shape_method="CONCAVE",
        )  # fmt: skip
        bpy.ops.object.mode_set(mode="OBJECT")
    uv = uvs(low.data)
    if uv.min() < 0 or uv.max() > 1:
        raise RuntimeError(f"las UV no quedaron en [0, 1]: {uv.min()} .. {uv.max()}")
    set_uvs(low.data, uv * UV_FIT)


def uv_coverage(me):
    uv = uvs(me)
    ls = get(me.polygons, "loop_start", np.int64)
    lt = get(me.polygons, "loop_total", np.int64)
    area = 0.0
    for s, n in zip(ls.tolist(), lt.tolist()):
        x, y = uv[s : s + n, 0], uv[s : s + n, 1]
        area += 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))
    return area


def make_cage(hi, low):
    """Jaula del horneado: la malla baja corrida hacia afuera, por vértice, apenas más que lo que la fina sobresale ahí.
    Con una extrusión pareja de 6 mm, en los pliegues (debajo de los glúteos, la axila, la ingle) el rayo arrancaba
    adentro de la otra cara del pliegue y el mapa salía en dientes de sierra; ahí la fina queda adentro de la baja, así
    que la jaula queda a 1,5 mm."""
    me = low.data
    co = coords(me)
    nrm = get(me.vertices, "normal", np.float64, 3)
    tree = BVHTree.FromObject(hi, depsgraph())
    out = np.zeros(len(co))
    for i, (p, n) in enumerate(zip(co.tolist(), nrm.tolist())):
        q = tree.find_nearest(p)[0]
        if q is not None:
            out[i] = max(0.0, (q[0] - p[0]) * n[0] + (q[1] - p[1]) * n[1] + (q[2] - p[2]) * n[2])
    e = get(me.edges, "vertices", np.int64, 2)
    for _ in range(2):  # lo que sobresale un vecino también cuenta: la cara entre los dos lo cruza
        grown = out.copy()
        np.maximum.at(grown, e[:, 0], out[e[:, 1]])
        np.maximum.at(grown, e[:, 1], out[e[:, 0]])
        out = grown
    ext = np.clip(out + BAKE_EXTRUSION[0], *BAKE_EXTRUSION)
    cage = link(bpy.data.objects.new(low.name + "_cage", me.copy()))
    cage.data.vertices.foreach_set("co", (co + nrm * ext[:, None]).astype(np.float32).ravel())
    cage.data.update()
    print(f"jaula: extrusión mediana {np.median(ext) * 1000:.1f} mm, al tope {np.mean(ext >= BAKE_EXTRUSION[1]):.1%}")
    return cage


def bake_normals(sex, hi, low):
    cage = make_cage(hi, low)
    img = bpy.data.images.new(f"normal_{sex}", TEX, TEX, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    mat, nt = new_material(f"bake_{sex}")
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = img
    nt.nodes.active = node
    low.data.materials.clear()
    low.data.materials.append(mat)
    sc = scene()
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 8
    t = time.time()
    with selected(low, [hi, low]):
        bpy.ops.object.bake(
            type="NORMAL", normal_space="TANGENT", use_selected_to_active=True,
            use_cage=True, cage_object=cage.name, max_ray_distance=BAKE_MAX_RAY,
            # EXTEND y no "caras vecinas": las mitades izquierda y derecha son islas espejadas y ese margen copia
            # píxeles de la otra isla, que tiene la tangente al revés.
            margin=8, margin_type="EXTEND", target="IMAGE_TEXTURES", use_clear=True,
        )  # fmt: skip
    print(f"[{sex}] horneado de normales {TEX}px: {time.time() - t:.1f} s")
    # Esquina de arriba a la derecha: normal plana (0,5; 0,5; 1) para los ojos (fila 0 = abajo en Blender).
    px = np.empty(TEX * TEX * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(TEX, TEX, 4)
    k = int(TEX * (1 - FLAT_UV)) + 4
    px[TEX - k :, TEX - k :] = (0.5, 0.5, 1.0, 1.0)
    img.pixels.foreach_set(px.ravel())
    low.data.materials.clear()
    bpy.data.objects.remove(cage)
    return img


# --- 4) Brazos abajo: armadura simple, pesos automáticos y pose aplicada ----------------------------------------------
def build_rig(J):
    rig = link(bpy.data.objects.new("rig", bpy.data.armatures.new("rig")))
    with selected(rig, [rig]):
        bpy.ops.object.mode_set(mode="EDIT")
        eb = rig.data.edit_bones

        def bone(name, a, b, parent=None):
            e = eb.new(name)
            e.head, e.tail = J[a], J[b]
            if parent:
                e.parent = eb[parent]

        bone("spine", "pelvis", "chest")
        bone("neck", "chest", "neck_top", "spine")
        bone("head", "neck_top", "head_top", "neck")
        for s in "lr":
            bone(f"clavicle_{s}", f"sc_{s}", f"shoulder_{s}", "spine")
            bone(f"upper_arm_{s}", f"shoulder_{s}", f"elbow_{s}", f"clavicle_{s}")
            bone(f"forearm_{s}", f"elbow_{s}", f"wrist_{s}", f"upper_arm_{s}")
            bone(f"hand_{s}", f"wrist_{s}", f"hand_tip_{s}", f"forearm_{s}")
            bone(f"thigh_{s}", f"hip_{s}", f"knee_{s}", "spine")
            bone(f"shin_{s}", f"knee_{s}", f"ankle_{s}", f"thigh_{s}")
            bone(f"foot_{s}", f"ankle_{s}", f"toe_{s}", f"shin_{s}")
        bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def lower_arms(sex, low, J0):
    # Todo este paso se hace 10 veces más grande: a escala real (1,6 m) los pesos por difusión de calor del cuerpo de
    # mujer fallan ("Bone Heat Weighting: failed to find solution") y dejan todos los vértices sin peso.
    me = low.data
    me.transform(Matrix.Scale(RIG_SCALE, 4))
    J = {k: v * RIG_SCALE for k, v in J0.items()}
    rig = build_rig(J)
    with selected(rig, [low, rig]):
        bpy.ops.object.parent_set(type="ARMATURE_AUTO")  # pesos por difusión de calor
    names = [g.name for g in low.vertex_groups]
    W = np.zeros((len(me.vertices), len(names)))
    for v in me.vertices:
        for g in v.groups:
            W[v.index, g.group] = g.weight
    total = W.sum(1)
    unweighted = int((total <= 1e-6).sum())
    if unweighted:
        # Los pesos automáticos no encontraron solución para algún hueso: esos vértices no se moverían.
        raise RuntimeError(f"[{sex}] {unweighted} vértices sin peso: probar pesos por distancia (ver README)")
    empty = [n for i, n in enumerate(names) if W[:, i].max() < 0.5]
    if empty:  # un hueso sin vértices propios: el giro arrastraría la piel de otro
        raise RuntimeError(f"[{sex}] huesos sin pesos: {empty}")
    arm_cols = [i for i, n in enumerate(names) if n.rsplit("_", 1)[0] in ARM_GROUPS]
    arm_w = W[:, arm_cols].sum(1) / total

    down = Vector((0, 0, -1))
    for s in "lr":
        d = (J[f"elbow_{s}"] - J[f"shoulder_{s}"]).normalized()
        th0 = d.angle(down)
        delta = th0 - math.radians(ARM_DEG)
        axis = d.cross(down).normalized()
        for bone_name, share in ((f"clavicle_{s}", CLAVICLE_SHARE), (f"upper_arm_{s}", 1 - CLAVICLE_SHARE)):
            pb = rig.pose.bones[bone_name]
            pivot = pb.head.copy()
            R = Matrix.Translation(pivot) @ Matrix.Rotation(delta * share, 4, axis) @ Matrix.Translation(-pivot)
            pb.matrix = R @ pb.matrix
            bpy.context.view_layer.update()
        print(f"[{sex}] brazo {s}: de {math.degrees(th0):.1f}° a {ARM_DEG:.1f}° de la vertical")
    bones = {pb.name: (pb.head / RIG_SCALE, pb.tail / RIG_SCALE) for pb in rig.pose.bones}
    for s in "lr":
        u = bones[f"upper_arm_{s}"]
        ang = math.degrees((u[1] - u[0]).angle(down))
        assert abs(ang - ARM_DEG) < 0.5, f"ángulo del brazo {s}: {ang:.2f}"

    ev = low.evaluated_get(depsgraph())
    posed = coords(ev.data) / RIG_SCALE
    for m in list(low.modifiers):
        low.modifiers.remove(m)
    low.parent = None
    low.matrix_world = Matrix.Identity(4)
    me.vertices.foreach_set("co", posed.astype(np.float32).ravel())
    me.update()
    for g in list(low.vertex_groups):
        low.vertex_groups.remove(g)
    bpy.data.objects.remove(rig)
    return arm_w, bones


def curl_fingers(me, region, bones):
    """Los dedos un poco cerrados hacia la palma: en la pose del paquete quedan abiertos en abanico y de perfil
    asomaban delante del muslo como garras. Cada punto de los dedos gira alrededor de la línea de los nudillos un ángulo
    que crece hacia la punta (un arco, no una bisagra). La palma mira al muslo: hacia ahí cierran."""
    co = coords(me)
    for s, sign in (("l", 1.0), ("r", -1.0)):
        w, tip = (np.array(p, np.float64) for p in bones[f"hand_{s}"])
        hand = region[: len(co)] == REG[f"hand_{s}"]
        p = co[hand]
        length = np.linalg.norm(tip - w)
        a = (tip - w) / length
        n = np.linalg.svd(p - p.mean(0), full_matrices=False)[2][2]  # el eje más corto de la mano: la palma
        n -= a * (n @ a)
        n /= np.linalg.norm(n)
        if n[0] * sign > 0:
            n = -n  # hacia el cuerpo
        k = np.cross(a, n)
        knuckle = w + a * FINGER_CURL[0] * length
        t = (p - w) @ a / length
        th = np.radians(FINGER_CURL[1]) * smoothstep(FINGER_CURL[0], 1.0, t) ** 1.5
        q = p - knuckle
        c, sn = np.cos(th)[:, None], np.sin(th)[:, None]
        q = q * c + np.cross(k, q) * sn + k * (q @ k)[:, None] * (1 - c)  # Rodrigues
        co[hand] = knuckle + q
        qt = tip - knuckle  # la punta del hueso de la mano sigue a la del dedo
        ct, st = math.cos(math.radians(FINGER_CURL[1])), math.sin(math.radians(FINGER_CURL[1]))
        bones[f"hand_{s}"] = (bones[f"hand_{s}"][0], Vector(knuckle + qt * ct + np.cross(k, qt) * st + k * (qt @ k) * (1 - ct)))
    me.vertices.foreach_set("co", co.astype(np.float32).ravel())
    me.update()


# --- 5) Ojos, oclusión y exportación ----------------------------------------------------------------------------------
def add_eyes(src, low, region):
    n_body = len(low.data.vertices)
    bm = bmesh.new()
    bm.from_mesh(low.data)
    to_body = src.matrix_world.inverted()
    for eye in sorted((c for c in src.children if c.type == "MESH"), key=lambda c: c.name):
        m = eye.data.copy()
        m.transform(to_body @ eye.matrix_world)
        bm.from_mesh(m)  # se agrega al final; atributos que el ojo no tiene quedan en 0
        bpy.data.meshes.remove(m)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])  # MikkTSpace no acepta más de 4 lados
    bm.to_mesh(low.data)
    bm.free()
    me = low.data
    me.shade_smooth()
    nv = len(me.vertices)
    # Los ojos van con UV constante en la esquina plana: sin relieve.
    cv = corner_verts(me)
    uv = uvs(me)
    uv[cv >= n_body] = FLAT_UV
    set_uvs(me, uv)
    return np.concatenate([region, np.full(nv - n_body, REG["head"], np.uint8)]), nv - n_body


def bake_ao(sex, low):
    me = low.data
    ca = me.color_attributes.new("ao", "BYTE_COLOR", "POINT")
    me.color_attributes.active_color = ca
    sc = scene()
    if sc.world is None:
        sc.world = bpy.data.worlds.new("ao")
    sc.world.light_settings.distance = AO_DISTANCE
    sc.cycles.samples = 128
    t = time.time()
    with selected(low, [low]):
        bpy.ops.object.bake(type="AO", target="VERTEX_COLORS", use_selected_to_active=False)
    print(f"[{sex}] oclusión por vértice: {time.time() - t:.1f} s")
    ao = get(me.color_attributes["ao"].data, "color", np.float64, 4)[:, 0]
    me.color_attributes.remove(me.color_attributes["ao"])
    return ao


def export(path, me, region, arm_w, ao, bones):
    """Escribe el binario (ver README). Ejes de salida: metros, Y arriba, el cuerpo mira a +Z, pies en Y = 0."""
    co = coords(me)
    torso = np.isin(region, [REG[n] for n in ("chest", "abdomen", "pelvis", "glute_l", "glute_r")])
    off = np.array([
        (co[torso, 0].min() + co[torso, 0].max()) / 2,
        (co[torso, 1].min() + co[torso, 1].max()) / 2,
        co[:, 2].min(),
    ])  # fmt: skip
    to_y_up = lambda p: np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)  # noqa: E731  (x, z, -y)
    pos = to_y_up(co - off)
    lo = pos.min(0)
    size = pos.max(0) - lo
    height = float(size[1])
    qpos = np.round((pos - lo) / size * 65535).astype("<u2")

    # Una UV por vértice: los vértices de una costura de UV se duplican al final y apuntan a su original.
    cv = corner_verts(me)
    quv = np.round(np.clip(uvs(me), 0, 1) * 65535).astype(np.int64)
    key = quv[:, 0] << 16 | quv[:, 1]
    nu = len(co)
    first = np.full(nu, -1, np.int64)
    dup_of, dup_key, dup_index = [], [], {}
    corner_id = np.empty(len(cv), np.int64)
    for c, (v, k) in enumerate(zip(cv.tolist(), key.tolist())):
        if first[v] < 0:
            first[v] = k
        if first[v] == k:
            corner_id[c] = v
            continue
        i = dup_index.get((v, k))
        if i is None:
            i = dup_index[(v, k)] = nu + len(dup_of)
            dup_of.append(v)
            dup_key.append(k)
        corner_id[c] = i
    assert (first >= 0).all(), "hay vértices sueltos"
    keys = np.concatenate([first, np.array(dup_key, np.int64)])
    quv_all = np.stack([keys >> 16, keys & 0xFFFF], 1).astype("<u2")
    nv = len(keys)
    tan = vertex_tangents(me, corner_id, nv)
    me.calc_loop_triangles()
    tri = corner_id[get(me.loop_triangles, "loops", np.int64, 3)]
    nt = len(tri)
    wide = nv > 65535
    idx_t = "<u4" if wide else "<u2"

    names = "\n".join([*REGIONS, *bones]).encode("utf-8")
    bone_arr = np.array(
        [[*to_y_up(np.array(h) - off), *to_y_up(np.array(t) - off)] for h, t in bones.values()], "<f4"
    )
    header = struct.pack(
        "<4sHHIIIHHIf3f3fII",
        MAGIC, VERSION, 1 if wide else 0, nv, nu, nt, len(REGIONS), len(bones), len(names), height, *lo, *size, 0, 0,
    )  # fmt: skip
    assert len(header) == 64
    parts = [
        header,
        qpos.tobytes(),
        quv_all.tobytes(),
        np.round(tan * 127).astype("i1").tobytes(),
        np.array(dup_of, idx_t).tobytes(),
        tri.astype(idx_t).tobytes(),
        region.astype("u1").tobytes(),
        np.round(np.clip(arm_w, 0, 1) * 255).astype("u1").tobytes(),
        np.round(np.clip(ao, 0, 1) * 255).astype("u1").tobytes(),
        bone_arr.tobytes(),
        names,
    ]
    data = b"".join(p + b"\0" * (-len(p) % 4) for p in parts)
    with open(path, "wb") as f:
        f.write(data)
    return {"nv": nv, "nu": nu, "nt": nt, "height": height, "bytes": len(data), "gzip": len(gzip.compress(data, 9)),
            "pos": pos, "corner_id": corner_id, "tan": tan}  # fmt: skip


def vertex_tangents(me, corner_id, nv):
    """Tangente MikkTSpace (la misma con la que Cycles horneó el mapa) por vértice exportado: xyz y el signo de la
    bitangente en w. Sin ella three arma el marco con derivadas de pantalla y, en las islas espejadas de la línea media
    (columna, esternón, ombligo), el mapa dejaba una raya de luz y sombra."""
    me.calc_tangents(uvmap="UVMap")  # solo triángulos y cuadrados: add_eyes triangula lo demás
    t = get(me.loops, "tangent", np.float64, 3)
    s = get(me.loops, "bitangent_sign", np.float64)
    acc = np.zeros((nv, 3))
    sign = np.zeros(nv)
    np.add.at(acc, corner_id, t)
    np.add.at(sign, corner_id, s)
    me.free_tangents()
    length = np.linalg.norm(acc, axis=1)
    acc[length < 1e-8] = (1.0, 0.0, 0.0)  # los ojos: UV fija, sin tangente (ahí el mapa es plano)
    acc /= np.linalg.norm(acc, axis=1)[:, None]
    to_y_up = np.stack([acc[:, 0], acc[:, 2], -acc[:, 1]], 1)
    return np.concatenate([to_y_up, np.where(sign < 0, -1.0, 1.0)[:, None]], 1)


def read_bin(path):
    """Lector de referencia del formato (el autochequeo lo usa para volver a armar la malla)."""
    buf = open(path, "rb").read()
    magic, ver, flags, nv, nu, nt, nr, nb, nbytes, height = struct.unpack_from("<4sHHIIIHHIf", buf, 0)
    assert magic == MAGIC and ver == VERSION, (magic, ver)
    lo = np.array(struct.unpack_from("<3f", buf, 32))
    size = np.array(struct.unpack_from("<3f", buf, 44))
    it = np.uint32 if flags & 1 else np.uint16
    o = 64

    def take(dtype, n):
        nonlocal o
        a = np.frombuffer(buf, dtype, n, o)
        o += a.nbytes + (-a.nbytes % 4)
        return a

    d = {"nv": nv, "nu": nu, "nt": nt, "height": height}
    d["pos"] = lo + take(np.uint16, nu * 3).reshape(nu, 3) / 65535 * size
    d["uv"] = take(np.uint16, nv * 2).reshape(nv, 2) / 65535
    d["tan"] = take(np.int8, nv * 4).reshape(nv, 4) / 127
    d["dup"] = take(it, nv - nu).astype(np.int64)
    d["tri"] = take(it, nt * 3).reshape(nt, 3).astype(np.int64)
    d["region"] = take(np.uint8, nu)
    d["arm"] = take(np.uint8, nu) / 255
    d["ao"] = take(np.uint8, nu) / 255
    bone_arr = take(np.float32, nb * 6).reshape(nb, 6)
    names = buf[o : o + nbytes].decode("utf-8").split("\n")
    assert o + nbytes + (-nbytes % 4) == len(buf), "sobran bytes"
    d["regions"] = names[:nr]
    d["bones"] = {n: (bone_arr[i, :3], bone_arr[i, 3:]) for i, n in enumerate(names[nr:])}
    return d


# --- 6) Autochequeo y renders -----------------------------------------------------------------------------------------
def mirror_error(pos):
    """Lo más lejos (m) que queda un vértice del espejo de algún otro: 0 si el cuerpo es simétrico."""
    tree = kdtree.KDTree(len(pos))
    for i, p in enumerate(pos.tolist()):
        tree.insert(p, i)
    tree.balance()
    return max(tree.find((-x, y, z))[2] for x, y, z in pos.tolist())
def mesh_from_bin(d, name):
    P = d["pos"]
    canon = np.concatenate([np.arange(d["nu"]), d["dup"]])
    faces = canon[d["tri"]]
    me = bpy.data.meshes.new(name)
    me.from_pydata(np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1).tolist(), [], faces.tolist())  # vuelve a Z arriba
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", d["uv"][d["tri"]].astype(np.float32).ravel())
    me.shade_smooth()
    return link(bpy.data.objects.new(name, me))


REGION_COLORS = [
    (0.9, 0.9, 0.9), (0.95, 0.75, 0.2), (0.85, 0.2, 0.2), (0.2, 0.6, 0.9), (0.4, 0.3, 0.8), (0.95, 0.45, 0.7),
    (0.7, 0.25, 0.5), (0.2, 0.75, 0.35), (0.1, 0.45, 0.2), (0.95, 0.6, 0.3), (0.6, 0.35, 0.1), (0.3, 0.9, 0.9),
    (0.1, 0.5, 0.5), (0.75, 0.85, 0.3), (0.45, 0.55, 0.1), (0.5, 0.5, 1.0), (0.2, 0.2, 0.6), (1.0, 1.0, 0.5),
    (0.6, 0.6, 0.2),
]  # fmt: skip


def render_setup():
    sc = scene()
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 64
    sc.cycles.use_denoising = True
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = "PNG"
    world = bpy.data.worlds.new("fondo")
    if not getattr(world, "use_nodes", True):
        world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.21, 0.27, 0.28, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.5
    sc.world = world
    for name, loc, size, power in (
        ("key", (-2.6, -4.2, 3.6), 4.0, 260.0),
        ("fill", (3.2, -3.0, 1.2), 4.0, 70.0),
        ("rim", (0.5, 4.0, 3.2), 2.5, 160.0),
    ):
        light = bpy.data.lights.new(name, "AREA")
        light.size = size
        light.energy = power
        ob = link(bpy.data.objects.new(name, light))
        ob.location = loc
        ob.rotation_euler = (Vector((0, 0, 1.0)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    cam = link(bpy.data.objects.new("cam", bpy.data.cameras.new("cam")))
    cam.data.sensor_fit = "VERTICAL"
    cam.data.sensor_height = 24
    sc.camera = cam
    return cam


def shoot(cam, path, loc, target, lens, res):
    sc = scene()
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def contact_sheet(paths, out):
    imgs = [bpy.data.images.load(p) for p in paths]
    w, h = imgs[0].size
    sheet = np.zeros((h, w * len(imgs), 4), np.float32)
    for i, im in enumerate(imgs):
        px = np.empty(w * h * 4, np.float32)
        im.pixels.foreach_get(px)
        sheet[:, i * w : (i + 1) * w] = px.reshape(h, w, 4)
    res = bpy.data.images.new("sheet", w * len(imgs), h, alpha=False)
    res.pixels.foreach_set(sheet.ravel())
    res.filepath_raw = out
    res.file_format = "PNG"
    res.save()


def render_body(sex, d, normal_path, outdir, cam):
    ob = mesh_from_bin(d, f"check_{sex}")
    mat, nt = new_material(f"gris_{sex}")
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.78, 0.79, 0.79, 1)
    bsdf.inputs["Roughness"].default_value = 0.6
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(normal_path)  # el archivo escrito, no la imagen en memoria
    tex.image.colorspace_settings.name = "Non-Color"
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.uv_map = "UVMap"
    nt.links.new(tex.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    ob.data.materials.append(mat)

    H = d["height"]
    B = {n: (Vector((h[0], -h[2], h[1])), Vector((t[0], -t[2], t[1]))) for n, (h, t) in d["bones"].items()}
    mid = Vector((0, 0, H * 0.52))
    dist = 6.2 * H / 1.69
    views = []
    for name, ang in (("frente", 0), ("perfil", 90), ("espalda", 180), ("tres-cuartos", 35)):
        a = math.radians(ang)
        loc = mid + Vector((dist * math.sin(a), -dist * math.cos(a), 0.15))
        views.append(shoot(cam, os.path.join(outdir, f"{sex}-{name}.png"), loc, mid, 70, (560, 1000)))
    contact_sheet(views, os.path.join(outdir, f"{sex}-vistas.png"))
    eyes = (B["head"][0] + B["head"][1]) / 2
    face = Vector((0, eyes.y - 0.02, B["head"][0].z + 0.11 * H / 1.69))
    close = [
        shoot(cam, os.path.join(outdir, f"{sex}-cara.png"), face + Vector((0, -1.0, 0.02)), face, 85, (700, 700)),
        shoot(cam, os.path.join(outdir, f"{sex}-cara-34.png"), face + Vector((0.6, -0.8, 0.02)), face, 85, (700, 700)),
    ]  # fmt: skip
    hand = (B["hand_l"][0] + B["hand_l"][1]) / 2
    close += [
        shoot(cam, os.path.join(outdir, f"{sex}-mano.png"), hand + Vector((0.15, -0.6, 0.05)), hand, 85, (700, 700)),
        shoot(cam, os.path.join(outdir, f"{sex}-mano-afuera.png"), hand + Vector((0.6, 0.05, 0.05)), hand, 85, (700, 700)),
    ]  # fmt: skip
    contact_sheet(close, os.path.join(outdir, f"{sex}-detalle.png"))
    chest = Vector((0, 0, H * 0.68))
    torso = [
        shoot(cam, os.path.join(outdir, f"{sex}-torso-{n}.png"), chest + Vector(v), chest, 70, (700, 700))
        for n, v in (("frente", (0, -2.2, 0.1)), ("34", (1.3, -1.8, 0.1)), ("espalda", (0, 2.2, 0.1)))
    ]
    bust = Vector((0, 0, H * 0.72))
    torso.append(shoot(cam, os.path.join(outdir, f"{sex}-pecho.png"), bust + Vector((0.35, -0.8, 0.05)), bust, 70, (700, 700)))
    fold = Vector((0.06, 0, H * 0.475))  # el pliegue debajo del glúteo: donde el horneado viejo salía en dientes de sierra
    torso.append(shoot(cam, os.path.join(outdir, f"{sex}-pliegue.png"), fold + Vector((0.2, 0.75, 0.05)), fold, 70, (700, 700)))
    contact_sheet(torso, os.path.join(outdir, f"{sex}-torso.png"))

    # Regiones, con colores planos.
    col = ob.data.color_attributes.new("regcol", "FLOAT_COLOR", "POINT")
    rc = np.array(REGION_COLORS + [(1, 0, 1)] * 8, np.float32)[d["region"]]
    col.data.foreach_set("color", np.concatenate([rc, np.ones((len(rc), 1), np.float32)], 1).ravel())
    rmat, rnt = new_material(f"regiones_{sex}")
    attr = rnt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "regcol"
    rnt.links.new(attr.outputs["Color"], rnt.nodes["Principled BSDF"].inputs["Base Color"])
    ob.data.materials[0] = rmat
    reg = [
        shoot(cam, os.path.join(outdir, f"{sex}-regiones-{n}.png"), mid + Vector(v), mid, 70, (560, 1000))
        for n, v in (("frente", (0, -dist, 0.15)), ("perfil", (dist, 0, 0.15)), ("espalda", (0, dist, 0.15)))
    ]
    contact_sheet(reg, os.path.join(outdir, f"{sex}-regiones.png"))
    bpy.data.objects.remove(ob)


# --- Principal --------------------------------------------------------------------------------------------------------
def build(sex, out, renders, cam):
    t0 = time.time()
    src, hi, low, total = make_low(sex)
    me = low.data
    print(f"[{sex}] simetría, malla baja: hasta {symmetrize(me) * 1000:.1f} mm")
    print(f"[{sex}] cara, manos y pies más livianos: de %d a %d vértices" % decimate_ends(src, low))
    counts, touches_fs = face_set_info(me)
    region, chin = compute_regions(me, counts, touches_fs, sex)
    J = compute_joints(me, counts, chin)
    for k in ("shoulder_l", "elbow_l", "wrist_l", "hip_l", "knee_l", "ankle_l"):
        print(f"[{sex}] {k}: {tuple(round(c, 3) for c in J[k])}")
    high = make_high(hi)
    bpy.data.objects.remove(hi)
    print(f"[{sex}] simetría, malla fina: hasta {symmetrize(high.data) * 1000:.1f} mm")
    nipples = find_nipples(high.data)
    for m, tag in ((me, "baja"), (high.data, "fina")):  # las dos igual: si no, el mapa devuelve el relieve borrado
        mm = flatten_spots(m, nipples, *NIPPLE_R[sex]) * 1000
        print(f"[{sex}] pezones en {[tuple(np.round(c, 3).tolist()) for c in nipples]}: malla {tag} hasta {mm:.1f} mm")
    pack_uvs(low)
    img = bake_normals(sex, high, low)
    bpy.data.objects.remove(high)
    normal_path = os.path.join(out, f"body-{sex}-normal.webp")
    img.file_format = "WEBP"
    img.save(filepath=normal_path, quality=WEBP_QUALITY)
    arm_w, bones = lower_arms(sex, low, J)
    curl_fingers(me, region, bones)
    region, n_eye = add_eyes(src, low, region)
    ao = bake_ao(sex, low)
    arm_w = np.concatenate([arm_w, np.zeros(n_eye)])
    bin_path = os.path.join(out, f"body-{sex}.bin")
    st = export(bin_path, me, region, arm_w, ao, bones)

    # Autochequeo: lo que se lee del archivo tiene que ser lo que se escribió.
    d = read_bin(bin_path)
    assert d["nt"] == st["nt"] and d["nu"] == st["nu"] and d["nv"] == st["nv"]
    err = np.abs(d["pos"] - st["pos"]).max()
    assert err < 5e-5, f"error de cuantización {err} m"
    assert (d["region"] == region).all() and d["regions"] == list(REGIONS)
    assert np.abs(d["tan"] - st["tan"]).max() < 0.01, "tangentes"
    sym = mirror_error(d["pos"])
    assert sym < 5e-4, f"el cuerpo exportado no es simétrico: {sym * 1000:.2f} mm"
    canon = np.concatenate([np.arange(d["nu"]), d["dup"]])
    assert (canon[d["tri"]].ravel() == corner_verts(me)[get(me.loop_triangles, "loops", np.int64, 3)].ravel()).all()
    counts_r = np.bincount(region, minlength=len(REGIONS))
    stats = {
        "sex": sex, "multires": f"{LEVEL}/{total}", "vertices": d["nu"], "with_seams": d["nv"], "triangles": d["nt"],
        "height_m": round(d["height"], 4), "bin_bytes": st["bytes"], "bin_gzip": st["gzip"],
        "normal_bytes": os.path.getsize(normal_path), "uv_coverage": round(uv_coverage(me), 3),
        "quant_err_mm": round(err * 1000, 4), "symmetry_mm": round(sym * 1000, 3), "regions": dict(zip(REGIONS, counts_r.tolist())),
        "ao_min_mean": (round(float(d["ao"].min()), 2), round(float(d["ao"].mean()), 2)),
        "seconds": round(time.time() - t0, 1),
    }  # fmt: skip
    print(f"[{sex}] {stats}")
    bpy.data.objects.remove(low)  # antes de renderizar: si no, se superpone a la malla leída del archivo
    if renders:
        render_body(sex, d, normal_path, renders, cam)
    return stats


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    sexes = [s for s in ("male", "female") if s in argv] or ["male", "female"]  # para probar uno solo
    argv = [a for a in argv if a not in ("male", "female")]
    if not argv:
        raise SystemExit("uso: blender -b <bundle.blend> --python build_model.py -- <salida> [<renders>] [male|female]")
    out = os.path.abspath(argv[0])
    renders = os.path.abspath(argv[1]) if len(argv) > 1 else None
    os.makedirs(out, exist_ok=True)
    if renders:
        os.makedirs(renders, exist_ok=True)
    sc = scene()
    for c in list(sc.collection.children):  # solo en memoria: el .blend no se guarda
        sc.collection.children.unlink(c)
    for o in list(sc.collection.objects):
        sc.collection.objects.unlink(o)
    cam = render_setup() if renders else None
    for sex in sexes:
        build(sex, out, renders, cam)


if __name__ == "__main__":  # Blender corre --python como __main__; importado, solo define funciones
    main()
