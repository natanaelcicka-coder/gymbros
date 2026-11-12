# Accesibilidad: revisión previa al piloto (T53)

> Estado: **hecha (11/11/2026)**. axe corre dentro de los E2E (`pnpm e2e`) sobre 15 pantallas, sin violaciones serias ni críticas, y el recorrido con teclado del panel es un test.

## Lo que ya está en el código

| Punto                    | Dónde                                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Idioma declarado         | `<html lang="es-AR">` en las dos apps.                                                                                                |
| Formularios con etiqueta | `Label htmlFor` + `Input id` en login, signup, onboarding, perfil, cobro, ficha y Admin; el resto usa `<label>` envolviendo el campo. |
| Errores anunciados       | Login usa `role="alert"`; el resto muestra el error como texto junto al botón.                                                        |
| Semáforo accesible       | `AccessBadge` siempre ícono + texto ("Al día", "Vence pronto", "Vencida / sin plan"); nunca solo color.                               |
| QR del kiosco            | `<img alt="Código QR para el check-in">` y el resultado del ingreso repite el estado en texto.                                        |
| Tablas                   | Encabezados con `<th>`; las tablas son simples (sin celdas combinadas).                                                               |
| Salto al contenido       | Agregado en el panel del gimnasio y en la Admin: enlace "Saltar al contenido" que solo aparece con foco.                              |
| Foco visible             | Varios controles quitan el outline del navegador (`outline-none`) y lo reemplazan por un anillo propio (`focus-visible:ring-*`); el resto conserva el del navegador. |
| Botones con texto        | Los íconos van acompañados de texto o de `sr-only` (campanita: "Avisos").                                                             |

## Verificado en navegador (E2E)

- **axe** (WCAG 2.1 A y AA, sin violaciones serias ni críticas) en: landing, onboarding, alta del MFA, primeros pasos,
  planes, ficha del socio, registrar cobro, importar y su vista previa, invitación, cuotas e inicio del socio (a 375 px),
  check-in del socio, y en la Admin la lista y la ficha de un gimnasio. `expectAccessible()` en `e2e/ayuda.ts`.
- **Arreglado por axe:** el pie de la landing tenía contraste 3,8:1 (`text-white/40` sobre negro); ahora `text-white/60`.
- **Teclado** (`e2e/03-aislamiento-y-teclado.spec.ts`): el primer Tab del panel es "Saltar al contenido" y Enter lleva a
  `#contenido`; con Tab se llega a cada sección del menú, con anillo de foco visible, y Enter navega.

## Lo que sigue sin verificar

- Zoom 200 % y reflow a 320 px (se probó a 375 px).
- Lectores de pantalla reales (NVDA, VoiceOver): axe no reemplaza una prueba con personas.
- El kiosco oscuro no se pasó por axe (es una pantalla de TV sin interacción; su texto es blanco sobre negro).
