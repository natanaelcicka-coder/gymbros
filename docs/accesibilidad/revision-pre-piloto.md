# Accesibilidad: revisión previa al piloto (T53)

> Estado: **revisión de código hecha; la verificación con navegador (axe + teclado) queda para T51**, que necesita Supabase local.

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
| Foco visible             | No hay `outline: none` en el repo: el foco del navegador se mantiene.                                                                 |
| Botones con texto        | Los íconos van acompañados de texto o de `sr-only` (campanita: "Avisos").                                                             |

## Lo que falta verificar (necesita navegador)

1. **axe**: `@axe-core/playwright` en los cinco flujos de T51 (login, panel, ficha, cobro, kiosco). Criterio: **0 violaciones serias o críticas**.
2. **Contraste AA**: los tokens `text-muted-foreground`, `text-warning`, `text-success` y `text-destructive` sobre fondo claro y sobre el kiosco oscuro. Hay que medirlo con una herramienta, no a ojo.
3. **Teclado**: recorrido completo del panel (menú → tabla → acciones → formularios) sin ratón; trampa de foco en el kiosco (es una pantalla de TV, no se navega).
4. **Anuncios de cambios**: "Copiar aviso" ya tiene `aria-live="polite"`; falta revisar que los mensajes de éxito de los formularios se anuncien.
5. **Zoom 200 %** y reflow a 320 px.
6. **PWA**: que el manifest no dependa de imágenes con texto.

## Cómo se cierra

T53 se marca terminado cuando el job de E2E corre axe sobre las cinco pantallas y no hay violaciones serias ni críticas, y el recorrido por teclado está documentado con el resultado.
