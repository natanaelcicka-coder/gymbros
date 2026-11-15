// Malla del maniquí: del campo de distancias a triángulos (surface nets), y cortes de la malla para medir contornos.
// Sin DOM y sin three. Sobre los `!` de los accesos a arrays, ver la nota al principio de mannequin-sdf.ts.
import { browLineY, clamp, faceFy, lidLineY, lidU, mouthT, upperLipH, type Spec } from './mannequin-sdf';

type Sdf3 = (x: number, y: number, z: number) => number;
export type Mesh = { pos: Float32Array; index: Uint32Array };

// Celdas más altas que anchas: el cuerpo es casi todo vertical.
export const CELL = 0.009;
const CELL_Y = 0.012;
// La mano va en su propia grilla fina: a 9 mm los dedos no existen.
export const HAND_CELL = 0.0042;

// Esquinas del cubo (desplazamiento en x, y, z) y sus 12 aristas, en pares de esquinas.
const CORNER_X = [0, 1, 0, 1, 0, 1, 0, 1] as const;
const CORNER_Y = [0, 0, 1, 1, 0, 0, 1, 1] as const;
const CORNER_Z = [0, 0, 0, 0, 1, 1, 1, 1] as const;
const EDGES = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7]);

/** Nodos de un eje de la grilla: la coordenada de cada plano (puede ir a paso variable). */
type Axis = Float64Array;

/**
 * Surface nets: un vértice por celda que corta la superficie, y un cuadrado por cada arista de la grilla que la cruza.
 * X, Y, Z son las coordenadas de los nodos de cada eje (la grilla puede ser de paso variable); los vértices salen en
 * esas coordenadas. Generador: suelta el hilo cada cuatro capas de la grilla (de un tirón tardaba ~20 ms en la PC).
 */
function* surfaceNets(vals: Float32Array, X: Axis, Y: Axis, Z: Axis): Generator<void, Mesh> {
  const nx = X.length;
  const ny = Y.length;
  const nz = Z.length;
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const sy = nx;
  const sz = nx * ny;
  const corner = new Int32Array([0, 1, sy, sy + 1, sz, sz + 1, sz + sy, sz + sy + 1]);
  const v8 = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) {
    if ((k & 3) === 3) yield;
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const n0 = i + sy * j + sz * k;
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          v8[c] = vals[n0 + corner[c]!]!;
          if (v8[c]! < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let px = 0;
        let py = 0;
        let pz = 0;
        let cnt = 0;
        for (let e = 0; e < 24; e += 2) {
          const a = EDGES[e]!;
          const b = EDGES[e + 1]!;
          const va = v8[a]!;
          const vb = v8[b]!;
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          px += CORNER_X[a]! + (CORNER_X[b]! - CORNER_X[a]!) * t;
          py += CORNER_Y[a]! + (CORNER_Y[b]! - CORNER_Y[a]!) * t;
          pz += CORNER_Z[a]! + (CORNER_Z[b]! - CORNER_Z[a]!) * t;
          cnt++;
        }
        cellVert[n0] = pos.length / 3;
        // Dentro de la celda la posición es lineal: promediar en celdas y pasar a metros da lo mismo que al revés.
        pos.push(
          X[i]! + (X[i + 1]! - X[i]!) * (px / cnt),
          Y[j]! + (Y[j + 1]! - Y[j]!) * (py / cnt),
          Z[k]! + (Z[k + 1]! - Z[k]!) * (pz / cnt),
        );
      }
    }
  }
  const idx: number[] = [];
  const step = [1, sy, sz] as const;
  const dims = [nx, ny, nz] as const;
  // Distancia (al cuadrado) entre dos vértices: el cuadrado se parte por la diagonal más corta.
  const dd = (p: number, q: number) =>
    (pos[3 * p]! - pos[3 * q]!) ** 2 +
    (pos[3 * p + 1]! - pos[3 * q + 1]!) ** 2 +
    (pos[3 * p + 2]! - pos[3 * q + 2]!) ** 2;
  const quad = (a: number, b: number, c: number, d: number) => {
    if (dd(a, c) <= dd(b, d)) idx.push(a, b, c, a, c, d);
    else idx.push(a, b, d, b, c, d);
  };
  const ijk = new Int32Array(3);
  for (let k = 0; k < nz - 1; k++) {
    if ((k & 3) === 3) yield;
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        ijk[0] = i;
        ijk[1] = j;
        ijk[2] = k;
        const n0 = i + sy * j + sz * k;
        for (let d = 0; d < 3; d++) {
          const u = (d + 1) % 3;
          const v = (d + 2) % 3;
          if (ijk[u] === 0 || ijk[v] === 0 || ijk[d]! >= dims[d]! - 1) continue;
          const s0 = vals[n0]! < 0;
          const s1 = vals[n0 + step[d]!]! < 0;
          if (s0 === s1) continue;
          const a = cellVert[n0]!;
          const b = cellVert[n0 - step[u]!]!;
          const c = cellVert[n0 - step[u]! - step[v]!]!;
          const e = cellVert[n0 - step[v]!]!;
          if (a < 0 || b < 0 || c < 0 || e < 0) continue;
          if (s0) quad(a, b, c, e);
          else quad(a, e, c, b);
        }
      }
    }
  }
  return { pos: new Float32Array(pos), index: new Uint32Array(idx) };
}

