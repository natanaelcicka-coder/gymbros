// Escultura del maniquí: curvas, primitivas del campo de distancias (SDF) y los números de cada sexo.
// Sin DOM y sin three: solo números y arrays tipados. Unidades: metros. Eje Y hacia arriba, el cuerpo mira a +Z.
//
// Sobre los `!`: con noUncheckedIndexedAccess leer un array da `number | undefined`. Acá los índices salen de bucles
// acotados por el largo del propio array, y un helper por lectura sale caro en los bucles calientes (millones de
// lecturas al armar la plantilla), así que se afirma con `!` en vez de envolver cada acceso.
import type { BodySex } from '../schemas/body';

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
// Unión suave de dos distancias (k = ancho del filete, en metros): sin esto cada pieza se pegaría con una arista.
const smin = (a: number, b: number, k: number) => {
  const h = k - Math.abs(a - b);
  const m = a < b ? a : b;
  return h <= 0 ? m : m - (h * h) / (4 * k);
};
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

// ---------------------------------------------------------------------------------------------
// Curvas muestreadas a una tabla: se calculan una vez y después leerlas es una interpolación lineal.
// ---------------------------------------------------------------------------------------------

/** Interpolación monótona (PCHIP): no se pasa de los nudos. Se usa para la curva del antebrazo. */
function pchipTable(xs: number[], ys: number[], x0: number, x1: number, n: number): Float32Array {
  const m = xs.length;
  const h = new Float64Array(m);
  const d = new Float64Array(m);
  const t = new Float64Array(m);
  for (let i = 0; i < m - 1; i++) {
    h[i] = xs[i + 1]! - xs[i]!;
    d[i] = (ys[i + 1]! - ys[i]!) / h[i]!;
  }
  t[0] = d[0]!;
  t[m - 1] = d[m - 2]!;
  for (let i = 1; i < m - 1; i++) {
    if (d[i - 1]! * d[i]! <= 0) t[i] = 0;
    else {
      const w1 = 2 * h[i]! + h[i - 1]!;
      const w2 = h[i]! + 2 * h[i - 1]!;
      t[i] = (w1 + w2) / (w1 / d[i - 1]! + w2 / d[i]!);
    }
  }
  const out = new Float32Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const x = x0 + ((x1 - x0) * i) / (n - 1);
    if (x <= xs[0]!) {
      out[i] = ys[0]!;
      continue;
    }
    if (x >= xs[m - 1]!) {
      out[i] = ys[m - 1]!;
      continue;
    }
    while (x > xs[k + 1]!) k++;
    const u = (x - xs[k]!) / h[k]!;
    const u2 = u * u;
    const u3 = u2 * u;
    out[i] =
      (2 * u3 - 3 * u2 + 1) * ys[k]! +
      (u3 - 2 * u2 + u) * h[k]! * t[k]! +
      (-2 * u3 + 3 * u2) * ys[k + 1]! +
      (u3 - u2) * h[k]! * t[k + 1]!;
  }
  return out;
}

/** Spline cúbico natural: curvatura continua, así la silueta no deja franjas en el sombreado. */
function splineTable(xs: number[], ys: number[], x0: number, x1: number, n: number): Float32Array {
  const m = xs.length;
  const h = new Float64Array(m);
  const al = new Float64Array(m);
  const l = new Float64Array(m);
  const mu = new Float64Array(m);
  const z = new Float64Array(m);
  const c = new Float64Array(m);
  for (let i = 0; i < m - 1; i++) h[i] = xs[i + 1]! - xs[i]!;
  for (let i = 1; i < m - 1; i++) {
    al[i] = (3 * (ys[i + 1]! - ys[i]!)) / h[i]! - (3 * (ys[i]! - ys[i - 1]!)) / h[i - 1]!;
  }
  l[0] = 1;
  for (let i = 1; i < m - 1; i++) {
    l[i] = 2 * (xs[i + 1]! - xs[i - 1]!) - h[i - 1]! * mu[i - 1]!;
    mu[i] = h[i]! / l[i]!;
    z[i] = (al[i]! - h[i - 1]! * z[i - 1]!) / l[i]!;
  }
  for (let j = m - 2; j >= 0; j--) c[j] = z[j]! - mu[j]! * c[j + 1]!;
  const out = new Float32Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.min(Math.max(x0 + ((x1 - x0) * i) / (n - 1), xs[0]!), xs[m - 1]!);
    while (k < m - 2 && x > xs[k + 1]!) k++;
    const d = x - xs[k]!;
    const b = (ys[k + 1]! - ys[k]!) / h[k]! - (h[k]! * (c[k + 1]! + 2 * c[k]!)) / 3;
    out[i] = ys[k]! + d * (b + d * (c[k]! + (d * (c[k + 1]! - c[k]!)) / (3 * h[k]!)));
  }
  return out;
}

/** Lee una tabla en s (con interpolación lineal y tope en las puntas). */
export const lut = (tab: Float32Array, s0: number, inv: number, s: number): number => {
  const u = (s - s0) * inv;
  const n = tab.length - 1;
  if (u <= 0) return tab[0]!;
  if (u >= n) return tab[n]!;
  const i = u | 0;
  return tab[i]! + (tab[i + 1]! - tab[i]!) * (u - i);
};

// ---------------------------------------------------------------------------------------------
// Primitivas del campo de distancias
// ---------------------------------------------------------------------------------------------

/**
 * "Columna": tubo a lo largo de un eje cuya sección es una superelipse que cambia con la altura.
 * Permite dibujar la silueta de frente (a) y de perfil (bf adelante, bb atrás) directamente, fila por fila.
 */
export type Column = {
  s0: number;
  s1: number;
  N: number;
  inv: number;
  cx: Float32Array;
  cz: Float32Array;
  a: Float32Array;
  bf: Float32Array;
  bb: Float32Array;
  n: Float32Array;
  dcx: Float32Array;
  dcz: Float32Array;
  da: Float32Array;
  dbf: Float32Array;
  dbb: Float32Array;
  /** Todas las filas con exponente 2 (elipse): se calcula sin potencias, que son lo más caro del campo. */
  n2: boolean;
};
/** Fila de una columna: [s, centro x, centro z, medio ancho, fondo adelante, fondo atrás, exponente]. */
type ColumnRow = readonly [number, number, number, number, number, number, number];

function makeColumn(rowsIn: ColumnRow[], N = 1024): Column {
  const rows = rowsIn.slice().sort((p, q) => p[0] - q[0]);
  const xs = rows.map((r) => r[0]);
  const s0 = xs[0]!;
  const s1 = xs[xs.length - 1]!;
  const ch = (j: 1 | 2 | 3 | 4 | 5 | 6) =>
    splineTable(
      xs,
      rows.map((r) => r[j]),
      s0,
      s1,
      N,
    );
  const inv = (N - 1) / (s1 - s0);
  // Derivadas a lo largo del eje: el campo las necesita para estimar bien la distancia donde el perfil cambia rápido.
  const der = (t: Float32Array) => {
    const o = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      o[i] = ((t[Math.min(i + 1, N - 1)]! - t[Math.max(i - 1, 0)]!) * inv) / (i === 0 || i === N - 1 ? 1 : 2);
    }
    return o;
  };
  const cx = ch(1);
  const cz = ch(2);
  const a = ch(3);
  const bf = ch(4);
  const bb = ch(5);
  return {
    s0,
    s1,
    N,
    inv,
    cx,
    cz,
    a,
    bf,
    bb,
    n: ch(6),
    dcx: der(cx),
    dcz: der(cz),
    da: der(a),
    dbf: der(bf),
    dbb: der(bb),
    n2: rows.every((r) => r[6] === 2),
  };
}

function colDist(C: Column, lx: number, s: number, lz: number): number {
  const cap = s > C.s1 ? s - C.s1 : C.s0 - s; // > 0 fuera de las tapas
  let u = (s - C.s0) * C.inv;
  if (u < 0) u = 0;
  else if (u > C.N - 1.001) u = C.N - 1.001;
  const i = u | 0;
  const f = u - i;
  const a = C.a[i]! + (C.a[i + 1]! - C.a[i]!) * f;
  const ex = lx - (C.cx[i]! + (C.cx[i + 1]! - C.cx[i]!) * f);
  const ez = lz - (C.cz[i]! + (C.cz[i + 1]! - C.cz[i]!) * f);
  const front = ez >= 0;
  const B = front ? C.bf : C.bb;
  const DB = front ? C.dbf : C.dbb;
  const b = B[i]! + (B[i + 1]! - B[i]!) * f;
  const n = C.n[i]! + (C.n[i + 1]! - C.n[i]!) * f;
  const dx = Math.abs(ex);
  const dz = Math.abs(ez);
  let pxn: number;
  let pzn: number;
  if (C.n2) {
    pxn = (dx / a) * (dx / a);
    pzn = (dz / b) * (dz / b);
  } else {
    pxn = Math.pow(dx / a, n);
    pzn = Math.pow(dz / b, n);
  }
  const sum = pxn + pzn;
  const lim = a < b ? a : b;
  if (sum < 1e-9) return Math.max(-lim, cap);
  const g = C.n2 ? Math.sqrt(sum) : Math.pow(sum, 1 / n);
  const gn = g / sum;
  const gx = dx > 1e-9 ? (gn * pxn) / dx : 0;
  const gz = dz > 1e-9 ? (gn * pzn) / dz : 0;
  // Derivada a lo largo del eje: hace que la estimación de distancia valga también donde el perfil cambia rápido (hombros).
  let gy =
    -gn * ((pxn * C.da[i]!) / a + (pzn * DB[i]!) / b) -
    gx * (ex >= 0 ? 1 : -1) * C.dcx[i]! -
    gz * (front ? 1 : -1) * C.dcz[i]!;
  // Tope: donde el perfil se afina de golpe la derivada se dispara y la distancia estimada se achica aunque el punto esté lejos.
  const gh = Math.sqrt(gx * gx + gz * gz);
  const gr = gy / (1.6 * gh + 1e-12);
  gy /= Math.sqrt(1 + gr * gr); // saturación suave: un tope seco dejaría un pliegue en las uniones
  let d = (g - 1) / Math.sqrt(gh * gh + gy * gy);
  if (d < -lim) d = -lim;
  // Punta en cúpula (sobresale 'lim' más allá del último nudo): una tapa plana deja un pliegue visible donde se une con otra pieza.
  if (cap > 0) {
    const q = d > -lim ? d + lim : 0;
    return Math.sqrt(q * q + cap * cap) - lim;
  }
  return d;
}

/** Elipsoide: [centro x, y, z, radio x, y, z]. */
type Ell = readonly [number, number, number, number, number, number];
/** Elipsoide "en huevo": igual, más el radio hacia arriba (sube largo y no deja escalón). */
type Egg = readonly [number, number, number, number, number, number, number];

