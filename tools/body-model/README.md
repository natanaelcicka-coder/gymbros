# tools/body-model: el maniquí de "Mi progreso" desde Blender

`build_model.py` arma los dos cuerpos del maniquí (hombre y mujer) a partir de un paquete de modelos humanos de
dominio público y los deja en `packages/core/src/body/assets/`, listos para que el visor los cargue y los deforme con
las medidas del socio.

## El paquete de origen

- **Human Base Meshes: Asset Bundle, versión 1.4.1**, de Blender Studio y la comunidad de Blender.
- **Licencia: CC0 (dominio público).** El README del propio `.blend` dice: "All provided assets are public domain
  under the CC0 license". No hace falta atribuir, igual damos crédito abajo.
- Se baja gratis desde la página de archivos de demostración de Blender (<https://www.blender.org/download/demo-files/>,
  sección _Asset Bundles_). Pesa 49 MB: **no se sube al repo**; se usa desde la carpeta donde lo bajaste.
- SHA-256 del `human_base_meshes_bundle.blend` 1.4.1 con el que se generaron los recursos de hoy:
  `3c121505651140ceb4d69fd1d8923f7788ffadd81672f5be14845a5f2c75c137`. Otra copia con otro hash puede dar otros bytes.
- Se usan `GEO-body_male_realistic` y `GEO-body_female_realistic` (colecciones "Body Male/Female - Realistic",
  autor Dan Ulrich, "Realistic scan data model with multiresolution details") y sus ojos (`.eye.L` / `.eye.R`).

## Cómo correrlo

Necesita Blender 5.3 (probado con 5.3.0). El `.blend` solo se lee: el script nunca lo guarda.

```sh
"C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b "<ruta>/human_base_meshes_bundle.blend" \
  --python tools/body-model/build_model.py -- packages/core/src/body/assets [<carpeta de renders>] [male|female]
```

- Tarda alrededor de 1,5 min sin renders y 2,5 min con renders (los dos sexos, CPU). Es determinista: dos corridas
  dan archivos idénticos byte a byte.
- Siempre vuelve a leer cada `.bin` que escribió y lo compara con la malla de origen (cuantización < 0,05 mm, mismos
  triángulos, mismas regiones, mismas tangentes) y comprueba que el cuerpo exportado sea simétrico (< 0,5 mm); si algo
  no coincide, corta con error.
- Con una carpeta de renders, arma la malla **leída del archivo** con su mapa de normales y la renderiza con Cycles:
  frente, perfil, espalda y 3/4 (`<sexo>-vistas.png`), cara y manos (`<sexo>-detalle.png`), torso, pecho y el pliegue
  debajo del glúteo (`<sexo>-torso.png`) y las regiones pintadas (`<sexo>-regiones.png`).
- `male` o `female` arma uno solo (para probar cambios rápido).

## Qué hace, paso a paso

1. **Malla baja**: aplica el multires en el nivel 1 (de 3): 42.342 vértices. El nivel 2 serían 338.000 triángulos,
   demasiado para deformar en vivo en un celular; el nivel 0 (21.000) deja los dedos facetados. El detalle de los
   niveles 2 y 3 va al mapa de normales.
2. **Simetría**: el escaneo es asimétrico (en la mujer, un pecho más grande y más bajo que el otro; hasta 7,6 mm). Cada
   vértice se promedia con su espejo, en la malla baja y en la fina por igual (si no, el mapa devolvería la
   asimetría). El espejo sale de las UV, no de la posición: la mitad derecha usa las mismas UV que la izquierda dos
   baldosas UDIM más abajo, en todos los niveles del multires.
3. **Cara, manos y pies más livianos**: son dos tercios de la malla y no se deforman. Se diezman al 30 % (simétrico en
   x, _Decimate_ en modo edición sobre esas caras), sin tocar el cuello (tiene la cinta del cuello), los párpados
   alrededor de los ojos ni una franja de dos anillos contra el resto del cuerpo. Quedan unos 26.800 vértices por
   cuerpo (antes 43.400): el `.bin` baja de 1,1 MB a 0,8 MB, y armar y deformar cuesta menos.