/** Eje de paso fijo h, de lo hasta pasar hi. */
function uniformAxis(lo: number, hi: number, h: number): Axis {
  return Float64Array.from({ length: Math.ceil((hi - lo) / h) + 1 }, (_, i) => lo + i * h);
}

/**
 * Eje de paso variable: `fine` dentro de [a, b] y, afuera, un paso que crece de a poco (un cuarto de lo que se aleja)
 * hasta `coarse`. Arranca exacto en `a`: con a = lo = 0 sirve para la mitad espejada de una pieza centrada.
 * Opcional, un segundo tramo [a2, b2] a paso fine2 (la cabeza: la cara y, más atrás, las orejas).
 */
function gradedAxis(
  lo: number,
  hi: number,
  a: number,
  b: number,
  fine: number,
  coarse: number,
  a2 = a,
  b2 = b,
  fine2 = fine,
): Axis {
  const step = (x: number) =>
    Math.min(coarse, fine + 0.25 * Math.max(0, a - x, x - b), fine2 + 0.25 * Math.max(0, a2 - x, x - b2));
  const down: number[] = [];
  for (let x = a; x > lo;) {
    x -= step(x);
    down.push(x);
  }
  const up = [a];
  for (let x = a; x < hi;) {
    x += step(x);
    up.push(x);
  }
  return Float64Array.from([...down.reverse(), ...up]);
}

/**
 * Pieza mallada en una grilla alineada con los ejes (nodos Xh, Y, Z). Con `mirror`, Xh va de 0 hacia afuera: se evalúa
 * solo la mitad x >= 0 y se espeja (piezas centradas: el cuerpo, la cabeza). Sin `mirror` se malla la caja tal cual.
 * Es un generador: evaluar la grilla es lo más pesado del armado, y cada `yield` deja respirar al navegador.
 */
function* meshBox(sdf: Sdf3, Xh: Axis, Y: Axis, Z: Axis, mirror: boolean): Generator<void, Mesh> {
  const nxe = Xh.length; // columnas que se evalúan
  const NXh = mirror ? nxe - 1 : 0;
  const X = mirror
    ? Float64Array.from({ length: 2 * nxe - 1 }, (_, i) => (i < NXh ? -Xh[NXh - i]! : Xh[i - NXh]!))
    : Xh;
  const nx = X.length;
  const ny = Y.length;
  const nz = Z.length;
  const vals = new Float32Array(nx * ny * nz);
  const B = 4;
  // Primero un valor por bloque de 4x4x4: lejos de la superficie no hace falta evaluar nodo por nodo.
  // Suelta el hilo en cada fila de bloques: cada dos capas había tramos de 20-30 ms sin cortar (la cabeza es lo más
  // caro de evaluar). Un yield de más no cuesta nada: el armado en tandas solo para cuando ya pasaron 8 ms.
  for (let k0 = 0; k0 < nz; k0 += B) {
    const k1 = Math.min(k0 + B, nz);
    for (let j0 = 0; j0 < ny; j0 += B) {
      yield;
      const j1 = Math.min(j0 + B, ny);
      for (let i0 = 0; i0 < nxe; i0 += B) {
        const i1 = Math.min(i0 + B, nxe);
        const xa = Xh[i0]!;
        const xb = Xh[i1 - 1]!;
        const ya = Y[j0]!;
        const yb = Y[j1 - 1]!;
        const za = Z[k0]!;
        const zb = Z[k1 - 1]!;
        const dc = sdf((xa + xb) / 2, (ya + yb) / 2, (za + zb) / 2);
        const far = Math.abs(dc) > Math.sqrt((xb - xa) ** 2 + (yb - ya) ** 2 + (zb - za) ** 2);
        for (let k = k0; k < k1; k++) {
          for (let j = j0; j < j1; j++) {
            for (let i = i0; i < i1; i++) {
              const v = far ? dc : sdf(Xh[i]!, Y[j]!, Z[k]!);
              const row = nx * (j + ny * k);
              vals[row + NXh + i] = v;
              if (mirror) vals[row + NXh - i] = v;
            }
          }
        }
      }
    }
  }
  yield;
  return yield* surfaceNets(vals, X, Y, Z);
}