function ell(
  x: number,
  y: number,
  z: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
): number {
  const px = (x - cx) / rx;
  const py = (y - cy) / ry;
  const pz = (z - cz) / rz;
  const k0 = Math.sqrt(px * px + py * py + pz * pz);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const qx = px / rx;
  const qy = py / ry;
  const qz = pz / rz;
  return (k0 * (k0 - 1)) / Math.sqrt(qx * qx + qy * qy + qz * qz);
}
const eggDist = (e: Egg, x: number, y: number, z: number) =>
  ell(x, y, z, e[0], e[1], e[2], e[3], mix(e[4], e[6], smoothstep(-0.05, 0.05, y - e[1])), e[5]);

/** Cono redondeado entre dos puntos (cápsula con dos radios). */
type Cone = {
  ax: number;
  ay: number;
  az: number;
  dx: number;
  dy: number;
  dz: number;
  r1: number;
  r2: number;
  l2: number;
  rr: number;
  a2: number;
  il2: number;
};
function makeCone(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  r1: number,
  r2: number,
): Cone {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const l2 = dx * dx + dy * dy + dz * dz;
  const rr = r1 - r2;
  return { ax, ay, az, dx, dy, dz, r1, r2, l2, rr, a2: l2 - rr * rr, il2: 1 / l2 };
}
function coneDist(c: Cone, x: number, y: number, z: number): number {
  const px = x - c.ax;
  const py = y - c.ay;
  const pz = z - c.az;
  const yy = px * c.dx + py * c.dy + pz * c.dz;
  const zz = yy - c.l2;
  const vx = px * c.l2 - c.dx * yy;
  const vy = py * c.l2 - c.dy * yy;
  const vz = pz * c.l2 - c.dz * yy;
  const x2 = vx * vx + vy * vy + vz * vz;
  const y2 = yy * yy * c.l2;
  const z2 = zz * zz * c.l2;
  const k = Math.sign(c.rr) * c.rr * c.rr * x2;
  if (Math.sign(zz) * c.a2 * z2 > k) return Math.sqrt(x2 + z2) * c.il2 - c.r2;
  if (Math.sign(yy) * c.a2 * y2 < k) return Math.sqrt(x2 + y2) * c.il2 - c.r1;
  return (Math.sqrt(x2 * c.a2 * c.il2) + yy * c.rr) * c.il2 - c.r1;
}

/** Caja de esquinas redondeadas (medidas = medios lados antes de redondear). */
function rbox(x: number, y: number, z: number, bx: number, by: number, bz: number): number {
  const qx = Math.abs(x) - bx;
  const qy = Math.abs(y) - by;
  const qz = Math.abs(z) - bz;
  const px = qx > 0 ? qx : 0;
  const py = qy > 0 ? qy : 0;
  const pz = qz > 0 ? qz : 0;
  return Math.sqrt(px * px + py * py + pz * pz) + Math.min(Math.max(qx, qy, qz), 0);
}

// ---------------------------------------------------------------------------------------------
// Cabeza: se esculpe en su propio marco, en metros de una cabeza de hombre (23 cm de la coronilla al mentón):
// x >= 0 hacia el costado, y = 0 a la altura de los ojos, z = 0 en el oído y hacia adelante la cara.
// Rasgos de escultura de arcilla bien terminada: hondura moderada (unos milímetros) y bordes nítidos (radios de 1 a
// 3 mm), sin pupilas ni pelo. Muy hondos se leían inquietantes (cuencas de calavera, labios como dientes); muy suaves,
// borrosos (la cara de un maniquí de vidriera).
// Cada grupo de rasgos se evalúa solo dentro de su caja, y la caja deja margen de sobra alrededor de lo que el grupo
// toca: un corte dentro de la zona de influencia deja una raya en el sombreado.
// ---------------------------------------------------------------------------------------------

export type HeadSpec = {
  /** Rama y cuerpo de la mandíbula. */
  ramus: Cone;
  jawBody: Cone;
  /**
   * Dorso de la nariz: la arista va de la raíz (bajo el entrecejo) a la punta; [y, z] de la raíz, dirección unitaria
   * [y, z] y largo (m). `ridge`: radio de la arista.
   */
  dorsum: readonly [number, number, number, number, number];
  ridge: number;
  /** Elipsoides [centro, radios]: mejilla, piso de la boca, mentón, pómulo, masetero. */
  cheek: Ell;
  forehead: Egg;
  floor: Ell;
  chin: Ell;
  cheekbone: Ell;
  masseter: Ell;
  /** Cejas: altura de la punta de adentro, cuánto sube el arco, cuánto sobresalen y medio alto del borde de abajo (m). */
  browY: number;
  browArch: number;
  browA: number;
  browH: number;
  /** Entrecejo: cuánto sobresale (m). */
  glabella: number;
  /**
   * Ojo cerrado: centro (x, y), medio ancho del párpado y hondura de la cuenca (m), qué parte de la cuenca devuelve el
   * globo bajo los párpados (0 a 1), cuánto se mete el ojo entero (m, sin bordes), hasta dónde sube el párpado de
   * arriba (m) y hondura de la línea donde se juntan los párpados (m).
   */
  eyeX: number;
  eyeY: number;
  eyeW: number;
  socketA: number;
  lidA: number;
  eyeSet: number;
  lidTop: number;
  lidLine: number;
  /** Cuánto más nítido es el pliegue del párpado de arriba que el resto del borde del globo (0 a 0,58). */
  crease: number;
  /** Escala de la nariz. */
  nose: number;
  /**
   * Boca: altura de la raya, medio ancho, alto del labio de arriba y del de abajo (en el medio), cuánto sobresale cada
   * uno, hondura de la raya y del surco sobre el mentón (m).
   */
  mouthY: number;
  mouthW: number;
  upperH: number;
  lowerH: number;
  upperLip: number;
  lowerLip: number;
  line: number;
  sulcus: number;
  /** Cuánto suben los dos picos del arco del labio de arriba (m). */
  bow: number;
  /** Hondura del arco de los dientes (z de su centro): la mujer, más metido, sin boca en trompa. */
  muzzle: number;
  /** Alto de la cara debajo de los ojos (1 = hombre): la mujer la tiene un poco más corta. */
  fy: number;
};

function makeHead(F: boolean): HeadSpec {
  const p = <T>(m: T, f: T): T => (F ? f : m);
  // La mujer: mandíbula más angosta y corta, mentón redondo y chico, ceja más alta y en arco, sin arco óseo, nariz más
  // chica y fina, mejilla llena y alta, labios algo más llenos. El hombre: ángulo de la mandíbula marcado, mentón
  // ancho, cejas bajas y rectas.
  // Ángulo de la mandíbula: alto y adentro, así de frente la cara baja se afina en V hasta el mentón. La de la mujer,
  // más angosta y más alta: con la del hombre, el tercio de abajo era igual de ancho y la cara no se leía femenina.
  const gx = p(0.0395, 0.0325);
  const gy = p(-0.071, -0.062);
  const gz = p(-0.004, 0.0);
  // Arista del dorso: de la raíz, escondida bajo el entrecejo, a la punta, a unos 35° de la vertical.
  const ya = 0.0105;
  const za = 0.086;
  const yb = -0.0335;
  const zb = 0.1173;
  const dl = Math.hypot(yb - ya, zb - za);
  return {
    ramus: makeCone(p(0.048, 0.043), -0.026, -0.009, gx, gy, gz, p(0.012, 0.009), p(0.011, 0.008)),
    // Cuerpo de la mandíbula: termina angosto y atrás, en el mentón (ancho y adelante, la cara terminaba en un bulbo),
    // y más grueso adelante, así la línea va derecha del mentón al ángulo sin quebrarse debajo de la comisura.
    jawBody: makeCone(
      gx,
      gy,
      gz,
      p(0.012, 0.0085),
      p(-0.097, -0.09),
      p(0.062, 0.059),
      p(0.0105, 0.008),
      p(0.017, 0.0135),
    ),
    dorsum: [ya, za, (yb - ya) / dl, (zb - za) / dl, dl],
    // En la nariz de la mujer (al 87 %) queda en 2,3 mm, más fina; más chica, el campo quebraba en el medio.
    ridge: p(0.0025, 0.0026),
    // Mejilla llena y ancha, de la nariz al masetero: angosta dejaba un hueco bajo el pómulo y la cara se veía chupada.
    // No baja tanto: colgando hasta el mentón, la cara terminaba en un bulbo.
    cheek: p<Ell>([0.031, -0.043, 0.03, 0.036, 0.036, 0.055], [0.03, -0.041, 0.034, 0.035, 0.039, 0.057]),
    // Frente casi vertical hasta unos 7 cm sobre los ojos (más corta, de perfil huía hacia atrás como un huevo). La de
    // la mujer, igual de vertical: redonda y adelantada se leía como la frente abombada de una nena.
    forehead: p<Egg>([0, 0.046, 0.03, 0.064, 0.08, 0.061, 0.066], [0, 0.047, 0.031, 0.064, 0.08, 0.06, 0.066]),
    // Piso de la boca chico y alto: la cara de abajo del mentón queda casi horizontal y forma ángulo con el cuello (con
    // uno grande bajaba en rampa hasta el cuello y se leía como papada).
    floor: p<Ell>([0, -0.095, 0.034, 0.031, 0.015, 0.034], [0, -0.091, 0.033, 0.026, 0.014, 0.032]),
    // Mentón chico y atrás de la boca: de perfil la nariz es lo que más sobresale y la boca y el mentón van quedando
    // atrás, como en la referencia (a plomo con el labio, la cara se veía chata y el mentón adelantado).
    // Con una punta definida (unida con filete corto): blando, el mentón se perdía en una curva y la cara volvía al
    // maniquí de vidriera.
    chin: p<Ell>([0, -0.0985, 0.0855, 0.015, 0.0135, 0.014], [0, -0.0935, 0.0852, 0.0112, 0.012, 0.0125]),
    // Pómulo: un plano apenas marcado entre el frente y el costado de la cara (sin él la mejilla era un degradé). El de
    // la mujer, más alto y más lleno.
    cheekbone: p<Ell>([0.049, -0.015, 0.046, 0.02, 0.015, 0.022], [0.045, -0.009, 0.05, 0.022, 0.018, 0.025]),
    // El masetero llega hasta debajo del pómulo (sin eso, de 3/4 quedaba un pocito oscuro delante de la oreja) y baja
    // hasta la mandíbula.
    masseter: p<Ell>([0.044, -0.044, 0.014, 0.0155, 0.038, 0.04], [0.041, -0.04, 0.015, 0.0145, 0.034, 0.04]),
    // Ceja: un plano con el borde de abajo nítido, que da sombra sobre el ojo. La de la mujer, más alta, en arco y más
    // suave; el hombre, con el entrecejo apenas marcado (hundido, se leía como ceño fruncido).
    browY: p(0.0115, 0.0155),
    browArch: p(0.0025, 0.0055),
    browA: p(0.0024, 0.0019),
    browH: p(0.0045, 0.0055),
    glabella: p(0.0017, 0.0016),
    eyeX: p(0.032, 0.031),
    eyeY: 0,
    eyeW: p(0.0135, 0.0135),
    // Cuenca moderada (nada de calavera): unos 4 mm bajo la ceja; el globo la devuelve casi entera.
    socketA: p(0.0035, 0.003),
    lidA: p(0.8, 0.72),
    eyeSet: p(0, 0.0014),
    // El párpado de la mujer sube hasta la ceja sin pliegue marcado (con la ceja alta, el pliegue quedaba como un
    // segundo arco entre la ceja y el ojo).
    lidTop: p(0.0088, 0.0112),
    lidLine: p(0.0009, 0.0008),
    // El de la mujer, liso: con el pliegue nítido el párpado se leía hinchado, como dormido.
    crease: p(0.16, 0.04),
    nose: p(1, 0.87),
    mouthY: p(-0.0695, -0.068),
    mouthW: p(0.0225, 0.021),
    // La mujer, labios algo más llenos y el arco del de arriba más marcado.
    upperH: p(0.0058, 0.0062),
    lowerH: p(0.0085, 0.0092),
    upperLip: p(0.0011, 0.0013),
    lowerLip: p(0.0016, 0.0019),
    line: p(0.0009, 0.0008),
    sulcus: p(0.0015, 0.0013),
    bow: p(0.0009, 0.0012),
    // La boca, unos 2,5 mm más adelante que antes: los labios casi no asomaban de perfil.
    muzzle: p(0.0765, 0.0735),
    fy: p(1, 0.94),
  };
}

