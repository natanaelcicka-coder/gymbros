// Malla del maniquí: cortes con planos para medir contornos, normales, vecinos y suavizado sobre la malla, e
// interpolación entre nudos. Sin DOM y sin three.
//
// Sobre los `!`: con noUncheckedIndexedAccess leer un array da `number | undefined`. Acá los índices salen de bucles
// acotados por el largo del propio array, y un helper por lectura sale caro en los bucles calientes (cientos de miles de
// lecturas por deformación), así que se afirma con `!` en vez de envolver cada acceso.

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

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

/**
 * Normales por vértice (los `n` primeros de P): suma de las normales de sus triángulos pesadas por área, normalizada.
 * Parecida pero no igual a la de Blender, que pondera por el ángulo de cada esquina: en una malla densa la diferencia
 * es chica. Las tangentes del mapa sí son las del horneado (MikkTSpace, exportadas en el modelo).
 */
export function vertexNormals(P: Float32Array, index: Uint32Array, n: number, out: Float32Array): void {
  out.fill(0, 0, 3 * n);
  for (let i = 0; i < index.length; i += 3) {
    const a = 3 * index[i]!;
    const b = 3 * index[i + 1]!;
    const c = 3 * index[i + 2]!;
    const ux = P[b]! - P[a]!;
    const uy = P[b + 1]! - P[a + 1]!;
    const uz = P[b + 2]! - P[a + 2]!;
    const vx = P[c]! - P[a]!;
    const vy = P[c + 1]! - P[a + 1]!;
    const vz = P[c + 2]! - P[a + 2]!;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    out[a] = out[a]! + nx;
    out[a + 1] = out[a + 1]! + ny;
    out[a + 2] = out[a + 2]! + nz;
    out[b] = out[b]! + nx;
    out[b + 1] = out[b + 1]! + ny;
    out[b + 2] = out[b + 2]! + nz;
    out[c] = out[c]! + nx;
    out[c + 1] = out[c + 1]! + ny;
    out[c + 2] = out[c + 2]! + nz;
  }
  for (let o = 0; o < 3 * n; o += 3) {
    const l = Math.sqrt(out[o]! ** 2 + out[o + 1]! ** 2 + out[o + 2]! ** 2);
    // Un vértice sin área (no debería haber) queda mirando hacia adelante en vez de NaN.
    if (l > 0) {
      out[o] = out[o]! / l;
      out[o + 1] = out[o + 1]! / l;
      out[o + 2] = out[o + 2]! / l;
    } else out[o + 2] = 1;
  }
}

/** Vecinos de cada vértice por las aristas de los triángulos: los de v son nbr[start[v]] .. nbr[start[v + 1] - 1]. */
export type Neighbors = { start: Int32Array; nbr: Int32Array };

export function neighbors(index: Uint32Array, n: number): Neighbors {
  // Cada triángulo le da a cada uno de sus vértices los otros dos; una arista interior aparece dos veces y se saca
  // después, vértice por vértice (sin un Set de aristas: con 260 mil era lo más lento del armado).
  const count = new Int32Array(n + 1);
  for (let i = 0; i < index.length; i++) count[index[i]! + 1]! += 2;
  for (let v = 0; v < n; v++) count[v + 1]! += count[v]!;
  const fill = count.slice(0, n);
  const raw = new Int32Array(count[n]!);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i]!;
    const b = index[i + 1]!;
    const c = index[i + 2]!;
    raw[fill[a]!++] = b;
    raw[fill[a]!++] = c;
    raw[fill[b]!++] = c;
    raw[fill[b]!++] = a;
    raw[fill[c]!++] = a;
    raw[fill[c]!++] = b;
  }
  const start = new Int32Array(n + 1);
  const nbr = new Int32Array(raw.length);
  let o = 0;
  for (let v = 0; v < n; v++) {
    start[v] = o;
    for (let i = count[v]!; i < count[v + 1]!; i++) {
      const u = raw[i]!;
      let dup = false;
      for (let j = start[v]!; j < o; j++) if (nbr[j] === u) dup = true;
      if (!dup) nbr[o++] = u;
    }
  }
  start[n] = o;
  return { start, nbr: nbr.slice(0, o) };
}

/** Un paso de difusión de un valor por vértice: cada uno va `k` del camino hacia el promedio de sus vecinos. */
export function diffuse(adj: Neighbors, src: Float32Array, dst: Float32Array, k: number): void {
  const { start, nbr } = adj;
  for (let v = 0; v < src.length; v++) {
    const s = start[v]!;
    const e = start[v + 1]!;
    if (e === s) {
      dst[v] = src[v]!;
      continue;
    }
    let sum = 0;
    for (let i = s; i < e; i++) sum += src[nbr[i]!]!;
    dst[v] = src[v]! + k * (sum / (e - s) - src[v]!);
  }
}

/**
 * Un paso de suavizado de posiciones (laplaciano uniforme) con factor k: con k > 0 alisa, con k < 0 infla. Taubin
 * alterna los dos para alisar sin achicar. Los vértices con fixed = 1 no se mueven.
 */
export function smoothStep3(adj: Neighbors, src: Float32Array, dst: Float32Array, k: number, fixed: Uint8Array): void {
  const { start, nbr } = adj;
  const n = fixed.length;
  for (let v = 0; v < n; v++) {
    const o = 3 * v;
    const s = start[v]!;
    const e = start[v + 1]!;
    if (fixed[v] || e === s) {
      dst[o] = src[o]!;
      dst[o + 1] = src[o + 1]!;
      dst[o + 2] = src[o + 2]!;
      continue;
    }
    let x = 0;
    let y = 0;
    let z = 0;
    for (let i = s; i < e; i++) {
      const q = 3 * nbr[i]!;
      x += src[q]!;
      y += src[q + 1]!;
      z += src[q + 2]!;
    }
    const m = 1 / (e - s);
    dst[o] = src[o]! + k * (x * m - src[o]!);
    dst[o + 1] = src[o + 1]! + k * (y * m - src[o + 1]!);
    dst[o + 2] = src[o + 2]! + k * (z * m - src[o + 2]!);
  }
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