/**
 * Cuerpo sin manos, cabeza ni pies, en una grilla de 9 x 12 mm; en las piernas, que son lisas, las filas se estiran
 * hasta 15 mm (los triángulos que se ahorran van a la cara).
 */
export function meshBody(sp: Spec, sdf: Sdf3): Generator<void, Mesh> {
  const x1 = sp.J[0] + (sp.tWrist + 0.01) * Math.sin(sp.thetaT) + 0.05;
  const X = uniformAxis(0, x1, CELL);
  const Y = gradedAxis(sp.cuts.bodyLo - 0.012, sp.H * 0.86, 0.43 * sp.H, sp.H * 0.86, CELL_Y, 0.015);
  return meshBox(sdf, X, Y, uniformAxis(-0.17, 0.22, CELL), true);
}

/** Paso más fino de la cabeza y de los pies (para apoyar los vértices sobre la superficie). */
export const HEAD_CELL = 0.0036;
export const FOOT_CELL = 0.005;

/**
 * Parte en cuatro los triángulos que `inside` marca (por su centro) y en dos los del borde, así no queda ningún vértice
 * colgado: cada arista sigue compartida por dos triángulos. Un triángulo con dos aristas partidas pasa a partirse
 * entero (si no, quedaría uno largo y finito). Los vértices nuevos van al medio de la arista: relaxOnSurface los apoya
 * después sobre la superficie. En el plano de simetría el medio queda en x = 0 exacto, así la malla sigue cerrada.
 */
export function* refineMesh(m: Mesh, inside: (x: number, y: number, z: number) => boolean): Generator<void, Mesh> {
  const P = m.pos;
  const I = m.index;
  const nv = P.length / 3;
  const nt = I.length / 3;
  const key = (a: number, b: number) => (a < b ? a * nv + b : b * nv + a);
  const marked = new Set<number>();
  const red = new Uint8Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = 3 * I[3 * t]!;
    const b = 3 * I[3 * t + 1]!;
    const c = 3 * I[3 * t + 2]!;
    if (
      inside(
        (P[a]! + P[b]! + P[c]!) / 3,
        (P[a + 1]! + P[b + 1]! + P[c + 1]!) / 3,
        (P[a + 2]! + P[b + 2]! + P[c + 2]!) / 3,
      )
    )
      red[t] = 1;
  }
  const markAll = (t: number) => {
    for (let k = 0; k < 3; k++) marked.add(key(I[3 * t + k]!, I[3 * t + ((k + 1) % 3)]!));
  };
  for (let t = 0; t < nt; t++) if (red[t]) markAll(t);
  // Cierre: los de dos aristas partidas pasan a rojos, hasta que no cambie nada (crece a lo sumo unas filas).
  for (let changed = true; changed;) {
    changed = false;
    yield;
    for (let t = 0; t < nt; t++) {
      if (red[t]) continue;
      let n = 0;
      for (let k = 0; k < 3; k++) if (marked.has(key(I[3 * t + k]!, I[3 * t + ((k + 1) % 3)]!))) n++;
      if (n >= 2) {
        red[t] = 1;
        markAll(t);
        changed = true;
      }
    }
  }
  const mid = new Map<number, number>();
  const pos = Array.from(P);
  const midOf = (a: number, b: number) => {
    const k = key(a, b);
    let v = mid.get(k);
    if (v === undefined) {
      v = pos.length / 3;
      mid.set(k, v);
      pos.push((P[3 * a]! + P[3 * b]!) / 2, (P[3 * a + 1]! + P[3 * b + 1]!) / 2, (P[3 * a + 2]! + P[3 * b + 2]!) / 2);
    }
    return v;
  };
  const idx: number[] = [];
  for (let t = 0; t < nt; t++) {
    const a = I[3 * t]!;
    const b = I[3 * t + 1]!;
    const c = I[3 * t + 2]!;
    if (red[t]) {
      const ab = midOf(a, b);
      const bc = midOf(b, c);
      const ca = midOf(c, a);
      idx.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    } else if (marked.has(key(a, b))) idx.push(a, midOf(a, b), c, midOf(a, b), b, c);
    else if (marked.has(key(b, c))) idx.push(b, midOf(b, c), a, midOf(b, c), c, a);
    else if (marked.has(key(c, a))) idx.push(c, midOf(c, a), b, midOf(c, a), a, b);
    else idx.push(a, b, c);
  }
  return { pos: new Float32Array(pos), index: new Uint32Array(idx) };
}

/**
 * Apoya sobre la superficie, con un paso de Newton, los vértices desde `from` (los que refineMesh agregó en el medio
 * de las aristas). Mucho más barato que emparejar toda la malla partida: los vértices viejos ya están apoyados.
 */
