# Qué se puede decir de GymBrOS (y qué no)

Fuente: la landing de staging y `AGENTS.md`, revisadas el 14/11/2026. Si la landing cambió, **manda la landing del día**:
`node .claude/skills/gymbros-carrousel/scripts/capturar-landing.mjs --texto` imprime su texto completo.

## El corazón del mensaje

- GymBrOS es **la plataforma para gestionar gimnasios de Argentina**: cuotas, check-in con QR y avisos en un solo lugar.
- Lema: **"Tu gimnasio, en orden."** Frase de cabecera de la landing: "Vos cobrás como siempre: GymBrOS te ayuda a saber quién pagó, quién debe y quién entró."
- **GymBrOS no cobra a los socios ni toca su plata**: no hay pasarela ni comisión. El gimnasio cobra como siempre (efectivo, transferencia) y solo lo registra.

## Afirmaciones verificadas (se pueden usar)

| Tema | Lo que es cierto |
|---|---|
| Cobros | Anotás el pago en segundos y la cuota se actualiza sola. El pago se aplica a la cuota más vieja. **Sin comisiones por cobro.** |
| Check-in | Una tablet en la recepción muestra un QR que **cambia cada 30 segundos**; el socio lo escanea con la cámara del celular y entra. |
| Morosos | La lista de quién debe y cuánto, lista para avisarle. |
| Socios en riesgo | Quién dejó de venir, antes de que se dé de baja. |
| Avisos | Vencimientos y aumentos llegan por **email y notificación al celular** del socio. |
| Carnet del socio | En el celular: plan, vencimiento y si está al día. Se abre desde el navegador y se agrega a la pantalla de inicio, **sin bajar nada de ninguna tienda**. |
| Sumar socios | Link por WhatsApp (lo manda el gimnasio a mano), QR fijo del gimnasio, cartel A4 para imprimir. Cada pedido lo aprueba la recepción. |
| Importar | Desde una planilla CSV, con vista previa. **Desde el plan Estándar.** |
| Apto físico | Guardado cifrado, con vencimiento. **Desde el plan Estándar.** |
| Reportes | Ingresos, altas y asistencia del mes; exportación a CSV **desde el plan Estándar**. |
| Seguridad | Teléfonos, emails y aptos cifrados; todo el equipo entra con doble verificación; ningún gimnasio ve los datos de otro y cada socio ve solo los suyos. |
| Arranque | "Arrancás en una tarde": creás el gimnasio y cargás tus planes, sumás socios (planilla o QR), registrás pagos y dejás la tablet en la recepción. |
| Gratis | **Plan Free: $0, hasta 10 socios activos**, con carnet digital, cuotas y cobros, check-in con QR, morosos, avisos de vencimiento y hasta 2 usuarios del equipo. "Empezás gratis y escalás cuando lo necesitás." |
| Sedes | Las sedes adicionales van **solo en el plan Max**. |

## Precios: nunca de memoria

Los publica el equipo desde la Admin (pantalla Landing) y cambian. El 14/11/2026 la landing de staging decía Free $0 (10 socios), **Estándar $60.000** (100), **Plus $100.000** (599) y **Max $130.000** (sin límite). Ojo: la carga inicial de la base dice Estándar $50.000. Antes de poner un precio en una pieza, leelo de la landing del día (staging o, ya lanzado, www) y decile al dueño de dónde lo sacaste. Si www y staging no coinciden, preguntá.

## Lo que NO se promete

- **Cobro online, Mercado Pago, débito automático, Stripe**: no existen. GymBrOS solo registra pagos.
- **WhatsApp o SMS automáticos, bots**: no existen. El link de WhatsApp lo comparte una persona.
- **App en las tiendas** (App Store, Google Play): es una app web; se dice "sin bajar nada".
- **Lo que la landing marca como "Próximamente"**: clases con cupo, mapa de horas pico, referidos, rutinas del entrenador, co-dueños, permisos por persona y nutrición. Se puede anunciar como "próximamente", nunca como algo que ya está.
- **Funciones de Max que no son "próximamente" pero son nuevas** (informe periódico al dueño, alertas de caja, proyección de ingresos, avisos para motivar socios): confirmá con el dueño que ya funcionan antes de dedicarles una pieza.
- **Dietas, rutinas o planes armados por la app**: nunca; la app no los genera.
- **Números de clientes, testimonios, logos de gimnasios o "X gimnasios ya lo usan"**: solo si el dueño da el dato real y el permiso.
- **Comparaciones con competidores por nombre.**

## Códigos de promoción

- Se crean en la Admin (Promociones) y son de dos tipos: **días gratis de un plan** o **% de descuento por X meses**, con vencimiento y cupo.
- El canje está en el panel del gimnasio (Plan GymBrOS). Esto es de la **Fase 2**: antes de publicar una pieza con código, confirmá que la Fase 2 esté publicada y que el código esté activo en producción.
- La app pasa el código a mayúsculas, así que se muestra en mayúsculas (`GYMBROS`) y vale escrito de cualquier forma.
- **El título tiene que coincidir con el tipo de código**: "Tu primer mes por nuestra cuenta" sirve para días gratis (30 días), no para un descuento en porcentaje.
- Fecha de vencimiento y cupo: **solo si el dueño los dio**. No inventes una fecha "de ejemplo" en una pieza que puede terminar publicada.

## Privacidad en las piezas

- Los datos de muestra de la landing (carnet de "Martina Gómez", socio #0128, "Tu gimnasio") son ficticios y se pueden mostrar.
- **Nunca** captures pantallas del panel o de la Admin con datos de gimnasios o socios reales. Para mostrar el panel, usá el gimnasio de prueba local (`probar-local.cmd -ConDatos`).