// Núcleo compacto (1 - r²)³: liso y exactamente 0 desde r = 1, así un relieve se puede saltear fuera de su caja sin
// dejar saltos en el campo.
const k3 = (r2: number) => (r2 < 1 ? (1 - r2) * (1 - r2) * (1 - r2) : 0);
// max(u, 0) con el quiebre redondeado en un ancho k: un relieve con borde marcado pero sin arista.
const softPos = (u: number, k: number) => (u >= k ? u : u <= -k ? 0 : ((u + k) * (u + k)) / (4 * k));
// Costados del dorso de la nariz: a 55° del plano de la cara.
const W_COS = Math.cos((35 * Math.PI) / 180);
const W_SIN = Math.sin((35 * Math.PI) / 180);

const EAR_TILT = (15 * Math.PI) / 180; // la oreja se inclina hacia atrás
const EAR_FLARE = (22 * Math.PI) / 180; // y se abre hacia afuera por detrás
const ETc = Math.cos(EAR_TILT);
const ETs = Math.sin(EAR_TILT);
const EFc = Math.cos(EAR_FLARE);
const EFs = Math.sin(EAR_FLARE);

const ellE = (x: number, y: number, z: number, e: Ell) => ell(x, y, z, e[0], e[1], e[2], e[3], e[4], e[5]);
// Hondura del cuello respecto de su ancho.
const NECK_Z = 0.88;

/**
 * ¿Puede un grupo de rasgos (todo dentro de la esfera de centro c y radio r) cambiar la distancia d, si se une con
 * filete k? Si la esfera queda a más de |d| + k, ninguno de sus rasgos llega: saltearlo no deja ningún salto en el
 * campo, ni sobre la superficie ni lejos de ella (la oclusión mira hasta 9 cm afuera).
 */
const reaches = (
  x: number,
  y: number,
  z: number,
  cx: number,
  cy: number,
  cz: number,
  r: number,
  d: number,
  k: number,
) => Math.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - r < Math.abs(d) + k;

// Líneas de los rasgos, en el marco de la cabeza. También las usa la malla, que se parte más fino a lo largo de ellas.
/** Debajo de los ojos la cara de la mujer es más corta: se esculpe en un marco estirado en y (suave, sin quiebre). */
export const faceFy = (hd: HeadSpec, y: number) => y * (1 + (1 / hd.fy - 1) * smoothstep(0, -0.03, y));
/** Altura de la ceja (el borde nítido queda unos 2 mm más abajo): más alta en el medio del arco. */
export const browLineY = (hd: HeadSpec, x: number) => hd.browY + hd.browArch * k3(((x - 0.03) / 0.032) ** 2);
/** Avance a lo largo del ojo: -1 en el lagrimal, 1 en el rabillo. */
export const lidU = (hd: HeadSpec, x: number) => (x - hd.eyeX - 0.0005) / hd.eyeW;
/** Altura de la línea de los párpados: un arco apenas caído, el rabillo de afuera un poco más alto. */
export const lidLineY = (hd: HeadSpec, u: number) => hd.eyeY - 0.0016 + 0.003 * u * u + 0.0008 * u;
/** Altura sobre la raya de la boca (en el marco estirado), con las comisuras apenas hacia arriba: gesto sereno. */
export const mouthT = (hd: HeadSpec, x: number, fy: number) => fy - hd.mouthY - 0.0006 * (x / hd.mouthW) ** 2;
/**
 * Alto del labio de arriba: su borde, con el arco en V suave y los dos picos a unos 4 mm del medio (con dos campanas y
 * el medio chato se leía como una muesca trapezoidal). La V se redondea en unos 3 mm: par en x y sin quiebre en x = 0.
 */
export const upperLipH = (hd: HeadSpec, x: number) => {
  const q = (x / hd.mouthW) ** 2;
  const x2 = x * x;
  return hd.upperH * (q < 1 ? 1 - q : 0) + 1.6 * hd.bow * (1 - Math.exp(-x2 / 9e-6)) * Math.exp(-x2 / 5.6e-5);
};