export function* projectNew(P: Float32Array, from: number, sdf: Sdf3): Generator<void, void> {
  const e = 0.0005;
  const nv = P.length / 3;
  for (let v = from; v < nv; v++) {
    if ((v & 511) === 511) yield;
    const x = P[3 * v]!;
    const ax = Math.abs(x);
    const y = P[3 * v + 1]!;
    const z = P[3 * v + 2]!;
    const d = sdf(ax, y, z);
    // En el plano de simetría no se mueve en x: la malla queda cerrada.
    const gx = ax < 1e-6 ? 0 : (sdf(ax + e, y, z) - d) / e;
    const gy = (sdf(ax, y + e, z) - d) / e;
    const gz = (sdf(ax, y, z + e) - d) / e;
    const g2 = gx * gx + gy * gy + gz * gz;
    if (g2 < 0.05) continue;
    const st = clamp(d, -0.002, 0.002) / g2;
    P[3 * v] = (x < 0 ? -1 : 1) * Math.max(0, ax - st * gx);
    P[3 * v + 1] = y - st * gy;
    P[3 * v + 2] = z - st * gz;
  }
}

/**
 * Cabeza y cuello, a paso variable: 3,6 mm en la cara (de debajo del mentón a las cejas, de la mejilla hacia adelante),
 * 4,2 mm en la franja de las orejas y hasta 7,5 mm en la nuca, la coronilla y el cuello, que son lisos. Esa malla gruesa
 * se empareja sobre la superficie y después ojos, nariz y boca se parten más fino con refineMesh (ver las máscaras
 * abajo), apoyando solo los vértices nuevos: a 3 mm el borde del párpado y el de los labios salían borrosos, una grilla
 * más fina en toda la franja de la cara afinaba también la nuca (la grilla parte la cabeza entera en franjas), y
 * emparejar la malla ya partida (unos 25 000 vértices) costaba un tercio del armado de la plantilla.
 */
export function* meshHead(sp: Spec, sdf: Sdf3): Generator<void, Mesh> {
  const s = sp.hs;
  const [, oy, oz] = sp.headO;
  const X = gradedAxis(0, 0.11 * s, 0, 0.046 * s, HEAD_CELL, 0.0075, 0.05 * s, 0.088 * s, 0.0042);
  const Y = gradedAxis(sp.cuts.headLo - 0.004, sp.H + 0.012, oy - 0.112 * s, oy + 0.022 * s, HEAD_CELL, 0.0075);
  const Z = gradedAxis(
    oz - 0.125 * s,
    oz + 0.14 * s,
    oz + 0.055 * s,
    oz + 0.14 * s,
    HEAD_CELL,
    0.0075,
    oz - 0.034 * s,
    oz + 0.035 * s,
    0.0042,
  );
  const m = yield* meshBox(sdf, X, Y, Z, true);
  yield* relaxOnSurface(m.pos, m.index, sdf, HEAD_CELL, 1, false);
  // Máscaras en el marco de la cabeza, solo adelante. Ojos y cejas, nariz y boca van a 1,8 mm (las mejillas y el
  // mentón, lisos, se quedan en la grilla); una franja a lo largo de la línea de los párpados, el borde de abajo de la
  // ceja, el labio de arriba y las aletas de la nariz, a 0,9 mm; y el centro de las líneas más finas (párpados, raya de
  // la boca, borde del labio), a 0,45 mm. Una línea de 2 mm de ancho sobre una malla de 0,9 mm salía serruchada: cada
  // fila de vértices la toma a otra altura (el borde de la ceja, a 1,8 mm, hacía sombra en serrucho).
  const hd = sp.head;
  const face = (x: number, y: number, z: number, f: (hx: number, hy: number, t: number, q: number) => boolean) => {
    const hx = Math.abs(x) / s;
    const hy = (y - oy) / s;
    return (z - oz) / s > 0.058 && f(hx, hy, mouthT(hd, hx, faceFy(hd, hy)), (hx / hd.mouthW) ** 2);
  };
  const lid = (hx: number, hy: number, w: number, u2: number) => {
    const u = lidU(hd, hx);
    return u * u < u2 && Math.abs(hy - lidLineY(hd, u)) < w;
  };
  const browEdge = (hx: number, hy: number) =>
    hx > 0.012 && hx < 0.052 && Math.abs(hy - browLineY(hd, hx) + 0.0022) < 0.002;
  const m1 = yield* refineMesh(m, (x, y, z) =>
    face(
      x,
      y,
      z,
      (hx, hy) =>
        (hx / 0.056) ** 4 + ((hy - 0.006) / 0.02) ** 4 < 1 ||
        (hx / 0.02) ** 2 + ((hy + 0.02) / 0.029) ** 2 < 1 ||
        (hx / 0.031) ** 4 + ((hy + 0.07) / 0.02) ** 4 < 1,
    ),
  );
  yield* projectNew(m1.pos, m.pos.length / 3, sdf);
  const m2 = yield* refineMesh(m1, (x, y, z) =>
    face(
      x,
      y,
      z,
      (hx, hy, t, q) =>
        lid(hx, hy, 0.003, 1.2) ||
        browEdge(hx, hy) ||
        (q < 1.25 && t > -0.0042 && t < upperLipH(hd, hx) + 0.0028) ||
        (hx / 0.016) ** 2 + ((hy + 0.038) / 0.0085) ** 2 < 1,
    ),
  );
  yield* projectNew(m2.pos, m1.pos.length / 3, sdf);
  const m3 = yield* refineMesh(m2, (x, y, z) =>
    face(
      x,
      y,
      z,
      (hx, hy, t, q) =>
        lid(hx, hy, 0.0012, 1.05) ||
        (q < 1.1 && Math.abs(t) < 0.0021) ||
        (q < 1.05 && Math.abs(t - upperLipH(hd, hx)) < 0.0013),
    ),
  );
  yield* projectNew(m3.pos, m2.pos.length / 3, sdf);
  return m3;
}