4. **Regiones**: salen de los grupos de caras (`.sculpt_face_set`, 102 grupos: cabeza, cara, orejas, cada falange,
   cada uña...). Donde el paquete no separa lo que hace falta, se corta por geometría (ver la tabla de regiones).
5. **Sin pezones**: el maniquí es un maniquí, no una lámina de anatomía. En cada lado del pecho se busca el relieve
   más puntiagudo (sobre la malla fina) y se lo lleva a una superficie cuadrática ajustada a la piel de alrededor, en
   la malla baja y en la fina por igual. La forma del busto y del pectoral no cambia. La entrepierna del paquete ya es
   un volumen liso, sin detalle.
6. **UV en un solo mapa**: el paquete trae UDIM (24 baldosas). Se sueldan las UV que el multires deja con ruido por
   esquina y se empaquetan en [0; 0,985] (usa el 55 % del mapa). La esquina libre de arriba a la derecha lleva una
   normal plana para los ojos.
7. **Mapa de normales**: Cycles, "seleccionado a activo" del nivel 3 (677.442 vértices) a la malla baja, espacio
   tangente (MikkTSpace), 2048 px, margen EXTEND. **Con jaula por vértice**: la malla baja corrida hacia afuera apenas
   más que lo que la fina sobresale ahí (de 1,5 a 6 mm). Con una extrusión pareja de 6 mm, en los pliegues (debajo de
   los glúteos, la axila, la ingle) el rayo arrancaba adentro de la otra cara del pliegue y el mapa salía en dientes
   de sierra. Se guarda en WebP calidad 90.
8. **Brazos abajo**: en la pose A del paquete el brazo está a 31° (hombre) y 24° (mujer) de la vertical. Una armadura
   simple (columna, cuello, cabeza; por lado clavícula, brazo, antebrazo, mano, muslo, pierna, pie) con articulaciones
   sacadas de los bordes entre grupos de caras, pesos automáticos y giro hasta 16°: la clavícula hace un cuarto del
   giro y el hombro el resto. Después se aplica y se borra la armadura. **Los pesos automáticos se calculan con todo
   10 veces más grande**: a escala real fallan en el cuerpo de mujer y dejan todo sin peso. Si alguna vez vuelve a
   fallar, el script corta con error.
9. **Dedos un poco cerrados**: en la pose del paquete quedan abiertos en abanico y de perfil asomaban delante del muslo
   como garras. Cada punto de los dedos gira hacia la palma alrededor de la línea de los nudillos, un ángulo que crece
   hacia la punta (hasta 26°).
10. **Ojos**: se suman como globos lisos (mismo material; región cabeza; UV fija en la esquina plana).
11. **Oclusión**: Cycles hornea la oclusión ambiental por vértice sobre la pose final (alcance 12 cm).
12. **Tangentes**: MikkTSpace de la malla final (las mismas con las que se horneó el mapa), por vértice exportado. Sin
    ellas three arma el marco con derivadas de pantalla, y en las islas espejadas de la línea media (columna, esternón,
    ombligo) quedaba una raya dura de luz y sombra.
13. **Normalización y exportación** (ver formato).

## Archivos que genera

| Archivo                             |   Bytes |        Con gzip |
| ----------------------------------- | ------: | --------------: |
| `body-male.bin`                     | 798.024 |         656.929 |
| `body-male-normal.webp` (2048 px)   |  89.962 | (ya comprimido) |
| `body-female.bin`                   | 797.836 |         655.138 |
| `body-female-normal.webp` (2048 px) | 110.918 | (ya comprimido) |

