---
name: gymbros-carrousel
description: Diseña, redacta y renderiza carruseles y posteos de Instagram de GymBrOS (SaaS para gimnasios de Argentina) en 4:5, 1080×1350, con el sistema visual de la marca (negro #0b0b0b, lima #c8f032, Novaform, logos y fotos del repo). Dos caminos, combinables en un mismo carrusel: capturas de secciones de la landing (portada con cada foto del slider, funciones, carnet, precios, "Muy pronto") agrandadas para que se lean en el celular, y piezas diseñadas desde una plantilla HTML (promos, códigos de promoción, antes/después, pasos, cierre con CTA). Incluye QA automático (tamaño exacto, nada fuera del cuadro, fotos y fuente cargadas, letra mínima), hoja de contacto y reglas de veracidad para no prometer funciones, precios u ofertas que no existen. Usar SIEMPRE que pidan carruseles, carrouseles, posteos, piezas o promos de GymBrOS para Instagram o redes, "capturas de la landing para Instagram", "armame un post", "una promo con el código X", "algo para publicar", aunque no digan "carrusel". NO usar para INPERIA (inperia-carrusel) ni para videos o Reels.
---

# Carruseles de Instagram de GymBrOS

Piezas de feed en **4:5 (1080×1350)** que se ven como la landing: oscuras, con lima, títulos en mayúscula muy gruesos y fotos de gimnasio en blanco y negro. El dueño **no es programador**: explicale en llano, hacé vos todos los pasos técnicos y mostrale el resultado (con `SendUserFile` si está disponible).

Todo se trabaja dentro del repo (`T:\Claude Code\GymBrOS`, o la raíz donde estén `AGENTS.md` y `apps/app`). Los comandos de abajo se corren **desde esa raíz**.

## Antes de diseñar: dos chequeos rápidos

1. **¿Ya se lanzó?** `curl -s https://www.gymbros.ar/ | grep -o "<title>[^<]*"`. Si el título dice "Muy pronto", el sitio todavía está en pre-lanzamiento: los botones de "Creá tu gimnasio en gymbros.ar" llevan a una pantalla de espera. Avisale al dueño y proponé piezas de expectativa ("Muy pronto", "Activá las notificaciones") o dejá las de venta para el lanzamiento.
2. **¿Qué se puede afirmar?** Leé `references/mensajes.md` antes de escribir el copy. Ahí están las afirmaciones verificadas, lo que todavía no existe (y no se promete) y de dónde sacar los precios vigentes. Una pieza publicada con una función o un precio falso es un problema real para el negocio; ante la duda, preguntá o dejá la afirmación afuera.

## Elegí el camino

| El pedido | Camino |
|---|---|
| "Capturas de la landing", "lo que está en la web", portada con las fotos | **A · Capturar la landing** |
| Promos, códigos, mensajes nuevos, antes/después, pasos, cierre | **B · Piezas diseñadas** |
| "Un carrusel sobre X" | Mezclá: portada diseñada o capturada + slides diseñadas + cierre |

### A · Capturar la landing

```bash
node .claude/skills/gymbros-carrousel/scripts/capturar-landing.mjs capturas-instagram/landing
node .claude/skills/gymbros-carrousel/scripts/capturar-landing.mjs capturas-instagram/landing 09-precios-1 10-precios-2
```

- Por defecto captura **staging.gymbros.ar**, porque es la que muestra la landing completa mientras www está en "Muy pronto" (`URL=https://www.gymbros.ar/ node …` para otra).
- La lista de piezas está arriba de todo en el script (`SHOTS`): portada con cada una de las 4 fotos, funciones en dos partes, "Vos cobrás", carnet (texto y carnet grande por separado), cómo funciona, precios en dos partes, seguridad, cierre y las 4 de "Muy pronto". Si la landing cambia de textos, se ajustan ahí las palabras que identifican cada sección.
- El script **agranda cada sección todo lo que entra** en 4:5 (las capturas a tamaño de escritorio salen con letra diminuta). Las secciones con muchas tarjetas se parten en dos piezas en vez de achicarse.
- Oculta el menú, el botón flotante de WhatsApp y los legales del pie, que en redes no suman.

### B · Piezas diseñadas

1. Copiá la plantilla a una carpeta nueva **dos niveles adentro del repo**, así funcionan las rutas a fuentes, logos y fotos:
   `capturas-instagram/<tema>/carrusel.html` ← `.claude/skills/gymbros-carrousel/assets/plantilla.html`
2. Dejá solo las slides que necesitás (cada `<section class="post">` es una imagen), cambiá textos, fotos y fondos. El `id` de cada sección es el nombre del PNG: numeralos (`01-…`, `02-…`) para que el orden del carrusel quede claro.
3. Renderizá:

```bash
node .claude/skills/gymbros-carrousel/scripts/render.mjs capturas-instagram/<tema>/carrusel.html
node .claude/skills/gymbros-carrousel/scripts/render.mjs capturas-instagram/<tema>/carrusel.html 03-pasos
```

El script guarda cada slide como `<id>.png` al lado del HTML, más `_hoja.png` con todas en miniatura, y avisa si algo se sale del cuadro, si una foto o la fuente no cargó, o si hay texto más chico que lo legible.

## Sistema visual

**Fondos** (alterná para darle ritmo al carrusel, sin más de dos iguales seguidos):

| Clase | Fondo | Texto | Acento del título | Logo |
|---|---|---|---|---|
| `dark` | `#0b0b0b` (con foto opcional) | blanco | lima `#c8f032` | `asset-2.svg` (blanco + OS lima) |
| `lime` | `#c8f032` | **negro siempre** | lima sobre banda negra | `asset-3.svg` (todo negro) |
| `light` | `#f4f4f0` | `#0b0b0b`, secundario `#4a4a46` | negro sobre banda lima | `asset-3.svg` |

- **Sobre lima, el texto va siempre en negro**: el blanco no se lee (regla de la marca, está en el código de la landing). El logo con "OS" lima tampoco se ve sobre lima, por eso ahí va el todo negro.
- **Naranja de apoyo** para resaltar 2–4 palabras de un párrafo: `#ff5c34` sobre oscuro, `#b5330f` sobre claro. Nunca en títulos ni sobre lima.
- **Tipografía Novaform** (`apps/app/src/fonts/`, pesos 400, 500, 700 y 900). Títulos en 900, mayúsculas, interlineado 0,92 y tracking −0,02em, como la landing.
- **Fotos** en `apps/app/src/assets/landing/`: `hero.jpg` (mujer con barra), `hero-2.jpg` (hombre de espalda), `hero-3.jpg` (mujer con sogas), `hero-4.jpg` (dominadas), `bici.jpg`, `banco.jpg`, `mancuerna.jpg`. Van al 60 % con degradé negro de abajo hacia arriba, para que el texto apoye sobre negro. No sumes fotos de stock de otra estética.
- **Isotipo** GB/OS para avatares o sellos chicos: `asset-8.svg` (blanco + OS lima) en oscuro, `asset-6.svg` (negro) en lima o claro. `asset-5.svg` tiene restos de otra imagen: no lo uses.

**Medidas que funcionan en el celular** (una pieza de 1080 px se ve a ~390 px de ancho en el teléfono, o sea a un tercio):

- Margen de 80 px en los cuatro lados. Logo de 52 px de alto arriba a la izquierda.
- Título entre 96 y 128 px; si no entra, cortá palabras antes que achicar.
- Texto corrido de **30 px como mínimo** (36 px queda mejor). Etiquetas y notas legales, 24 px como mínimo. El render avisa por debajo de 24 px.
- Una idea por slide: título + hasta 3 viñetas o un párrafo de 2–3 líneas.

## Cómo armar el carrusel

- **5 a 8 slides.** 1) Portada con gancho y "Deslizá →". 2 a n−1) Una idea cada una: el problema, cómo lo resuelve GymBrOS, un ejemplo concreto. Última) Cierre con un solo pedido (seguinos, activá notificaciones o creá tu gimnasio, según el estado del lanzamiento).
- Contador `2/6` en cada slide salvo la portada, para que se note que hay más.
- Voz de la marca: español rioplatense con voseo ("Registrá el pago", "Tenés una cuota vencida"), directo, sin tecnicismos ni signos de exclamación en cadena.
- Escribí también el **pie de texto** para pegar en Instagram: gancho en la primera línea, 2–4 líneas de desarrollo, el mismo pedido del cierre y 3–6 hashtags (`#gimnasios #gimnasiosargentina #gestiondegimnasios #fitnessargentina`). Entregalo en un bloque de código para que lo copie de una.