/** Pie derecho (x > 0), a paso variable: 4,5 mm en los dedos y hasta 7 mm en el talón y el empeine. */
export function meshFoot(sp: Spec, sdf: Sdf3): Generator<void, Mesh> {
  const X = uniformAxis(0.015, 0.15, FOOT_CELL);
  const Y = gradedAxis(-0.006, sp.cuts.footHi + 0.006, -0.006, 0.028, FOOT_CELL, 0.008);
  const Z = gradedAxis(-0.11, 0.2, 0.1, 0.2, FOOT_CELL, 0.008);
  return meshBox(sdf, X, Y, Z, false);
}

/** Mano derecha (x > 0), mallada a 4,2 mm en el marco de la mano; `sdf` recibe coordenadas del cuerpo. Generador. */
export function* meshHand(sp: Spec, sdf: Sdf3, czAt: (t: number) => number): Generator<void, Mesh> {
  const c = HAND_CELL;
  const hd = sp.hd;
  const [Jx, Jy, Jz] = sp.J;
  const sT = Math.sin(sp.thetaT);
  const cT = Math.cos(sp.thetaT);
  const hCos = Math.cos(sp.handRot);
  const hSin = Math.sin(sp.handRot);
  const a0 = -0.05;
  const b0 = sp.tWrist - 0.036;
  const c0 = -0.052;
  const nx = Math.ceil(0.09 / c) + 1;
  const ny = Math.ceil((0.036 + 0.19 * hd) / c) + 1;
  const nz = Math.ceil(0.126 / c) + 1;
  const w = new Float64Array(3);
  // De coordenadas de grilla de la mano a coordenadas del cuerpo (deja el resultado en w).
  const world = (i: number, j: number, k: number) => {
    const h1 = a0 + i * c;
    const t = b0 + j * c;
    const h2 = c0 + k * c;
    const l1 = h1 * hCos - h2 * hSin;
    const l2 = h1 * hSin + h2 * hCos + czAt(t);
    w[0] = Jx + t * sT + l1 * cT;
    w[1] = Jy - t * cT + l1 * sT;
    w[2] = Jz + l2;
  };
  const vals = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) {
    yield;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        world(i, j, k);
        vals[i + nx * (j + ny * k)] = sdf(w[0]!, w[1]!, w[2]!);
      }
    }
  }
  const ix = (n: number) => Float64Array.from({ length: n }, (_, i) => i);
  const m = yield* surfaceNets(vals, ix(nx), ix(ny), ix(nz));
  const P = m.pos;
  for (let i = 0; i < P.length; i += 3) {
    world(P[i]!, P[i + 1]!, P[i + 2]!);
    P[i] = w[0]!;
    P[i + 1] = w[1]!;
    P[i + 2] = w[2]!;
  }
  return m;
}

/**
 * Empareja la malla: cada vértice se acerca al promedio de sus vecinos y se vuelve a apoyar sobre la superficie exacta.
 * Sin esto los triángulos de surface nets salen desparejos y el sombreado se ve "escamado".
 * Generador, como meshBody: suelta el hilo entre pasada y pasada. Sin `polish` se saltea el último paso de Newton
 * (la cabeza: después de emparejarla se parte y se vuelve a apoyar).
 */