/** Distancia a la cabeza, en su marco (ver arriba). */
function headDist(hd: HeadSpec, x: number, y: number, z: number): number {
  // Cráneo: huevo más alto que hondo, apoyado sobre el cuello (si quedaba atrás, de perfil la nuca sobresalía 5 cm y la
  // cabeza se leía como un huevo inclinado), con la frente casi vertical.
  // Arriba se ensancha y se achata: angosto y alto, la cabeza de frente era un huevo con la punta arriba (de maniquí
  // de vidriera); la referencia tiene un domo ancho, más ancho en las sienes que en las mejillas.
  // La nuca, un 7 % más corta que el frente: de perfil era enorme y la cara se veía chica, de nena.
  const rx = 0.0755 + 0.0045 * smoothstep(-0.01, 0.05, y) + 0.006 * smoothstep(0.03, 0.09, y);
  const ry = mix(0.082, 0.092, smoothstep(-0.05, 0.05, y - 0.02));
  let d = ell(x, y, z, 0, 0.02, -0.003, rx, ry, z < -0.003 ? 0.084 : 0.09);
  d = smin(d, eggDist(hd.forehead, x, y, z), 0.022);
  // Cara: todos sus rasgos caben en la caja x < 0,07, -0,12 < y < 0,036, z > -0,025, y el filete más ancho es de
  // 3,8 cm. Lejos de esa caja (nuca y coronilla, la mitad de la cabeza) no cambia nada y se saltea.
  if (Math.max(x - 0.07, -0.12 - y, y - 0.036, -0.025 - z) < Math.abs(d) + 0.038) {
    const fy = faceFy(hd, y);
    // Macizo de la cara (maxilar), mejillas llenas y piso de la boca.
    // La mejilla y el cuerpo de la mandíbula llegan hasta el medio: se unen con su espejo antes que con la cara (solos,
    // el campo quebraba en x = 0 y dejaba una raya vertical en el mentón).
    d = smin(d, ell(x, fy, z, 0, -0.032, 0.036, 0.051, 0.055, 0.06), 0.025);
    d = smin(d, smin(ellE(x, fy, z, hd.cheek), ellE(-x, fy, z, hd.cheek), 0.012), 0.022);
    d = smin(d, ellE(x, fy, z, hd.floor), 0.02);
    // Mandíbula: rama y cuerpo (la línea que va del ángulo al mentón) y el mentón. Rama y cuerpo se unen suave (con
    // una unión seca quedaba una V en el ángulo) y con filete largo a la cara: corto, dejaba un pliegue de la mejilla
    // al ángulo.
    const jaw = smin(coneDist(hd.jawBody, x, fy, z), coneDist(hd.jawBody, -x, fy, z), 0.012);
    d = smin(d, smin(coneDist(hd.ramus, x, fy, z), jaw, 0.012), 0.038);
    d = smin(d, ellE(x, fy, z, hd.chin), 0.016);
    // Relleno entre la boca y la mandíbula, unido con su espejo: sin él, de la comisura al ángulo de la mandíbula bajaba
    // un valle (pliegue de marioneta, de papada en el lado en sombra) que avejentaba la cara.
    const jowl = (xx: number) => ell(xx, fy, z, 0.031, -0.078, 0.052, 0.016, 0.024, 0.022);
    d = smin(d, smin(jowl(x), jowl(-x), 0.01), 0.026);
    // Pómulo, y debajo el masetero, que rellena la cara hasta la oreja (sin él, de perfil quedaba una banda hundida
    // bajo el pómulo, como la tira de una máscara).
    d = smin(d, ellE(x, fy, z, hd.cheekbone), 0.024);
    // Filete ancho: con uno corto quedaba un lomo entre mejilla y masetero que en el lado en sombra se leía como un
    // pliegue vertical (avejentaba la cara).
    d = smin(d, ellE(x, fy, z, hd.masseter), 0.032);
    // Sien: apenas hundida (sin relleno quedaba un pozo oscuro detrás del ojo).
    d = smin(d, ell(x, y, z, 0.054, 0.01, 0.034, 0.012, 0.022, 0.024), 0.02);
    // Arco de los dientes: empuja la boca hacia adelante y los labios lo siguen (se curvan hacia atrás en las comisuras).
    // Inclinado hacia atrás abajo: de perfil, el labio de abajo y el mentón quedan detrás del de arriba.
    // Con filete largo hacia la mejilla: más angosto, de la comisura a la mandíbula bajaba un pliegue de marioneta.
    // Curvado: la boca envuelve el arco y cae unos 7 mm hacia las comisuras (más ancho, era una calcomanía sobre un
    // plano y de 3/4 la mitad lejana no se acortaba).
    if (reaches(x, y, z, 0, -0.068, 0.08, 0.044, d, 0.028)) {
      d = smin(d, ell(x, fy, z - 0.14 * (fy + 0.067), 0, -0.067, hd.muzzle, 0.03, 0.028, 0.026), 0.026);
    }
    // Nariz recta y fina: un dorso en cuña, de costados planos y arista redondeada, que baja desde la raíz bajo el
    // entrecejo hasta la punta (redondo, era un tubo que salía a la altura de los ojos; de frente no se veía el puente).
    // La punta es el final redondeado del dorso (una bola aparte se leía como una papa), con el lóbulo, la columela y
    // las aletas pegadas a la punta. Sin narinas: de frente quedaban dos pozos oscuros.
    if (reaches(x, y, z, 0, -0.016, 0.098, 0.04, d, 0.01)) {
      const s = hd.nose;
      const nx = x / s;
      const ny = y / s;
      const nz = (z - 0.087) / s + 0.087;
      // Dorso, en el marco de su arista: t a lo largo (0 en la raíz), h hacia afuera (0 sobre la arista).
      const [ya, za, ay, az, dl] = hd.dorsum;
      const t = (ny - ya) * ay + (nz - za) * az;
      const h = (ny - ya) * az - (nz - za) * ay;
      // La arista se ensancha hacia abajo hasta ser la punta (una pieza aparte quedaba como una bolita pegada) y se
      // hunde apenas antes de llegar: el quiebre sobre la punta.
      const u = clamp(t / dl, 0, 1);
      const rho = hd.ridge * (0.85 + 0.65 * u * u);
      const hh = h + rho + 0.0005 * Math.exp(-(((u - 0.78) / 0.08) ** 2));
      // Los costados, más parados hacia la punta: ahí la cara queda a casi 2 cm de la arista y, a 55°, la base de la
      // cuña era una pirámide ancha.
      // (unitarios: si no, el campo saltaba donde la punta redonda pasa a los costados planos).
      const wt = smoothstep(0.3 * dl, dl, t);
      const wl = Math.hypot(mix(W_COS, 0.927, wt), mix(W_SIN, 0.375, wt));
      const wc = mix(W_COS, 0.927, wt) / wl;
      const ws = mix(W_SIN, 0.375, wt) / wl;
      let n = (nx * ws - hh * wc < 0 ? Math.sqrt(nx * nx + hh * hh) : nx * wc + hh * ws) - rho;
      // Cortada bien atrás de la cara (cortada antes, la cuña quedaba flotando delante de la mejilla), arriba y en la punta.
      n = smax(smax(smax(n, -h - 0.022, 0.004), -t - 0.012, 0.004), t - dl, 0.006);
      // Debajo de la punta, el lóbulo de la nariz, que la une con las aletas (sin él, la punta era una bolita en la punta
      // de un palito), y la columela metida detrás (de frente asomaba como otra bolita).
      n = smin(n, ell(nx, ny, nz, 0, -0.035, 0.1056, 0.0068, 0.0062, 0.0098), 0.004);
      n = smin(n, ell(nx, ny, nz, 0, -0.0395, 0.0985, 0.0034, 0.0036, 0.009), 0.004);
      // Filete corto con la cara: los costados del dorso se leen como planos.
      d = smin(d, n * s, 0.007);
      // Las aletas, unidas con su espejo (sola cada una quebraba el campo bajo la nariz). El surco que las rodea dibuja
      // la aleta con un filete de 6 mm: más chico, el surco salía oscuro y granulado; fundidas, eran un bulto.
      const ala = (lx: number) => ell(lx, ny, nz, 0.0088, -0.0386, 0.0972, 0.0034, 0.0042, 0.006);
      d = smin(d, smin(ala(nx), ala(-nx), 0.003) * s, 0.006);
    }
    // Rasgos chicos como relieve: corren la superficie unos milímetros (no la reemplazan), así quedan de hondura
    // moderada y con el borde nítido, sin los bultos ni los pozos que dejaban las piezas sueltas. Solo la cara de
    // adelante: detrás de la superficie, bien adentro, no cambia nada.
    // Ojos y cejas: la ceja es un plano con el borde de abajo nítido; debajo, una cuenca moderada con el globo cerrado
    // en almendra, y la línea nítida donde se juntan los párpados (un poco por debajo del medio, el de arriba monta
    // apenas sobre el de abajo). La raíz de la nariz es la silla entre el entrecejo y el dorso.
    // Los relieves corren la superficie a lo sumo unos 4 mm: lejos de ella (más de 2 cm, adonde llegan las muestras
    // largas de la oclusión) se apagan de a poco y se saltean, sin saltos en el campo.
    const near = 1 - smoothstep(0.012, 0.02, Math.abs(d));
    if (near > 0 && x < 0.066 && y > -0.032 && y < 0.042 && z > 0.03) {
      const ex = x - hd.eyeX;
      const ey = y - hd.eyeY;
      const tb = y - browLineY(hd, x);
      // Hacia arriba se funde con la frente; abajo, el borde nítido, que se ablanda hacia el entrecejo y se corta antes
      // (llegando al medio, las dos cejas se unían en una barra sobre la nariz, como un ceño o unas antiparras).
      const brow =
        k3((tb / (tb > 0 ? 0.02 : hd.browH + 0.006 * k3((x / 0.018) ** 2))) ** 2) * k3(((x - 0.031) / 0.026) ** 2);
      // Cuenca: honda bajo la ceja y casi nada debajo del ojo, donde el globo la tapa entera: con la cuenca bajando
      // hasta la mejilla, su borde de abajo dejaba un aro alrededor del ojo, como antiparras. Hacia la sien, más corta.
      const sx = ex / (ex > 0 ? 0.025 : 0.018);
      const sy = (ey - 0.002) / (ey > 0.002 ? hd.browY : 0.009); // arriba llega hasta la ceja
      // Hacia la sien, menos honda: de 3/4 esa ladera queda de canto y el ojo lejano se leía como un aro (antiparras).
      const socket = (1 - smoothstep(0.3, 1, Math.sqrt(sx * sx + sy * sy))) * (1 - 0.4 * smoothstep(0.15, 0.9, sx));
      // Globo bajo los párpados: el borde de arriba marcado (el pliegue del párpado) y el resto suave, fundido con la
      // mejilla. Hacia la sien se apaga más ancho que la cuenca: si terminaba antes, entre los dos quedaba un surco que
      // dibujaba la almendra entera, como un ojo abierto de historieta.
      // Hacia la sien llega casi hasta el borde de la cuenca: si terminaba antes, de 3/4 el ojo lejano era un aro
      // oscuro con el globo hinchado en el medio (antiparras).
      const gx = lidU(hd, x);
      const gxr = (ex - 0.0005) / (ex > 0.0005 ? 0.022 : hd.eyeW);
      const gy = ey - 0.0005;
      const gr = gxr * gxr + (gy / ((gy > 0 ? hd.lidTop : 0.0075) * (1 - 0.35 * gxr * gxr))) ** 2;
      const dome = softPos(
        1 - gr,
        0.58 - hd.crease * smoothstep(-0.002, 0.004, gy) * (1 - smoothstep(0.35, 1, gxr * gxr)),
      );
      // La línea de los párpados da el ancho del ojo.
      const tl = y - lidLineY(hd, gx);
      const win = gx * gx < 1 ? (1 - gx * gx) ** 1.5 : 0;
      const lid =
        win *
        (hd.lidLine * Math.exp(-((tl / 0.0011) ** 2)) -
          0.00035 * smoothstep(-0.0012, 0.0012, tl) * (1 - smoothstep(0.002, 0.006, tl)));
      // La raíz de la nariz es la silla entre el entrecejo y el dorso, sin hundimiento propio: uno que llegaba hasta los
      // ojos dejaba una banda oscura de ojo a ojo.
      const glab = k3((x / 0.02) ** 2 + ((y - 0.017) / 0.013) ** 2);
      // El globo devuelve una parte de la cuenca (no se suma aparte): así nunca sobresale, y debajo del ojo no queda el
      // lomito que dejaba sumado, que se leía como el borde de abajo de la almendra.
      // La mujer, con la mejilla llena, además lleva el ojo entero un poco más adentro, sin bordes nuevos.
      d +=
        near *
        smoothstep(0.03, 0.055, z) *
        (hd.socketA * socket * (1 - mix(hd.lidA, 0.9, smoothstep(0.001, -0.004, gy)) * dome) +
          hd.eyeSet * k3((ex / 0.03) ** 2 + ((ey + 0.002) / 0.024) ** 2) +
          lid -
          hd.browA * brow -
          hd.glabella * glab);
    }
    // Boca: el labio de arriba con su borde nítido y el arco en el medio, el de abajo más lleno y redondo, la raya
    // fina con las comisuras apenas hacia arriba (gesto sereno), el surco bajo la nariz y el de sobre el mentón.
    if (near > 0 && x < 0.034 && fy > -0.1 && fy < -0.044 && z > 0.05) {
      const q = (x / hd.mouthW) ** 2;
      const t = mouthT(hd, x, fy);
      const xw = q < 1 ? 1 - q : 0;
      const xw15 = xw * Math.sqrt(xw);
      const vU = upperLipH(hd, x);
      const vL = hd.lowerH * xw ** 0.6;
      // El de arriba, un montículo redondo cortado por su borde nítido (con meseta se leía como una calcomanía); el
      // borde se ablanda hacia las comisuras, así el labio se funde con la piel en vez de quedar contorneado.
      const uu = (t - 0.6 * vU) / (0.6 * vU + 1e-4);
      const bw = 0.0008 + 0.0013 * (1 - xw15);
      const upper = (uu * uu < 1 ? (1 - uu * uu) ** 1.5 : 0) * smoothstep(vU + bw, vU - bw, t) * xw ** 0.7;
      // El de abajo, un montículo redondo (con meseta se leía como una barra), más angosto hacia las comisuras.
      const lower = k3(((t + 0.42 * vL) / (0.6 * vL + 0.0012)) ** 2) * xw;
      const line = Math.exp(-((t / 0.0011) ** 2)) * k3(q);
      // Comisuras: terminan en un pocito redondo (en punta se veían como un corte).
      const pit = k3(((x - 0.94 * hd.mouthW) / 0.0034) ** 2 + (t / 0.0028) ** 2);
      // Surco bajo la nariz entre dos crestas suaves que se juntan hacia arriba (pares en x: sin quiebre en el medio).
      const up = smoothstep(vU + 0.0004, vU + 0.005, t) * (1 - smoothstep(0.013, 0.021, t));
      const cx = 0.0037 - 0.0009 * smoothstep(vU, vU + 0.011, t);
      const philtrum =
        up * (Math.exp(-((x / 0.003) ** 2)) - 0.5 * Math.exp(-(((x * x - cx * cx) / (2 * cx * 0.0024)) ** 2)));
      // Surco sobre el mentón, ancho y más abajo que el labio (pegado a él, contorneaba la boca), apagado en las comisuras.
      const sulcus = Math.exp(-(((t + vL + 0.006) / 0.0042) ** 2)) * k3((x / 0.021) ** 2) * xw15;
      d +=
        near *
        smoothstep(0.05, 0.075, z) *
        (hd.line * line +
          0.0003 * pit +
          0.00045 * philtrum +
          hd.sulcus * sulcus -
          hd.upperLip * upper -
          hd.lowerLip * lower);
    }
  }
  // Oreja: una placa ovalada con el borde (hélice) levantado y la concha hundida, inclinada y abierta hacia atrás;
  // por detrás se apoya en la cabeza con un relleno ancho (con uno chico quedaba una grieta dentada entre el borde y el
  // cráneo, más angosta que la malla). Despegada unos milímetros: pegada, de frente no se leía la C. La concha es poco
  // honda y con filete ancho: honda y con filete de 3 mm, el borde de adelante salía serruchado, como una costura.
  if (reaches(x, y, z, 0.073, -0.012, -0.014, 0.044, d, 0.012)) {
    const ex = x - 0.073;
    const ey = y + 0.01;
    const ez = z + 0.012;
    const v = ey * ETc + ez * ETs;
    const w0 = ez * ETc - ey * ETs;
    const u = ex * EFc + w0 * EFs;
    const w = w0 * EFc - ex * EFs;
    let e = ell(u, v, w, 0.003, 0, 0, 0.0075, 0.03, 0.0172);
    e = smax(e, -ell(u, v, w, 0.0125, -0.003, 0.002, 0.0058, 0.018, 0.009), 0.0065);
    e = smin(e, ell(u, v, w, -0.006, -0.004, -0.003, 0.0105, 0.024, 0.014), 0.009);
    d = smin(d, e, 0.012);
  }
  return d;
}