Hombre: 26.771 vértices (28.868 con los duplicados de las costuras de UV), 53.530 triángulos, altura 1,690 m. Mujer:
26.759 vértices (28.872), 53.506 triángulos, altura 1,639 m. gzip ahorra poco (18 %) porque los datos cuantizados ya
son densos: el ahorro grande salió de diezmar la cara, las manos y los pies. Medido para el mapa: a 1024 px en WebP
pesaría unos 30 KB; se eligió 2048 porque la cara y las manos pierden detalle a 1024 y el peso es chico.

## Convenciones

- **Ejes de salida** (los de `packages/core/src/body/mannequin.ts`): metros, **Y hacia arriba, el cuerpo mira a +Z**,
  pies en Y = 0, centrado en X = 0 y en el medio (en Z) de la caja del tronco. El lado izquierdo del cuerpo es +X
  (sufijo `_l`). Desde Blender (Z arriba, frente hacia -Y): `(x, y, z) -> (x, z, -y)`, una rotación (no espeja: el
  sentido de las caras se conserva, antihorario visto de afuera).
- **Escala**: la original del paquete, sin reescalar. La altura queda anotada en la cabecera.
- **UV**: v hacia arriba (convención de Blender y de OpenGL). En three.js, la textura con `flipY = true` (lo que hace
  `TextureLoader` por defecto).
- **Mapa de normales**: espacio tangente, verde = +Y (OpenGL, el que espera three.js con `normalScale = (1, 1)`),
  horneado con tangentes MikkTSpace, que van en el archivo (el visor las pasa como atributo `tangent`). Va como datos
  (`colorSpace` sin conversión, `NoColorSpace` en three). Sin color: el maniquí es gris mate.
- **Normales**: no van en el archivo. El cliente las calcula sobre los vértices únicos y las copia a los duplicados de
  costura (si las calcula sobre todos los vértices por separado, cada costura de UV se ve como una raya). Las
  tangentes del archivo las gira con el brazo y las apoya sobre esa normal.

## Formato del `.bin` (versión 2)

Todo en little-endian. Cada sección empieza alineada a 4 bytes (se rellena con ceros).

**Cabecera, 64 bytes:**

| Offset | Tipo      | Campo                                             |
| -----: | --------- | ------------------------------------------------- |
|      0 | `char[4]` | `"GBMB"`                                          |
|      4 | `u16`     | versión (2; la 1 no traía tangentes)              |
|      6 | `u16`     | banderas: bit 0 = índices en `u32` (si no, `u16`) |
|      8 | `u32`     | `nv`: vértices con duplicados de costura          |
|     12 | `u32`     | `nu`: vértices únicos (`nu <= nv`)                |
|     16 | `u32`     | `nt`: triángulos                                  |
|     20 | `u16`     | `nr`: regiones                                    |
|     22 | `u16`     | `nb`: huesos                                      |
|     24 | `u32`     | largo en bytes del bloque de nombres              |
|     28 | `f32`     | altura original (m)                               |
|     32 | `f32[3]`  | mínimo de la caja (m)                             |
|     44 | `f32[3]`  | tamaño de la caja (m)                             |
|     56 | `u32[2]`  | reservado (0)                                     |

**Secciones, en este orden:**

| Sección        | Tipo y cantidad   | Qué es                                                                          |
| -------------- | ----------------- | ------------------------------------------------------------------------------- |
| posiciones     | `u16[nu * 3]`     | `p = min + q / 65535 * tamaño` (error < 0,013 mm)                               |
| UV             | `u16[nv * 2]`     | `uv = q / 65535`                                                                |
| tangentes      | `i8[nv * 4]`      | MikkTSpace: xyz `= q / 127` (se normaliza al leer) y el signo de la bitangente  |
| duplicados     | índice`[nv - nu]` | el vértice `nu + k` es copia del vértice `dup[k]` (misma posición, otra UV)     |
| triángulos     | índice`[nt * 3]`  | sobre los `nv` vértices; antihorario visto de afuera                            |
| región         | `u8[nu]`          | número de región (tabla abajo)                                                  |
| peso del brazo | `u8[nu]`          | 0-255: cuánto se mueve con el brazo (hombro, antebrazo y mano; la clavícula no) |
| oclusión       | `u8[nu]`          | 0-255: oclusión ambiental lineal (255 = sin oclusión)                           |
| huesos         | `f32[nb * 6]`     | cabeza xyz y cola xyz de cada hueso, en la pose final y en los ejes de salida   |
| nombres        | UTF-8             | `nr` nombres de región y después `nb` nombres de hueso, separados por `\n`      |