export function* relaxOnSurface(
  P: Float32Array,
  index: Uint32Array,
  sdf: Sdf3,
  maxStep: number,
  iters: number,
  polish = true,
): Generator<void, void> {
  const nv = P.length / 3;
  const acc = new Float32Array(nv * 3);
  const cnt = new Uint16Array(nv);
  const onPlane = new Uint8Array(nv);
  const e = 0.0015;
  for (let v = 0; v < nv; v++) onPlane[v] = Math.abs(P[3 * v]!) < 1e-6 ? 1 : 0;
  const project = (v: number) => {
    const x = P[3 * v]!;
    const s = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const y = P[3 * v + 1]!;
    const z = P[3 * v + 2]!;
    const d = sdf(ax, y, z);
    const gx = onPlane[v] ? 0 : (sdf(ax + e, y, z) - d) / e; // en el plano de simetría no se mueve en x: la malla queda cerrada
    const gy = (sdf(ax, y + e, z) - d) / e;
    const gz = (sdf(ax, y, z + e) - d) / e;
    const g2 = gx * gx + gy * gy + gz * gz;
    if (g2 < 0.05) return;
    const st = clamp(d, -maxStep, maxStep) / g2;
    P[3 * v] = s * Math.max(0, ax - st * gx);
    P[3 * v + 1] = y - st * gy;
    P[3 * v + 2] = z - st * gz;
  };
  // Cada vértice evalúa el campo cuatro veces: se suelta el hilo cada 512 (una pasada entera eran ~25 ms en la PC).
  for (let v = 0; v < nv; v++) {
    project(v);
    if ((v & 511) === 511) yield;
  }
  for (let it = 0; it < iters; it++) {
    yield;
    acc.fill(0);
    cnt.fill(0);
    for (let i = 0; i < index.length; i += 3) {
      for (let c = 0; c < 3; c++) {
        const a = index[i + c]!;
        const b = 3 * index[i + ((c + 1) % 3)]!;
        const d = 3 * index[i + ((c + 2) % 3)]!;
        acc[3 * a] = acc[3 * a]! + P[b]! + P[d]!;
        acc[3 * a + 1] = acc[3 * a + 1]! + P[b + 1]! + P[d + 1]!;
        acc[3 * a + 2] = acc[3 * a + 2]! + P[b + 2]! + P[d + 2]!;
        cnt[a] = cnt[a]! + 2;
      }
    }
    for (let v = 0; v < nv; v++) {
      const n = cnt[v]!;
      if (!n) continue;
      for (let c = 0; c < 3; c++) P[3 * v + c] = P[3 * v + c]! + 0.5 * (acc[3 * v + c]! / n - P[3 * v + c]!);
      if (onPlane[v]) P[3 * v] = 0;
      project(v);
      if ((v & 511) === 511) yield;
    }
  }
  yield;
  if (!polish) return;
  // Pulido final: bien apoyado sobre la superficie (después de un paso de emparejado alcanza con uno de Newton).
  for (let v = 0; v < nv; v++) {
    project(v);
    if ((v & 511) === 511) yield;
  }
}

/** Volumen con signo de una malla: si da negativo las caras quedaron al revés. */
export function signedVolume(P: Float32Array, index: Uint32Array): number {
  let vol = 0;
  for (let i = 0; i < index.length; i += 3) {
    const a = 3 * index[i]!;
    const b = 3 * index[i + 1]!;
    const c = 3 * index[i + 2]!;
    vol +=
      P[a]! * (P[b + 1]! * P[c + 2]! - P[b + 2]! * P[c + 1]!) +
      P[a + 1]! * (P[b + 2]! * P[c]! - P[b]! * P[c + 2]!) +
      P[a + 2]! * (P[b]! * P[c + 1]! - P[b + 1]! * P[c]!);
  }
  return vol / 6;
}

// ---------------------------------------------------------------------------------------------
// Cortes de la malla con un plano (para medir contornos)
// ---------------------------------------------------------------------------------------------

/** Lazo cerrado de un corte: cada punto está sobre una arista (a, b) de la malla, a una fracción t. */
export type Loop = { a: Int32Array; b: Int32Array; t: Float32Array };

