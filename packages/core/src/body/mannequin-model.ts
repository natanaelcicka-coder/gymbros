// Los dos cuerpos del maniquí, exportados con Blender por tools/body-model/build_model.py (formato en su README).
// Sin DOM y sin three: el lector del .bin y la dirección de cada recurso.
import type { BodySex } from '../schemas/body';

/** Malla de un sexo tal como viene en el .bin. Ejes: metros, Y hacia arriba, el cuerpo mira a +Z, pies en y = 0. */
export type BodyModel = {
  /** Vértices con los duplicados de las costuras de UV (`nv`) y únicos (`nu`): el vértice nu + k copia a dup[k]. */
  nv: number;
  nu: number;
  height: number;
  /** Posiciones de los `nu` únicos (xyz). */
  pos: Float32Array;
  /** UV de los `nv` vértices (v hacia arriba). */
  uv: Float32Array;
  /** Tangente MikkTSpace de los `nv` vértices (xyz, y el signo de la bitangente en w): la del horneado del mapa. */
  tangent: Float32Array;
  dup: Uint32Array;
  /** Triángulos sobre los `nv` vértices, antihorario visto de afuera. */
  index: Uint16Array | Uint32Array;
  /** Por vértice único: región (número de `regions`) y oclusión ambiental (0-255, 255 = sin oclusión). */
  region: Uint8Array;
  ao: Uint8Array;
  regions: readonly string[];
  /** Cabeza y cola de cada hueso (xyz, xyz) en la pose final. */
  bones: Readonly<Record<string, readonly number[]>>;
};

const MAGIC = 0x424d4247; // "GBMB" leído como u32 little-endian
const VERSION = 2;
// Ningún punto del cuerpo (huesos, caja) está a más de esto del origen: un número finito pero absurdo (un archivo
// dañado) dejaba bucles del armado recorriendo kilómetros a pasos de 4 mm, hasta agotar la memoria.
const MAX_M = 3;

/** Lee el .bin y valida que todo lo que apunta a otra cosa (índices, duplicados, regiones) esté dentro de rango. */
export function parseBodyModel(buffer: ArrayBuffer): BodyModel {
  const fail = (what: string): never => {
    throw new Error(`maniquí: archivo del modelo inválido (${what})`);
  };
  if (buffer.byteLength < 64) fail('corto');
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== MAGIC || dv.getUint16(4, true) !== VERSION) fail('versión');
  const wide = (dv.getUint16(6, true) & 1) === 1;
  const nv = dv.getUint32(8, true);
  const nu = dv.getUint32(12, true);
  const nt = dv.getUint32(16, true);
  const nr = dv.getUint16(20, true);
  const nb = dv.getUint16(22, true);
  const nameBytes = dv.getUint32(24, true);
  const height = dv.getFloat32(28, true);
  const lo = [dv.getFloat32(32, true), dv.getFloat32(36, true), dv.getFloat32(40, true)] as const;
  const size = [dv.getFloat32(44, true), dv.getFloat32(48, true), dv.getFloat32(52, true)] as const;
  if (!(nu > 0 && nu <= nv && nt > 0 && nr > 0) || !(height > 0.5 && height < MAX_M)) fail('cabecera');
  // La caja: tamaño positivo y razonable, y el alto de la caja es la altura (los pies en y = 0).
  if (!lo.every((v) => Math.abs(v) < MAX_M) || !size.every((v) => v > 0 && v <= MAX_M)) fail('caja');
  if (Math.abs(lo[1]) > 0.01 || Math.abs(size[1] - height) > 0.01) fail('caja');
  let o = 64;
  const take = <T extends Int8Array | Uint8Array | Uint16Array | Uint32Array | Float32Array>(
    C: { new (b: ArrayBuffer, offset: number, length: number): T; BYTES_PER_ELEMENT: number },
    n: number,
  ): T => {
    if (o + n * C.BYTES_PER_ELEMENT > buffer.byteLength) fail('trunco');
    const a = new C(buffer, o, n);
    o += a.byteLength + (-a.byteLength & 3);
    return a;
  };
  const takeIndex = (n: number) => (wide ? take(Uint32Array, n) : take(Uint16Array, n));
  const q = take(Uint16Array, nu * 3);
  const uvq = take(Uint16Array, nv * 2);
  const tq = take(Int8Array, nv * 4);
  const dupRaw = takeIndex(nv - nu);
  const index = takeIndex(nt * 3);
  const region = take(Uint8Array, nu);
  take(Uint8Array, nu); // peso del brazo de Blender: el maniquí arma el suyo (ver el peso "brazo" en mannequin.ts)
  const ao = take(Uint8Array, nu);
  const boneData = take(Float32Array, nb * 6);
  if (o + nameBytes > buffer.byteLength || o + nameBytes + (-nameBytes & 3) !== buffer.byteLength) fail('largo');
  const names = new TextDecoder().decode(new Uint8Array(buffer, o, nameBytes)).split('\n');
  if (names.length !== nr + nb) fail('nombres');
  for (const v of index) if (v >= nv) fail('triángulo');
  for (const v of dupRaw) if (v >= nu) fail('duplicado');
  for (const r of region) if (r >= nr) fail('región');
  if (!boneData.every((v) => Math.abs(v) < MAX_M)) fail('huesos'); // NaN también falla

  const tangent = new Float32Array(nv * 4);
  for (let v = 0; v < nv; v++) {
    const o = 4 * v;
    const x = tq[o]!;
    const y = tq[o + 1]!;
    const z = tq[o + 2]!;
    const l = Math.sqrt(x * x + y * y + z * z) || 1;
    tangent[o] = x / l;
    tangent[o + 1] = y / l;
    tangent[o + 2] = z / l;
    tangent[o + 3] = tq[o + 3]! < 0 ? -1 : 1;
  }

  const pos = new Float32Array(nu * 3);
  for (let i = 0; i < pos.length; i++) pos[i] = lo[i % 3]! + (q[i]! / 65535) * size[i % 3]!;
  const bones: Record<string, number[]> = {};
  for (let b = 0; b < nb; b++) bones[names[nr + b]!] = Array.from(boneData.subarray(6 * b, 6 * b + 6));
  return {
    nv,
    nu,
    height,
    pos,
    uv: Float32Array.from(uvq, (v) => v / 65535),
    tangent,
    dup: Uint32Array.from(dupRaw),
    index,
    region,
    ao,
    regions: names.slice(0, nr),
    bones,
  };
}

