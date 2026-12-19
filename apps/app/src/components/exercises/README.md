# Biblioteca de ejercicios de GymBrOS

Se accede por `/ejercicios` desde Inicio y por `/panel/[slug]/ejercicios` desde la barra lateral o Más. Está disponible para socios y para los tres roles del panel, en todos los planes. Ambas rutas conservan sus controles de sesión y permisos. Los filtros y el texto de búsqueda se procesan en el navegador y no se guardan.

## Datos

Exercise data by [MoveKit](https://movekit.com), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Adaptación de GymBrOS a partir de la [versión 4de3e96](https://github.com/movekit-dev/exercise-database/tree/4de3e96462e41a5da88137489399bf23884d5ec6/data).

- `data/exercises.json` conserva los 697 registros y agrega las equivalencias de los dos archivos `crosswalk` por slug, con su grado de coincidencia. Se quitaron los paquetes comerciales y los campos `poster` y `preview`. La duración de referencia corresponde a la fuente. La duración sobre la tarjeta corresponde al video local.
- `data/i18n` contiene las doce traducciones de los datos públicos. Los nombres y alias en inglés provienen del catálogo base. Los textos traducidos se muestran como contenido de la fuente.
- El [aviso de MoveKit](https://github.com/movekit-dev/exercise-database/blob/4de3e96462e41a5da88137489399bf23884d5ec6/NOTICE) excluye sus videos, portadas e instrucciones comerciales. Al actualizar, mantené la separación entre datos y material audiovisual.

## Demostraciones locales

El índice [media.json](data/media.json) relaciona cada ejercicio con sus fuentes. Los archivos están en `apps/app/public/exercise-media/<slug>/`. Se revisaron equivalencias por movimiento, postura y equipo. Hay variantes que comparten demostración. Son referencias visuales orientativas, sin validación profesional de la técnica.

| Fuente | Alcance y condiciones |
| --- | --- |
| [Workout Free Videos](https://github.com/namnq/workout-free-videos/tree/723c84faac2cb6e09c3d3efda4e2b64753c3bd29) | 83 fichas con 82 originales bajo [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). El identificador de `video.source` corresponde a `media/video/<identificador>.mp4`. |
| [Goulart en wger](https://wger.de/api/v2/video/) | 35 fichas. Cada `video.source` con URL contiene el enlace original. Los videos adaptados y las portadas extraídas se distribuyen bajo la misma [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) que los originales. Crédito y enlace en cada ficha. |
| [Open Exercise Illustrations](https://github.com/hitmanrepo/open-exercise-illustrations/tree/2786aefa4b36a08faeca8114e0d1eb0af3ef6732) | 269 fichas con 259 secuencias bajo [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Ilustraciones generadas con IA. Los archivos de `images/<illustration>/` se numeraron en orden, desde cero. Para una postura se usa `hold`, para dos `start` y `end` y para tres se intercala `mid`. |

Se adaptaron los videos a MP4 H.264 sin audio, 24 fps, hasta 768 × 432, con inicio rápido para celular. Las portadas WebP se extrajeron de los mismos clips. Las ilustraciones se conservaron en WebP. Cada video se carga al abrir la ficha. El catálogo no usa servidores de terceros para mostrar el material.

De las 293 fichas con demostración, 94 tienen los dos formatos. Las 404 restantes muestran el mapa muscular de GymBrOS y los datos disponibles. El mapa representa grupos musculares principales y secundarios, sin simular el movimiento.

La prueba `catalog.test.ts` comprueba cobertura, idiomas, filtros, procedencia y archivos. El recorrido `e2e/15-ejercicios.spec.ts` cubre acceso de socio y panel Free, teclado, reproducción, fallos de carga y accesibilidad.