/** Lazos cerrados del corte de la malla (o solo de los triángulos `tris`) con el plano que pasa por o y tiene normal n. */
export function sliceLoops(
  P: Float32Array,
  index: Uint32Array,
  tris: Int32Array | null,
  ox: number,
  oy: number,
  oz: number,
  nx: number,
  ny: number,
  nz: number,
): Loop[] {
  const ea: number[] = [];
  const eb: number[] = [];
  const et: number[] = [];
  const key2pt = new Map<number, number>();
  const nbr: number[] = [];
  const nt = tris ? tris.length : index.length / 3;
  const point = (a: number, b: number, da: number, db: number) => {
    if (a > b) {
      const s = a;
      a = b;
      b = s;
      const q = da;
      da = db;
      db = q;
    }
    const key = a * 4194304 + b;
    let p = key2pt.get(key);
    if (p === undefined) {
      p = ea.length;
      key2pt.set(key, p);
      ea.push(a);
      eb.push(b);
      et.push(da / (da - db));
      nbr.push(-1, -1);
    }
    return p;
  };
  const link = (p: number, q: number) => {
    if (nbr[2 * p]! < 0) nbr[2 * p] = q;
    else if (nbr[2 * p + 1]! < 0) nbr[2 * p + 1] = q;
  };
  for (let n = 0; n < nt; n++) {
    const t = tris ? tris[n]! : n;
    const a = index[3 * t]!;
    const b = index[3 * t + 1]!;
    const c = index[3 * t + 2]!;
    const da = (P[3 * a]! - ox) * nx + (P[3 * a + 1]! - oy) * ny + (P[3 * a + 2]! - oz) * nz;
    const db = (P[3 * b]! - ox) * nx + (P[3 * b + 1]! - oy) * ny + (P[3 * b + 2]! - oz) * nz;
    const dc = (P[3 * c]! - ox) * nx + (P[3 * c + 1]! - oy) * ny + (P[3 * c + 2]! - oz) * nz;
    const sa = da >= 0;
    const sb = db >= 0;
    const sc = dc >= 0;
    if (sa === sb && sb === sc) continue;
    let p: number;
    let q: number;
    if (sa === sb) {
      p = point(a, c, da, dc);
      q = point(b, c, db, dc);
    } else if (sa === sc) {
      p = point(a, b, da, db);
      q = point(c, b, dc, db);
    } else {
      p = point(b, a, db, da);
      q = point(c, a, dc, da);
    }
    link(p, q);
    link(q, p);
  }
  const loops: Loop[] = [];
  const seen = new Uint8Array(ea.length);
  for (let s = 0; s < ea.length; s++) {
    if (seen[s]) continue;
    const loop: number[] = [];
    let prev = -1;
    let cur = s;
    while (cur >= 0 && !seen[cur]) {
      seen[cur] = 1;
      loop.push(cur);
      const n0 = nbr[2 * cur]!;
      const n1 = nbr[2 * cur + 1]!;
      const next = n0 !== prev && n0 >= 0 && !seen[n0] ? n0 : n1;
      prev = cur;
      cur = next;
    }
    if (loop.length >= 3) {
      loops.push({
        a: Int32Array.from(loop, (i) => ea[i]!),
        b: Int32Array.from(loop, (i) => eb[i]!),
        t: Float32Array.from(loop, (i) => et[i]!),
      });
    }
  }
  return loops;
}