// ---------------------------------------------------------------------------------------------
// Plantilla: números de la escultura. Alturas como fracción de la altura; anchos en metros.
// ---------------------------------------------------------------------------------------------

/** Alturas de referencia, como fracción de la altura del cuerpo. */
export const LEVELS = {
  ankle: 0.045,
  calf: 0.205,
  knee: 0.285,
  thigh: 0.4,
  crotch: 0.472,
  hip: 0.515,
  lowBelly: 0.555,
  waist: 0.605,
  underbust: 0.665,
  chest: 0.725,
  armpit: 0.762,
  shoulder: 0.79,
  shoulderTop: 0.808,
  trap: 0.835,
  neck: 0.853,
  neckTop: 0.862,
  jaw: 0.885,
} as const;

export type Spec = {
  sex: BodySex;
  /** Altura de la plantilla, en metros. */
  H: number;
  female: boolean;
  torso: Column;
  leg: Column;
  arm: Column;
  footX: number;
  footS: number;
  glute: Egg;
  pubis: Egg;
  slitTop: number;
  bust: Ell | null;
  neck: Cone;
  /** Tendones del cuello (esternocleidomastoideos), de detrás de la oreja al esternón. */
  scm: Cone;
  /** Cabeza: origen de su marco (a la altura de los ojos, con z = 0 en el oído) y escala; ver headDist. */
  headO: readonly [number, number, number];
  hs: number;
  head: HeadSpec;
  /**
   * Cortes entre piezas que se mallan aparte y se solapan unos milímetros (cada una termina en una tapa redondeada
   * escondida dentro de la otra): la cabeza se malla desde headLo y el cuerpo llega hasta bodyHi; los pies llegan hasta
   * footHi y el cuerpo arranca en bodyLo. La unión de la cabeza va en la base del cuello, donde la piel dobla hacia los
   * hombros y se disimula (a media altura del cuello se veía una raya tenue).
   */
  cuts: { headLo: number; bodyHi: number; bodyLo: number; footHi: number };
  /** Ángulo del brazo en la plantilla (abierto, para medir el pecho sin brazos) y ángulo relajado al que se baja. */
  thetaT: number;
  relax: number;
  /** Articulación del hombro. */
  J: readonly [number, number, number];
  tBiceps: number;
  tElbow: number;
  tWrist: number;
  tTip: number;
  /** Curva del antebrazo hacia adelante, a lo largo del brazo. */
  armCz: { s0: number; s1: number; inv: number; tab: Float32Array };
  deltoid: Ell;
  /** Escala de la mano, ancho extra (la mujer, más angosta) y giro de su marco. */
  hd: number;
  handW: number;
  handRot: number;
  fingers: Cone[];
  thumb: readonly [Cone, Cone, Cone];
  /** Relieves: 10 números por relieve (centro, radios inversos, amplitud, coseno y seno del giro, tipo). */
  bumps: Float64Array;
};

type TorsoRow = readonly [number, number, number, number, number];
type LegRow = readonly [number, number, number, number, number, number];
/** [x, altura (fracción), z, rx, ry, rz, amplitud (m), giro en grados, tipo]. */
type Bump = readonly [number, number, number, number, number, number, number, number, 0 | 1 | 2];