// Recursos por sexo. El bundler (Next, Vite) copia cada archivo a la salida con un hash en el nombre y deja acá su
// dirección: se sirven del mismo origen, con caché larga, y solo se bajan cuando alguien llama a fetch con ellas.
const ASSETS: Record<BodySex, { model: URL; normalMap: URL }> = {
  male: {
    model: new URL('./assets/body-male.bin', import.meta.url),
    normalMap: new URL('./assets/body-male-normal.webp', import.meta.url),
  },
  female: {
    model: new URL('./assets/body-female.bin', import.meta.url),
    normalMap: new URL('./assets/body-female-normal.webp', import.meta.url),
  },
};

/** Dirección del modelo (.bin) o del mapa de normales (.webp) de ese sexo. Cualquier otro valor cuenta como 'male'. */
export const mannequinAsset = (sex: BodySex, kind: 'model' | 'normalMap'): URL =>
  ASSETS[sex === 'female' ? 'female' : 'male'][kind];

/** No se pudo bajar o leer el modelo: es la red (o la sesión), no el navegador. Vale la pena reintentar. */
export class MannequinLoadError extends Error {
  override name = 'MannequinLoadError';
}

const downloads: Partial<Record<BodySex, Promise<BodyModel>>> = {};
const listeners: Partial<Record<BodySex, Set<(fraction: number) => void>>> = {};

/**
 * Baja y lee el modelo de ese sexo, una sola vez (los pedidos siguientes reciben la misma promesa). Las pantallas lo
 * piden apenas se abren, a la par del bloque de three, y el visor después lo encuentra ya bajado o bajando.
 * `onProgress` recibe la fracción bajada (0 a 1) mientras dura la descarga. Si falla, rechaza con MannequinLoadError y
 * el próximo pedido vuelve a intentar.
 */
export function fetchMannequinModel(sex: BodySex, onProgress?: (fraction: number) => void): Promise<BodyModel> {
  const key: BodySex = sex === 'female' ? 'female' : 'male';
  let pending = downloads[key];
  if (!pending) {
    listeners[key] = new Set(); // mientras exista, la descarga está en curso
    pending = downloads[key] = download(key).then(
      (model) => {
        delete listeners[key];
        return model;
      },
      (error: unknown) => {
        delete listeners[key];
        delete downloads[key];
        throw error;
      },
    );
  }
  if (onProgress) listeners[key]?.add(onProgress);
  return pending;
}

async function download(key: BodySex): Promise<BodyModel> {
  const report = (fraction: number) => listeners[key]?.forEach((fn) => fn(fraction));
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(mannequinAsset(key, 'model'));
      if (!response.ok) throw new MannequinLoadError(`maniquí: no se pudo bajar el modelo (${response.status})`);
      const data = await readAll(response, report);
      // Una sesión de Access vencida contesta 200 con una página HTML: tampoco es culpa del navegador.
      try {
        return parseBodyModel(data);
      } catch (error) {
        throw new MannequinLoadError('maniquí: el modelo llegó dañado', { cause: error });
      }
    } catch (error) {
      // Un corte pasajero (la red del gimnasio, el celular que cambia de antena): un reintento antes de rendirse.
      if (attempt >= 1) {
        throw error instanceof MannequinLoadError
          ? error
          : new MannequinLoadError('maniquí: no se pudo bajar el modelo', { cause: error });
      }
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
  }
}

/** El cuerpo de la respuesta entero, avisando cuánto llegó (si el servidor dice el largo). */
async function readAll(response: Response, report: (fraction: number) => void): Promise<ArrayBuffer> {
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body || !total) return response.arrayBuffer();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.byteLength;
    // Un proxy que comprime manda el largo comprimido: no se pasa de 99 % hasta terminar.
    report(Math.min(0.99, got / total));
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const chunk of chunks) {
    out.set(chunk, o);
    o += chunk.byteLength;
  }
  report(1);
  return out.buffer;
}