/** Largo (m) de un lazo sobre las posiciones P: el mismo anillo de aristas se puede medir después de deformar. */
export function loopLength(P: Float32Array, lp: Loop): number {
  const n = lp.a.length;
  let len = 0;
  let px = 0;
  let py = 0;
  let pz = 0;
  let fx = 0;
  let fy = 0;
  let fz = 0;
  for (let i = 0; i < n; i++) {
    const a = 3 * lp.a[i]!;
    const b = 3 * lp.b[i]!;
    const t = lp.t[i]!;
    const x = P[a]! + (P[b]! - P[a]!) * t;
    const y = P[a + 1]! + (P[b + 1]! - P[a + 1]!) * t;
    const z = P[a + 2]! + (P[b + 2]! - P[a + 2]!) * t;
    if (i === 0) {
      fx = x;
      fy = y;
      fz = z;
    } else len += Math.sqrt((x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2);
    px = x;
    py = y;
    pz = z;
  }
  return len + Math.sqrt((fx - px) ** 2 + (fy - py) ** 2 + (fz - pz) ** 2);
}

/** Lazo cuyo centro queda más cerca de (cx, cy, cz). */
export function pickLoop(P: Float32Array, loops: Loop[], cx: number, cy: number, cz: number): Loop | null {
  let best: Loop | null = null;
  let bd = Infinity;
  for (const lp of loops) {
    let x = 0;
    let y = 0;
    let z = 0;
    const n = lp.a.length;
    for (let i = 0; i < n; i++) {
      const a = 3 * lp.a[i]!;
      const b = 3 * lp.b[i]!;
      const t = lp.t[i]!;
      x += P[a]! + (P[b]! - P[a]!) * t;
      y += P[a + 1]! + (P[b + 1]! - P[a + 1]!) * t;
      z += P[a + 2]! + (P[b + 2]! - P[a + 2]!) * t;
    }
    const d = Math.hypot(x / n - cx, y / n - cy, z / n - cz);
    if (d < bd) {
      bd = d;
      best = lp;
    }
  }
  return best;
}

type Point2 = readonly [number, number];
const cross = (o: Point2, a: Point2, b: Point2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/**
 * Perímetro de la envolvente convexa (en el plano XZ) de los puntos donde la malla cruza la altura y0.
 * Es como pasa la cinta por los dos hombros: apoyada en lo que sobresale, sin meterse en los huecos.
 */
export function hullPerimeterAtY(P: Float32Array, index: Uint32Array, tris: Int32Array | null, y0: number): number {
  const pts: Point2[] = [];
  const nt = tris ? tris.length : index.length / 3;
  for (let n = 0; n < nt; n++) {
    const t = tris ? tris[n]! : n;
    for (let e = 0; e < 3; e++) {
      const a = 3 * index[3 * t + e]!;
      const b = 3 * index[3 * t + ((e + 1) % 3)]!;
      const da = P[a + 1]! - y0;
      const db = P[b + 1]! - y0;
      if (da >= 0 === db >= 0) continue;
      const u = da / (da - db);
      pts.push([P[a]! + (P[b]! - P[a]!) * u, P[a + 2]! + (P[b + 2]! - P[a + 2]!) * u]);
    }
  }
  if (pts.length < 3) return 0;
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const hull: Point2[] = [];
  for (const p of pts) {
    while (hull.length >= 2 && cross(hull[hull.length - 2]!, hull[hull.length - 1]!, p) <= 0) hull.pop();
    hull.push(p);
  }
  const lower = hull.length + 1;
  for (let i = pts.length - 2; i >= 0; i--) {
    const p = pts[i]!;
    while (hull.length >= lower && cross(hull[hull.length - 2]!, hull[hull.length - 1]!, p) <= 0) hull.pop();
    hull.push(p);
  }
  let len = 0;
  for (let i = 1; i < hull.length; i++) {
    len += Math.hypot(hull[i]![0] - hull[i - 1]![0], hull[i]![1] - hull[i - 1]![1]);
  }
  return len;
}

// ---------------------------------------------------------------------------------------------
// Interpolación de los factores entre nudos
// ---------------------------------------------------------------------------------------------

/**
 * Pesos para llevar los factores de los nudos a cualquier altura con un B-spline cúbico (nudos no uniformes).
 * [k, w0, w1, w2, w3, u, d0, d1, d2, d3]: valor = w0*K[k-1] + w1*K[k] + w2*K[k+1] + w3*K[k+2];
 * u = avance lineal dentro del tramo; d* = derivadas de los pesos respecto de s (hacen falta para las normales).
 *
 * Por qué B-spline y no una curva que pase exacto por cada nudo: tiene curvatura continua (con Catmull-Rom cada nudo
 * dejaba una raya horizontal en el sombreado cuando los factores vecinos eran muy distintos: panza grande, cuello
 * grueso) y nunca se pasa de largo (un pecho chico al lado de una panza grande no deja un surco). A cambio, el valor
 * en un nudo es un promedio con sus vecinos; no importa, porque los factores que se miden los resuelve el calibrador
 * midiendo la malla, no leyendo el nudo.
 */
export type SplineWeights = [number, number, number, number, number, number, number, number, number, number];

export function splineWeights(knots: ArrayLike<number>, s: number): SplineWeights {
  const n = knots.length;
  // Vector de nudos extendido: más allá de las puntas sigue con el paso del primer y del último tramo.
  const t = (i: number) =>
    i < 0
      ? knots[0]! + i * (knots[1]! - knots[0]!)
      : i >= n
        ? knots[n - 1]! + (i - n + 1) * (knots[n - 1]! - knots[n - 2]!)
        : knots[i]!;
  let k = 0;
  while (k < n - 2 && s > knots[k + 1]!) k++;
  const sc = clamp(s, knots[0]!, knots[n - 1]!);
  // Funciones base de grado 2 y 3 en el tramo k (recurrencia de Cox-de Boor).
  const N = [1, 0, 0, 0];
  const N2 = [0, 0, 0];
  for (let j = 1; j <= 3; j++) {
    let saved = 0;
    for (let r = 0; r < j; r++) {
      const right = t(k + r + 1) - sc;
      const left = sc - t(k + 1 - j + r);
      const temp = N[r]! / (right + left);
      N[r] = saved + right * temp;
      saved = left * temp;
    }
    N[j] = saved;
    if (j === 2) for (let r = 0; r < 3; r++) N2[r] = N[r]!;
  }
  // Derivada: N'(i,3) = 3 * (N(i,2) / (t[i+3] - t[i]) - N(i+1,2) / (t[i+4] - t[i+1])). Fuera del rango de nudos vale 0.
  const q = sc === s ? 3 : 0;
  const d: number[] = [];
  for (let m = 0; m < 4; m++) {
    const lo = m > 0 ? N2[m - 1]! / (t(k + m) - t(k - 3 + m)) : 0;
    const hi = m < 3 ? N2[m]! / (t(k + m + 1) - t(k - 2 + m)) : 0;
    d.push(q * (lo - hi));
  }
  const u = (sc - knots[k]!) / (knots[k + 1]! - knots[k]!);
  return [k, N[0]!, N[1]!, N[2]!, N[3]!, u, d[0]!, d[1]!, d[2]!, d[3]!];
}