export function makeSpec(sex: BodySex): Spec {
  const F = sex === 'female';
  /** p(hombre, mujer) elige el valor según el sexo. */
  const p = <T>(m: T, f: T): T => (F ? f : m);
  const H = p(1.75, 1.63);
  const L = LEVELS;

  // Tronco: [altura, medio ancho, z frente, z espalda, exponente (2 = elipse, más = más "cajón")].
  // En la cadera el tronco es apenas más angosto y menos cajón que el arranque de la pierna: si sobresale, donde
  // termina deja un escalón horizontal que se lee como la línea de un calzoncillo.
  // De perfil dibuja la S de la columna: dorsal hacia atrás (omóplatos), lumbar hacia adelante, sacro otra vez atrás.
  // El hombre en V: la cintura más redonda y angosta de frente que el pecho, y los dorsales abren hacia la axila.
  // El bajo vientre llega adelante casi hasta el frente de los muslos: si quedaba atrás, entre los dos se marcaba un
  // valle horizontal de cadera a cadera, como el borde de un calzoncillo.
  const torso = p<TorsoRow[]>(
    [
      // baja afinándose de a poco: un quiebre acá se ve como una raya en el glúteo
      [0.462, 0.026, 0.038, -0.02, 2.1],
      [0.47, 0.046, 0.062, -0.042, 2.1],
      [0.479, 0.074, 0.084, -0.062, 2.1],
      [0.488, 0.104, 0.093, -0.077, 2.15],
      [0.497, 0.13, 0.096, -0.089, 2.15],
      [0.506, 0.149, 0.098, -0.098, 2.15],
      [L.hip, 0.158, 0.099, -0.104, 2.2],
      [L.lowBelly, 0.152, 0.107, -0.097, 2.25],
      [L.waist, 0.148, 0.115, -0.09, 2.3],
      [0.635, 0.151, 0.115, -0.095, 2.3],
      [L.underbust, 0.16, 0.116, -0.106, 2.3],
      [L.chest, 0.168, 0.12, -0.129, 2.4],
      // Hombros redondeados también de perfil: con la sección más "cajón" (2,5) el hombro quedaba como una repisa plana
      // con canto, y de costado se veía una franja de luz horizontal, como una hombrera. El tronco no llega a tapar el
      // hombro: el trapecio baja en rampa y la tapa del hombro la hace el deltoides (si no, la esquina del tronco quedaba
      // como un escalón encima del brazo).
      [L.armpit, 0.173, 0.114, -0.136, 2.35],
      [L.shoulder, 0.164, 0.097, -0.13, 2.25],
      [0.803, 0.145, 0.087, -0.122, 2.15],
      [0.813, 0.125, 0.076, -0.111, 2.1],
      [0.823, 0.097, 0.065, -0.099, 2.1],
      [0.833, 0.072, 0.053, -0.087, 2.2],
      [0.841, 0.054, 0.041, -0.077, 2.1],
      [0.849, 0.042, 0.03, -0.067, 2.1],
      [0.872, 0.028, 0.012, -0.044, 2.1], // termina bien adentro del cuello: la tapa no deja marca
    ],
    [
      [0.462, 0.026, 0.036, -0.02, 2.1],
      [0.47, 0.048, 0.06, -0.042, 2.1],
      [0.479, 0.078, 0.081, -0.062, 2.1],
      [0.488, 0.11, 0.09, -0.078, 2.15],
      [0.497, 0.138, 0.093, -0.09, 2.15],
      [0.506, 0.159, 0.095, -0.1, 2.2],
      [L.hip, 0.171, 0.096, -0.106, 2.25],
      [L.lowBelly, 0.162, 0.099, -0.092, 2.25],
      [L.waist, 0.134, 0.096, -0.079, 2.2],
      [0.635, 0.129, 0.094, -0.079, 2.2],
      [L.underbust, 0.132, 0.096, -0.086, 2.2],
      [L.chest, 0.14, 0.1, -0.106, 2.35],
      [L.armpit, 0.144, 0.096, -0.113, 2.3],
      [L.shoulder, 0.141, 0.082, -0.109, 2.25],
      [0.803, 0.125, 0.074, -0.102, 2.15],
      [0.813, 0.108, 0.065, -0.094, 2.1],
      [0.823, 0.084, 0.056, -0.085, 2.1],
      [0.833, 0.062, 0.046, -0.076, 2.2],
      [0.841, 0.046, 0.036, -0.068, 2.1],
      [0.849, 0.037, 0.027, -0.06, 2.1],
      [0.872, 0.024, 0.01, -0.038, 2.1],
    ],
  );

  // Pierna: [altura, centro x, centro z, medio ancho, fondo adelante, fondo atrás].
  const leg = p<LegRow[]>(
    [
      [0.575, 0.07, -0.006, 0.025, 0.03, 0.03],
      [L.hip, 0.084, -0.005, 0.08, 0.092, 0.062],
      [L.crotch, 0.082, -0.004, 0.085, 0.094, 0.094],
      [0.44, 0.085, 0, 0.079, 0.094, 0.088],
      [L.thigh, 0.084, 0.004, 0.074, 0.094, 0.08],
      [0.33, 0.079, 0.008, 0.063, 0.078, 0.064],
      [0.297, 0.0765, 0.009, 0.054, 0.062, 0.056],
      [L.knee, 0.076, 0.009, 0.052, 0.058, 0.054],
      [0.262, 0.0755, 0.004, 0.049, 0.048, 0.056],
      [0.235, 0.075, -0.002, 0.052, 0.043, 0.066],
      [L.calf, 0.074, -0.008, 0.054, 0.041, 0.072],
      [0.16, 0.073, -0.011, 0.045, 0.037, 0.058],
      [0.12, 0.072, -0.013, 0.035, 0.034, 0.042],
      [0.075, 0.072, -0.016, 0.026, 0.029, 0.032],
      [L.ankle, 0.072, -0.017, 0.0245, 0.028, 0.031],
      [0.01, 0.072, -0.017, 0.03, 0.034, 0.036],
    ],
    [
      [0.575, 0.072, -0.006, 0.025, 0.03, 0.03],
      [L.hip, 0.088, -0.005, 0.086, 0.09, 0.062],
      [L.crotch, 0.088, -0.004, 0.091, 0.092, 0.094],
      [0.44, 0.09, 0, 0.085, 0.09, 0.088],
      [L.thigh, 0.087, 0.004, 0.078, 0.088, 0.08],
      [0.33, 0.079, 0.008, 0.062, 0.072, 0.06],
      [0.297, 0.0755, 0.009, 0.052, 0.058, 0.053],
      [L.knee, 0.0745, 0.009, 0.05, 0.054, 0.051],
      [0.262, 0.074, 0.004, 0.0465, 0.045, 0.053],
      [0.235, 0.0735, -0.002, 0.048, 0.04, 0.061],
      [L.calf, 0.0725, -0.008, 0.05, 0.038, 0.066],
      [0.16, 0.0715, -0.011, 0.041, 0.034, 0.053],
      [0.12, 0.0705, -0.013, 0.032, 0.031, 0.039],
      [0.075, 0.07, -0.016, 0.024, 0.0275, 0.03],
      [L.ankle, 0.07, -0.017, 0.023, 0.0265, 0.03],
      [0.01, 0.07, -0.017, 0.028, 0.031, 0.034],
    ],
  );

  // Cuello y cabeza. La cabeza mide 23 cm (hombre) de la coronilla al mentón; los ojos quedan a mitad de altura.
  const hs = p(1, 0.94);
  const headY = H - 0.115 * hs;
  // Brazo: la plantilla lo tiene abierto (thetaT) para que el pecho se pueda medir sin brazos; al deformar se baja.
  const aL = p(1, 0.93);
  const aW = p(1, 0.84);
  const czRows = (
    [
      [0, 0],
      [0.26, 0],
      [0.33, 0.008],
      [0.565, 0.058],
      [0.76, 0.095],
    ] as const
  ).map(([t, v]) => [t * aL, v * aL] as const);
  const czTab = pchipTable(
    czRows.map((r) => r[0]),
    czRows.map((r) => r[1]),
    -0.15,
    0.9,
    1024,
  );
  const armCz = { s0: -0.15, s1: 0.9, inv: 1023 / (0.9 - -0.15), tab: czTab };

  // Brazo: [distancia al hombro, corrimiento hacia afuera, medio ancho (visto de frente), fondo adelante, fondo atrás].
  const armRows: (readonly [number, number, number, number, number])[] = [
    [0.02, 0, 0.03, 0.036, 0.036],
    [0.06, 0.002, 0.045, 0.052, 0.056],
    [0.1, 0.003, 0.048, 0.054, 0.06],
    [0.155, 0.002, 0.046, 0.058, 0.056],
    [0.23, 0, 0.041, 0.05, 0.047],
    [0.285, 0, 0.037, 0.04, 0.043],
    [0.31, 0.001, 0.039, 0.039, 0.044],
    [0.36, 0.004, 0.044, 0.044, 0.042],
    [0.43, 0.003, 0.037, 0.038, 0.036],
    [0.5, 0.001, 0.027, 0.031, 0.03],
    // Muñeca angosta: del ancho del antebrazo, mano y muñeca se leían como un solo bloque.
    [0.565, 0, 0.019, 0.025, 0.0245],
    [0.6, 0, 0.017, 0.0225, 0.0225],
    [0.64, 0, 0.011, 0.013, 0.013], // termina afinado dentro de la palma
  ];

  // Mano, en un marco centrado en el eje del brazo y girado: el dorso mira hacia afuera y adelante, como cuelga una
  // mano relajada. Coordenadas de mano: (espesor hacia el dorso, largo desde la muñeca, ancho hacia el pulgar),
  // en metros de una mano de hombre.
  const fingers: Cone[] = [];
  // Dedos largos (casi la mitad de la mano) y palma corta: con la palma pasando los nudillos, los dedos se leían
  // como muñones.
  const fing = [
    [0.0245, 0.078, 0.0085, 0.082],
    [0.0082, 0.087, 0.0087, 0.084],
    [-0.0082, 0.08, 0.0083, 0.081],
    [-0.023, 0.064, 0.0076, 0.075],
  ] as const; // [posición, largo, radio, nudillo]: índice a meñique
  // Mano relajada, como la de la referencia: los dedos juntos (abiertos en abanico se leían como un rastrillo) y
  // curvados hacia la palma en tres falanges, cada una más que la anterior y más del índice al meñique (derechos, con
  // el pulgar al lado, se leían como un mitón señalando). Se afinan hacia la punta y se juntan apenas hacia el medio.
  fing.forEach(([w, len, r, kn], i) => {
    let a = 0;
    let u: number = kn;
    let b: number = w;
    let ang = 0;
    [0.45, 0.3, 0.25].forEach((part, j) => {
      ang += ((j === 0 ? 10 + 4 * i : j === 1 ? 20 + 5 * i : 10) * Math.PI) / 180;
      const l = part * len - (j === 2 ? r * 0.75 : 0); // la punta en cúpula termina dentro del largo
      const a1 = a - l * Math.sin(ang);
      const u1 = u + l * Math.cos(ang);
      const b1 = b - 0.08 * l * Math.sign(w);
      // Punta apenas afinada: más fina que eso, en la malla de 4,2 mm salía grumosa.
      fingers.push(makeCone(a, u, b, a1, u1, b1, r * (1 - 0.08 * j), r * (0.92 - 0.08 * j)));
      a = a1;
      u = u1;
      b = b1;
    });
  });

  // Relieves suaves sobre la superficie.
  // tipo 1 = músculo o hueso que la grasa tapa (se atenúa o se marca según el cuerpo); 2 = igual, pero de meseta (placa); 0 = fijo.
  // La plantilla femenina marca menos el músculo. La masculina, algo más que un cuerpo promedio: es la figura neutra y,
  // como la de referencia, tiene que leerse entrenada (más blanda se veía insulsa).
  const m = F ? 0.5 : 1.15;
  const lx = p(0.076, 0.0745);
  const footX = p(0.072, 0.07);
  const bumps: Bump[] = [
    // Surcos del abdomen: anchos y bajos. Más finos que la malla (9 mm) se veían como cartón corrugado al acercar.
    [0, 0.64, p(0.112, 0.094), 0.024, 0.07, 0.04, -0.0032 * m, 0, 1], // línea alba
    [0.075, 0.63, 0.104, 0.027, 0.07, 0.04, -0.0028 * m, 0, 1], // borde del recto abdominal
    [0, L.waist, p(0.112, 0.096), 0.012, 0.012, 0.022, -0.004, 0, 0], // ombligo
    [p(0.09, 0.076), 0.809, p(0.082, 0.07), p(0.065, 0.054), 0.017, 0.03, 0.004, 8, 1], // clavícula: baja y ancha, sin borde duro
    [0, 0.817, p(0.072, 0.062), 0.02, 0.018, 0.03, -0.005, 0, 1], // hueco entre clavículas
    [0, 0.68, p(-0.112, -0.092), 0.02, 0.16, 0.05, -0.007, 0, 1], // columna
    [0, 0.585, p(-0.094, -0.078), 0.016, 0.06, 0.04, -0.004 * m, 0, 1], // surco lumbar, más hondo
    // Omóplato: placa con borde (el de abajo y el de adentro se leen); como un bulto redondo no se veía.
    [p(0.085, 0.072), 0.75, p(-0.132, -0.11), 0.05, 0.06, 0.04, 0.0075 * m, -14, 2],
    [p(0.05, 0.044), 0.615, p(-0.09, -0.078), 0.032, 0.1, 0.04, 0.0045 * m, 0, 1], // erectores: enmarcan el surco lumbar
    [lx, 0.287, 0.064, 0.026, 0.03, 0.03, 0.006, 0, 0], // rótula
    [lx, 0.262, -0.05, 0.03, 0.03, 0.03, -0.0045, 0, 0], // hueco poplíteo
    // Tendones de atrás de la rodilla, que enmarcan el hueco, y los dos bultos del gemelo (el de adentro más bajo).
    [lx - 0.03, 0.285, -0.044, 0.012, 0.045, 0.02, 0.0025, 0, 0],
    [lx + 0.03, 0.285, -0.044, 0.012, 0.045, 0.02, 0.0025, 0, 0],
    [lx - 0.02, 0.212, -0.07, 0.022, 0.04, 0.03, 0.0035 * m, 0, 1],
    [lx + 0.022, 0.232, -0.068, 0.02, 0.04, 0.03, 0.003 * m, 0, 1],
    [footX - 0.027, 0.043, -0.02, 0.012, 0.016, 0.014, 0.0045, 0, 0], // maléolo interno, más alto
    [footX + 0.027, 0.039, -0.027, 0.012, 0.016, 0.014, 0.0045, 0, 0], // maléolo externo
    // Rodilla: el vasto interno abulta arriba y adentro de la rótula; debajo, la tuberosidad de la tibia.
    [lx - 0.03, 0.315, 0.06, 0.022, 0.035, 0.035, 0.003 * m, 0, 1],
    [lx, 0.255, 0.051, 0.014, 0.02, 0.03, 0.003, 0, 0],
    // Línea de la cadera: el surco que baja en diagonal desde el hueso de la cadera hacia la ingle (reemplaza la raya
    // horizontal que dejaba la unión de tronco y pierna).
    [0.078, 0.502, p(0.095, 0.094), 0.07, 0.026, 0.04, p(-0.0042, -0.0026), 52, 1],
    // Pliegue del glúteo: un arco por lado, que sube apenas hacia afuera (con dos quedaban dobleces, como celulitis).
    [0.062, 0.437, p(-0.095, -0.1), 0.042, 0.016, 0.04, -0.0035, 8, 0],
  ];
  if (!F) {
    bumps.push(
      [0, 0.745, 0.12, 0.016, 0.06, 0.04, -0.0045, 0, 1], // esternón
      [0.08, 0.742, 0.108, 0.095, 0.075, 0.05, 0.012, 0, 2], // pectoral: placa ancha y baja, no un pico
      [0.085, 0.692, 0.112, 0.075, 0.022, 0.04, -0.005, 12, 1], // borde inferior del pectoral, que sube hacia la axila
      // Abdominales: dos líneas tendinosas cruzan el recto; con la línea alba y su borde forman los bloques.
      [0.033, 0.638, 0.111, 0.034, 0.015, 0.04, -0.0027, 0, 1],
      [0.033, 0.668, 0.113, 0.034, 0.015, 0.04, -0.0025, 0, 1],
      [0.135, 0.565, 0.045, 0.03, 0.05, 0.06, 0.0035, 0, 1], // oblicuo, sobre la cadera
      [0.11, 0.792, 0.084, 0.03, 0.013, 0.04, -0.002, 0, 1], // hueco bajo la clavícula
    );
  }
  const packed = new Float64Array(bumps.length * 10);
  bumps.forEach((b, i) => {
    const r = (b[7] * Math.PI) / 180;
    packed.set([b[0], b[1] * H, b[2], 1 / b[3], 1 / b[4], 1 / b[5], b[6], Math.cos(r), Math.sin(r), b[8]], i * 10);
  });

  return {
    sex,
    H,
    female: F,
    torso: makeColumn(
      torso.map(([y, a, zf, zb, n]): ColumnRow => {
        const cz = (zf + zb) / 2;
        return [y * H, 0, cz, a, zf - cz, cz - zb, n];
      }),
    ),
    leg: makeColumn(leg.map(([y, cx, cz, a, bf, bb]): ColumnRow => [y * H, cx, cz, a, bf, bb, 2])),
    arm: makeColumn(
      armRows.map(([t, cx, w, bf, bb]): ColumnRow => [
        t * aL,
        cx * aW,
        lut(armCz.tab, armCz.s0, armCz.inv, t * aL),
        w * aW,
        bf * aW,
        bb * aW,
        2,
      ]),
    ),
    footX,
    footS: p(1, 0.9),
    // Glúteo: más alto que ancho, para que no sea media esfera pegada, con el máximo alto y redondo de perfil (bajo y
    // ancho, en el hombre se leía cuadrado).
    glute: p<Egg>(
      [0.07, 0.492 * H, -0.05, 0.072, 0.092, 0.074, 0.16],
      [0.08, 0.49 * H, -0.05, 0.084, 0.094, 0.078, 0.16],
    ),
    // Entrepierna lisa y neutra, igual en los dos sexos: un volumen ancho y bajo rellena la V que queda entre los
    // muslos (sin él, la punta del tronco asomaba ahí como un bulto) y se funde hacia arriba con el bajo vientre.
    pubis: [0, 0.473 * H, 0.024, 0.108, 0.024 * H, 0.06, 0.05 * H],
    slitTop: 0.447 * H,
    // Busto: volumen real (no un relieve), con el centro bajo para que caiga en gota.
    bust: F ? [0.07, 0.715 * H, 0.062, 0.056, 0.06, 0.05] : null,
    // El cuello sube inclinado hacia adelante, como en la figura de referencia.
    neck: makeCone(0, 0.83 * H, -0.034, 0, 0.9 * H, -0.012, p(0.056, 0.048), p(0.05, 0.043)),
    scm: makeCone(
      p(0.047, 0.043),
      headY - 0.034 * hs,
      -0.045,
      p(0.016, 0.014),
      0.82 * H,
      p(0.052, 0.046),
      p(0.0105, 0.0085),
      p(0.0085, 0.007),
    ),
    headO: [0, headY, -0.016],
    hs,
    head: makeHead(F),
    cuts: { headLo: 0.834 * H, bodyHi: 0.844 * H, bodyLo: 0.07, footHi: 0.085 },
    thetaT: (27 * Math.PI) / 180,
    relax: (15 * Math.PI) / 180,
    J: [p(0.186, 0.157), 0.79 * H, -0.02],
    tBiceps: 0.155 * aL,
    tElbow: 0.3 * aL,
    tWrist: 0.565 * aL,
    tTip: 0.76 * aL,
    armCz,
    // El punto más alto queda por debajo de la línea del trapecio: sin hombrera. Grande hacia adelante y hacia atrás:
    // envuelve el hombro y tapa la unión del brazo con el tronco.
    deltoid: [0.009 * aW, 0.078 * aL, -0.003, 0.055 * aW, 0.078 * aL, 0.067 * aW],
    hd: p(1, 0.9),
    // La mano de la mujer, además, más angosta (con la misma forma que la del hombre se leía grande).
    handW: p(1, 0.92),
    handRot: (30 * Math.PI) / 180,
    fingers,
    // Pulgar al costado del índice y delante de él (del lado de la palma), con la punta apoyada contra la falange del
    // medio: largo y suelto, paralelo al índice, se leía como un mitón señalando.
    thumb: [
      makeCone(-0.007, 0.014, 0.022, -0.018, 0.058, 0.039, 0.0128, 0.0104),
      makeCone(-0.018, 0.058, 0.039, -0.021, 0.092, 0.041, 0.0104, 0.0092),
      makeCone(-0.021, 0.092, 0.041, -0.022, 0.112, 0.043, 0.0092, 0.008),
    ],
    bumps: packed,
  };
}