"índice" es `u16` (hoy, porque `nv` < 65.536) o `u32` según la bandera. Los datos por vértice (región, peso,
oclusión) van solo para los `nu` únicos: un duplicado usa los de su original. El lector de referencia es `read_bin()`
en `build_model.py`.

**Regiones** (el orden es el número; vértices del cuerpo de hombre / de mujer):

|      # | Nombre                       | Cómo sale                                                                                    |      Vértices H / M |
| -----: | ---------------------------- | -------------------------------------------------------------------------------------------- | ------------------: |
|      0 | `head`                       | grupos de cabeza, cara, párpados, orejas, nariz y boca; y los ojos                           |       7.362 / 7.605 |
|      1 | `neck`                       | del grupo cabeza y del tronco, entre dos planos inclinados (horquilla del esternón y mentón) |       1.152 / 1.206 |
|      2 | `chest`                      | grupo tronco por encima del bajo busto (0,665 / 0,655 de la altura); incluye la espalda alta |       2.553 / 2.626 |
|      3 | `abdomen`                    | grupo tronco por debajo del bajo busto, más la franja de la cintura                          |           827 / 665 |
|      4 | `pelvis`                     | grupo pelvis, lo que mira hacia adelante y a los costados                                    |           352 / 364 |
|   5, 6 | `glute_l`, `glute_r`         | grupo pelvis, lo que mira hacia atrás (la línea media cuenta como derecha)                   | 155, 168 / 149, 162 |
|   7, 8 | `upper_arm_l`, `upper_arm_r` | grupo brazo (con el deltoides)                                                               |           1.154 c/u |
|  9, 10 | `forearm_l`, `forearm_r`     | grupo antebrazo                                                                              |           1.141 c/u |
| 11, 12 | `hand_l`, `hand_r`           | palma, dedos y uñas (diezmados)                                                              |   1.089 / 1.033 c/u |
| 13, 14 | `thigh_l`, `thigh_r`         | grupo muslo                                                                                  |             792 c/u |
| 15, 16 | `calf_l`, `calf_r`           | grupo pierna (pantorrilla y tibia)                                                           |           1.641 c/u |
| 17, 18 | `foot_l`, `foot_r`           | pie, dedos y uñas (diezmados)                                                                |   1.284 / 1.230 c/u |

**Huesos** (17, en este orden): `spine`, `neck`, `head`, y por lado (`_l` y después `_r`): `clavicle`, `upper_arm`,
`forearm`, `hand`, `thigh`, `shin`, `foot`. Sirven para saber dónde están el hombro, el codo, la muñeca, la cadera, la
rodilla y el tobillo después de bajar los brazos.

## Lo que hay que saber

- **Las regiones son una partición dura por vértice**. Para deformar (busto, glúteos) conviene un peso suave que
  arranque en la región y se desvanezca afuera; los bordes de glúteo y cuello siguen la malla y son algo dentados.
- La línea fina a lo largo de la columna es el surco del escaneo, no una costura. La raya dura que se veía en la línea
  media era el marco tangente de three (derivadas de pantalla): con las tangentes exportadas ya no está.
- En los pliegues hondos del tronco el horneado todavía puede dejar vetas finas: el visor baja la fuerza del mapa
  donde la oclusión es muy baja (ver `CR` en `packages/core/src/body/mannequin.ts`).
- La cara es la del escaneo (realista, simetrizada); los ojos son esferas lisas, como en una estatua. La referencia
  del dueño es un maniquí de rasgos lisos: alisar la cara es una decisión pendiente del dueño. La licencia CC0 cubre el
  derecho de autor del modelo, no la imagen de la persona escaneada.