## QA antes de entregar

1. El render no tiene que mostrar avisos (`SE SALE`, `FALTA`, `LETRA CHICA`). Si aparecen, corregí y volvé a renderizar.
2. Mirá `_hoja.png` completa y **abrí en tamaño real al menos la portada y la slide más cargada**. Fijate que los textos se lean, que haya foto donde tiene que haber (una foto que no cargó deja el fondo negro) y que nada quede pegado al borde.
3. Releé el copy contra `references/mensajes.md`: precios del día, nada que todavía no exista, códigos y fechas reales.
4. Al entregar, decí qué piezas abriste en grande y cuáles solo en miniatura, y qué falta confirmar (precio, código, fecha, lanzamiento).

## Trampas ya pagadas

- **Foto negra:** las fotos del slider cargan con demora. Los scripts esperan a que cada una esté descargada y decodificada antes de sacar la captura. Si escribís otro script, hacé lo mismo.
- **1080×1349:** escalar el navegador con números redondeados deja la imagen un píxel corta. Los scripts usan anchos múltiplos de 4 para que el alto dé exacto.
- **Capa de foto rota:** si una regla tipo `.post > * { position: relative }` le gana al `position: absolute` de la foto, la foto queda chica arriba. La plantilla la excluye con `:not(.photo)`.
- **Buscar secciones por texto:** los títulos tienen saltos de línea en el medio. Normalizá los espacios antes de comparar.
- **"Vos cobrás" aparece dos veces** (en la portada y en su sección): usá una frase que esté en un solo lugar, como "NOSOTROS LLEVAMOS".