// ---------------------------------------------------------------------------------------------
// Campo de distancias del cuerpo. Se evalúa solo para x >= 0 (el cuerpo es simétrico).
// ---------------------------------------------------------------------------------------------

/**
 * 0 completo · 1 cuerpo sin manos, cabeza ni pies (cortado en muñecas, cuello y tobillos) · 2 solo mano y muñón ·
 * 3 completo sin relieve muscular · 4 solo cabeza y cuello · 5 solo pie y tobillo.
 */
export type SdfMode = 0 | 1 | 2 | 3 | 4 | 5;

export type BodySdf = {
  sdf: (x: number, y: number, z: number, mode: SdfMode) => number;
  /** Distancias parciales de la última evaluación: con eso se pinta el peso "brazo" de cada vértice. */
  out: { rest: number; arm: number };
  czAt: (t: number) => number;
};

export function makeSdf(sp: Spec): BodySdf {
  const out = { rest: 1, arm: 1 };
  const { torso, leg, arm, neck, scm, head, glute, pubis, bust, fingers, thumb, bumps, footX, hd, cuts } = sp;
  const [, hoy, hoz] = sp.headO;
  const hs = sp.hs;
  const ihs = 1 / hs;
  const [dex, dey, dez, derx, dery, derz] = sp.deltoid;
  const fs = sp.footS;
  const [Jx, Jy, Jz] = sp.J;
  const sT = Math.sin(sp.thetaT);
  const cT = Math.cos(sp.thetaT);
  const footCone = makeCone(0, 0.05, -0.004, 0.006, 0.023, 0.118, 0.031, 0.019);
  // Dedos del pie, en el marco del pie (hacia afuera, arriba, adelante): gordo, segundo... meñique. Cortos, juntos y
  // saliendo de una base continua, el gordo chato: sueltos y largos se leían como cuentas.
  const toes = [
    makeCone(-0.021, 0.018, 0.136, -0.024, 0.014, 0.18, 0.0118, 0.0098),
    makeCone(-0.0035, 0.0165, 0.141, -0.0025, 0.0115, 0.176, 0.0084, 0.0072),
    makeCone(0.0098, 0.0158, 0.139, 0.0112, 0.0108, 0.169, 0.0079, 0.0068),
    makeCone(0.021, 0.015, 0.134, 0.0235, 0.0103, 0.16, 0.0074, 0.0064),
    makeCone(0.0315, 0.014, 0.127, 0.035, 0.0097, 0.148, 0.0069, 0.0058),
  ];
  // Relieves repartidos por franjas de altura: cada evaluación recorre solo los que llegan a su altura (recorrerlos todos
  // era casi una quinta parte del armado). El alcance en altura de un relieve girado depende de sus dos radios: con solo
  // el vertical, los girados quedaban cortados en seco y dejaban marquitas.
  const nb = bumps.length / 10;
  const BAND_N = 96;
  const bandY0 = -0.05;
  const bandInv = BAND_N / (sp.H + 0.1);
  const bandStart = new Int32Array(BAND_N + 1);
  const bandList: number[] = [];
  {
    const lists: number[][] = Array.from({ length: BAND_N }, () => []);
    for (let i = 0; i < nb; i++) {
      const o = 10 * i;
      const rx = 1 / bumps[o + 3]!;
      const ry = 1 / bumps[o + 4]!;
      const ey = 3 * Math.sqrt((rx * bumps[o + 8]!) ** 2 + (ry * bumps[o + 7]!) ** 2);
      const b0 = Math.max(0, Math.floor((bumps[o + 1]! - ey - bandY0) * bandInv));
      const b1 = Math.min(BAND_N - 1, Math.floor((bumps[o + 1]! + ey - bandY0) * bandInv));
      for (let b = b0; b <= b1; b++) lists[b]!.push(o);
    }
    lists.forEach((l, b) => {
      bandStart[b] = bandList.length;
      bandList.push(...l);
    });
    bandStart[BAND_N] = bandList.length;
  }
  const band = Int32Array.from(bandList);
  const toeC = Math.cos(0.09);
  const toeS = Math.sin(0.09);
  const tArmMax = sp.tTip + 0.03;
  const hCos = Math.cos(sp.handRot);
  const hSin = Math.sin(sp.handRot);
  const tw = sp.tWrist;
  const czAt = (t: number) => lut(sp.armCz.tab, sp.armCz.s0, sp.armCz.inv, t);
  // Separación entre los muslos: un arco de 12 mm de radio. Más fino que la celda de la malla salía serruchado
  // y dejaba una muesca arriba; así el techo queda redondo y liso.
  const slitR = 0.012;
  const slitY = sp.slitTop - slitR;

  // Mano: palma + cuatro dedos juntos y curvados hacia la palma + nudillos + pulgar con su eminencia en la base.
  function hand(h1: number, t: number, h2: number): number {
    const a = h1 / hd;
    const u = (t - tw) / hd;
    const b = h2 / (hd * sp.handW);
    // Cada dedo (sus tres falanges) se une suave consigo mismo y apenas con los vecinos: quedan juntos, con surcos.
    let fg = 1;
    for (let i = 0; i < 12; i += 3) {
      const f = Math.min(
        coneDist(fingers[i]!, a, u, b),
        coneDist(fingers[i + 1]!, a, u, b),
        coneDist(fingers[i + 2]!, a, u, b),
      );
      fg = smin(fg, f, 0.0075);
    }
    const pw = 0.68 + 0.32 * smoothstep(0, 0.075, u); // la palma se afina hacia la muñeca
    let h = smin(rbox(a, u - 0.046, (b - 0.002) / pw, 0.002, 0.033, 0.029) * pw - 0.011, fg, 0.008);
    h = smin(h, ell(a, u, b, 0.004, 0.051, 0.0, 0.009, 0.032, 0.03), 0.01); // dorso arqueado, no una tabla
    // Nudillos: cuatro lomitos en el dorso, sobre el arranque de cada dedo.
    if (u > 0.06 && u < 0.12 && a > -0.01) {
      for (let i = 0; i < 12; i += 3) {
        const f = fingers[i]!;
        h = smin(h, ell(a, u, b, 0.0055, f.ay - 0.001, f.az, 0.0068, 0.0075, 0.0072), 0.004);
      }
    }
    h = smin(h, ell(a, u, b, -0.011, 0.036, 0.021, 0.012, 0.026, 0.014), 0.01);
    // Filete ancho: la punta del pulgar queda fundida con el índice, sin una ranura más fina que la malla.
    h = smin(h, Math.min(coneDist(thumb[0], a, u, b), coneDist(thumb[1], a, u, b), coneDist(thumb[2], a, u, b)), 0.013);
    return h * hd;
  }

  // Pie, en su propio marco (apenas abierto hacia afuera): talón detrás del tobillo, empeine en rampa, eminencia de
  // los dedos, cinco dedos (el gordo separado) y arco interno.
  function foot(x: number, y: number, z: number): number {
    const ax = x - footX;
    const az = z + 0.017;
    const u = (ax * toeC - az * toeS) / fs;
    const v = y / fs;
    const w = (ax * toeS + az * toeC) / fs;
    // Talón chico y de base chata: como una bola grande sobresalía hacia atrás y abajo, como un globo.
    let f = ell(u, v, w, 0.002, 0.029, -0.027, 0.024, 0.029, 0.026);
    f = smin(f, coneDist(footCone, u / 1.3, v, w), 0.018);
    f = smin(f, ell(u, v, w, 0.003, 0.019, 0.13, 0.043, 0.018, 0.034), 0.016);
    // Los dedos arrancan en w = 0,12: más atrás no llegan (ver reaches en la cabeza: el corte no deja saltos).
    if (w > 0.11 - Math.abs(f)) {
      let t = coneDist(toes[0]!, u, v, w);
      for (let i = 1; i < 5; i++) t = Math.min(t, coneDist(toes[i]!, u, v, w));
      f = smin(f, t, 0.01);
    }
    f = smax(f, -ell(u, v, w, -0.04, -0.004, 0.04, 0.028, 0.02, 0.05), 0.012);
    return f * fs;
  }

  // Cuello (cono inclinado, tendones y nuez) y cabeza, que se esculpe en su propio marco (ver headDist).
  function neckHead(x: number, y: number, z: number): number {
    // El cuello es algo más angosto de adelante hacia atrás que de costado: una columna redonda era casi tan honda
    // como la cabeza y no dejaba ángulo entre el mentón y el cuello.
    const za = neck.az + ((y - neck.ay) * neck.dz) / neck.dy;
    let h = coneDist(neck, x, y, za + (z - za) / NECK_Z) * NECK_Z;
    // Los dos tendones se unen entre sí antes que con el cuello: con solo el de este lado, el campo quebraba en x = 0 y
    // dejaba una raya vertical en el medio del cuello. Sin nuez: no le suma nada a la figura y bajo el mentón se leía
    // como un bulto.
    h = smin(h, smin(coneDist(scm, x, y, z), coneDist(scm, -x, y, z), 0.02), 0.016);
    const hx = x * ihs;
    const hy = (y - hoy) * ihs;
    const hz = (z - hoz) * ihs;
    // Lejos de la cabeza alcanza con el elipsoide que la envuelve (los rasgos son lo más caro del campo): si queda más
    // lejos que el filete con el cuello, la cabeza no cambia nada y se saltea sin dejar saltos (ver reaches).
    if (ell(hx, hy, hz, 0, -0.01, 0.007, 0.105, 0.14, 0.122) * hs > Math.abs(h) + 0.02) return h;
    // Filete más corto adelante: el mentón forma ángulo con el cuello en vez de bajar en rampa.
    return smin(h, headDist(head, hx, hy, hz) * hs, 0.02 - 0.008 * smoothstep(-0.01, 0.03, z));
  }

  // Cada pieza se evalúa solo donde puede cambiar el resultado. Los cortes dejan margen de sobra: la oclusión mira hasta
  // 9 cm afuera de la superficie, y un corte más cerca dejaba rayas (una cruzaba la espalda a la altura de los hombros,
  // donde se cortaba el cuello, y otra el bajo vientre, donde se cortaba el pubis).
  function sdf(x: number, y: number, z: number, mode: SdfMode): number {
    let d = 1;
    if (mode !== 2) {
      if (y > torso.s0 - 0.25 && y < torso.s1 + 0.15) {
        d = colDist(torso, x, y, z);
        // Los dos glúteos se unen entre sí antes que con el tronco: así la raja es un surco liso de unos 2 cm (con solo
        // el de este lado, el campo quebraba en x = 0 y la raja, más angosta que la malla, salía en zigzag).
        const g = x < 0.06 ? smin(eggDist(glute, x, y, z), eggDist(glute, -x, y, z), 0.02) : eggDist(glute, x, y, z);
        d = smin(d, g, 0.075);
        if (bust) d = smin(d, ell(x, y, z, bust[0], bust[1], bust[2], bust[3], bust[4], bust[5]), 0.03);
      }
      // La pierna se evalúa mientras su tapa de arriba pueda llegar a cambiar d (ver reaches en la cabeza): con un corte
      // fijo, las muestras de oclusión lo cruzaban y en la espalda baja quedaba una franja de otro tono.
      if (y < leg.s1 + 0.08 + Math.abs(d)) {
        let l = colDist(leg, x, y, z);
        if (y < 0.2) l = smax(smin(l, foot(x, y, z), 0.022), -y, 0.006); // planta apoyada en el piso
        // Unión larga con el tronco (más atrás: el glúteo sigue hacia el muslo); así no queda una franja en la cadera.
        // En el costado es corta: ahí tronco y pierna casi coinciden, y una unión suave larga infla la superficie
        // (hasta un cuarto de su ancho) justo en la cadera: quedaba un bulto con un escalón debajo.
        // Adelante, una unión más larga borra la raya horizontal de la ingle (se leía como el borde de un calzoncillo).
        // En el centro no: ahí se juntan tronco, piernas y pubis, y una unión larga levantaba dos lomitos.
        const kf =
          0.03 + 0.016 * smoothstep(0.03, 0.08, z) * smoothstep(0.035, 0.07, x) + 0.024 * smoothstep(0.01, -0.05, z);
        d = smin(d, l, kf * (1 - 0.6 * smoothstep(0.08, 0.14, x)));
        if (x < pubis[3] + 0.1 && y > pubis[1] - pubis[4] - 0.1 && y < pubis[1] + pubis[6] + 0.1) {
          d = smin(
            d,
            ell(
              x,
              y,
              z,
              0,
              pubis[1],
              pubis[2],
              pubis[3],
              mix(pubis[4], pubis[6], smoothstep(-0.03, 0.03, y - pubis[1])),
              pubis[5],
            ),
            0.035,
          );
        }
        d = smax(d, -(y < slitY ? x - slitR : Math.sqrt(x * x + (y - slitY) ** 2) - slitR), 0.012);
      }
      if (y > neck.ay - neck.r1 - (d > 0 ? d : 0) - 0.03) d = smin(d, neckHead(x, y, z), 0.024);
      const bi = Math.floor((y - bandY0) * bandInv);
      const b = bi < 0 ? 0 : bi >= BAND_N ? BAND_N - 1 : bi;
      for (let j = bandStart[b]!, je = bandStart[b + 1]!; j < je; j++) {
        const o = band[j]!;
        const kind = bumps[o + 9]!;
        if (mode === 3 && kind) continue;
        const dy = y - bumps[o + 1]!;
        const iry = bumps[o + 4]!;
        const dx = x - bumps[o]!;
        const c = bumps[o + 7]!;
        const s = bumps[o + 8]!;
        const u = (dx * c + dy * s) * bumps[o + 3]!;
        const v = (dy * c - dx * s) * iry;
        const w = (z - bumps[o + 2]!) * bumps[o + 5]!;
        const q = u * u + v * v + w * w;
        if (q < 9) d -= bumps[o + 6]! * Math.exp(kind === 2 ? -q * q : -q);
      }
      // Cabeza y pies se mallan aparte, más fino: cada pieza termina en una tapa redondeada escondida dentro de la otra.
      if (mode === 1) d = smax(smax(d, y - cuts.bodyHi, 0.006), cuts.bodyLo - y, 0.006);
      else if (mode === 4) return smax(d, cuts.headLo - y, 0.006);
      else if (mode === 5) return smax(d, y - cuts.footHi, 0.006);
    }
    out.rest = d;

    // Brazo, en su propio marco: t a lo largo, l1 hacia afuera, l2 hacia adelante.
    const qx = x - Jx;
    const qy = y - Jy;
    const l2 = z - Jz;
    const t = qx * sT - qy * cT;
    const l1 = qx * cT + qy * sT;
    let a = 0.25;
    // Todo el brazo (deltoides y mano incluidos) cabe en un cilindro de 12,5 cm alrededor de su eje, entre t = -1,5 cm
    // y la punta de los dedos; el filete con el tronco llega a 9 cm. Más lejos que eso la unión no cambia nada.
    const reach = (d > 0 ? d : 0) + 0.09;
    const rr = 0.125 + reach;
    if (t > -0.015 - reach && t < tArmMax + reach && l1 * l1 + (l2 - 0.04) ** 2 < rr * rr) {
      a = colDist(arm, l1, t, l2);
      a = smin(a, ell(l1, t, l2, dex, dey, dez, derx, dery, derz), 0.025);
      if (mode !== 1 && t > tw - Math.abs(a) - 0.015) {
        const hc = l2 - czAt(t);
        a = smin(a, hand(l1 * hCos + hc * hSin, t, hc * hCos - l1 * hSin), 0.012);
      }
      // La mano se malla aparte, más fina: cada pieza termina con una tapa redondeada escondida dentro de la otra.
      if (mode === 1) a = smax(a, t - (tw - 0.008), 0.006);
      else if (mode === 2) a = smax(a, tw - 0.03 - t, 0.006);
    }
    out.arm = a;
    if (mode === 2) return a;
    // Filete ancho arriba del hombro (deltoides, trapecio y pectoral se funden) y corto en la axila. Adelante y atrás
    // del brazo (donde se juntan pectoral y deltoides, y el dorsal) también es ancho: con el mismo filete alrededor, el
    // brazo se leía como un tubo enchufado al tronco, con una raya vertical de la axila al hombro.
    const around = smoothstep(0.012, 0.05, Math.abs(l2)) * (1 - smoothstep(0.06, 0.17, t));
    return smin(d, a, 0.006 + 0.034 * (1 - smoothstep(0, 0.11, t)) + 0.035 * around);
  }
  return { sdf, out, czAt };
}