## Fórmulas de proporciones y medidas: `ansur-fit.py`

Las bandas de "medidas que no pueden ir juntas" (`packages/core/src/body/plausibility.ts`) y las fórmulas que va a usar
el maniquí salen de **ANSUR II** (Ejército de EE. UU., 2012; Gordon et al. 2014): 4082 hombres y 1986 mujeres medidos
a mano. Es obra del gobierno de EE. UU., de dominio público.

- Los dos CSV (`ANSUR_II_MALE_Public.csv` y `ANSUR_II_FEMALE_Public.csv`) se bajan de
  [The OPEN Design Lab, Penn State](https://www.openlab.psu.edu/datasets/ansur2/). **No se suben al repo**: son filas de personas, aunque sean anónimas.
- Necesita Python 3 con numpy:

```sh
python -I tools/body-model/ansur-fit.py <carpeta con los CSV> <carpeta de salida>/coeficientes.json
```

- Escribe `coeficientes.json` (todo, con el diagnóstico de cada ajuste) y, al lado, `constantes.ts` (`ANSUR_FIT`).
  Solo saca coeficientes y percentiles agregados, nunca filas. Es determinista: con los mismos CSV da los mismos números.
- `packages/core/src/body/anthro.ts` es **un recorte a mano** de `constantes.ts`: las mismas claves y los mismos números,
  solo los bloques que lee el código (cuatro `guards`, con `neckScale`; los dos modelos de peso y `weightSdCivil`
  para la banda del peso, el cociente brazo/pecho, tres modelos condicionales (espalda y cuello para los avisos; el
  ancho biacromial con todas las medidas, `biacromial~all6`, para el hueso de los hombros), los `unmeasured.*.simple`
  (solo altura y peso: las otras medidas no mueven lo que no se mide) de glúteo, muslo, muslo sobre la rodilla,
  pantorrilla, tobillo y muñeca, en la mujer `expectedFromHeightWeight.shoulder` para el busto, y de `lengthByStature`
  pierna, coronilla→horquilla del esternón, alto y contorno de la cabeza, brazo hasta la muñeca, mano y pie, con su
  `a` y su `b`, para las proporciones por altura). Si regenerás, copiá esos bloques tal cual.
- Unidades: cm y kg (ANSUR viene en mm y el peso en hectogramos; el script convierte). El bíceps de ANSUR es
  flexionado: el cociente brazo/pecho ya viene con el brazo relajado estimado (`flexMinusRelaxedCm` en `constantes.ts`).

## Simulación de peso y grasa

En la vista normal los contornos cargados mandan. En **Simular peso y grasa**, `simulateBody` parte de esa
figura y calcula contornos orientativos a estatura fija. Si los contornos limitan el peso dibujado, el cambio
relativo del control se aplica sobre ese peso. Así, al abrir o reiniciar, ambas figuras coinciden.
Usa la relación entre el peso proyectado y el inicial
elevada a un exponente distinto por zona. Los `weightPowers` de `anthro.ts` salen de
`relations.expected_from_height_weight.*.b.weight` de `coeficientes.json`. Para el brazo se corrige la diferencia
entre flexionado y relajado antes y después de escalar. Por encima de `ranges.bmi.p99.5` se amortigua la
extrapolación de los contornos. La cadera y las piernas conservan los límites de `plausibleBody`.

Los pasos de grasa de pecho, abdomen y brazos cambian contorno y relieve en la simulación. En las piernas el
patrón ya cambia el volumen. Son ajustes visuales. La muestra militar de ANSUR describe diferencias entre
personas y no predice la evolución individual. Los cambios se descartan al cerrar y no pasan al formulario,
los cálculos de composición, el historial ni el servidor.

## Créditos

Modelos: Human Base Meshes v1.4.1, Blender Studio y la comunidad de Blender; cuerpos realistas de Dan Ulrich. CC0.
Proporciones y medidas: ANSUR II (2012), dominio público.
