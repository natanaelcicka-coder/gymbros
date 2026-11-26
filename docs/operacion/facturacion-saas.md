# Facturar el mes a los gimnasios

Lo que GymBrOS le cobra a cada gimnasio. **No** tiene nada que ver con los cobros a los socios: esos los registra el gimnasio y GymBrOS no los ve.

Todo se hace desde la Admin → **Facturación** (`/facturacion`).

## 1. Revisar antes de emitir

- Dashboard (`/`): MRR, gimnasios por plan y facturas vencidas del mes anterior.
- Si hubo un cambio de precio especial o de plan, verificar en `/gimnasios/[id]` que el precio sea el correcto (`price_override` pisa al precio de lista). Cambiar el plan desde la Admin borra el precio especial del plan anterior (la pantalla lo avisa): si corresponde, cargalo de nuevo.

## 2. Emitir las facturas

En `/facturacion`, formulario "Emitir factura":

- gimnasio;
- período (del 1 al último día del mes);
- vencimiento (por convención, el día 10 del mes siguiente; la base rechaza una fecha a más de un año del período, que casi siempre es el año mal escrito);
- monto: **vacío** = se toma el precio vigente (precio especial o precio del plan).

**Si el plan o el precio cambió.** El monto vacío usa el plan y el precio de hoy. Si el período que elegís empezó antes de un cambio de plan, de precio especial o del precio de lista del plan, o antes de que el gimnasio canjeara su código de descuento (o el gimnasio está en prueba), la factura **no se emite** y la pantalla pide escribir el monto a mano: así un aumento no encarece un mes que ya había empezado. Los períodos que empiezan el día del cambio o después salen solos con el precio nuevo.

**Si el gimnasio tuvo o tiene una cortesía.** Durante la cortesía no se le cobra. Si el período que elegís toca aunque sea un día de la cortesía (la vigente o la última que tuvo), con el monto vacío la factura **no se emite** y la pantalla avisa: "Ese período toca una cortesía y no se cobra. Si igual querés emitir la factura, escribí el monto a mano (puede ser 0)."

- Mes entero de cortesía: no se emite nada, o se emite con monto 0 si querés que quede el comprobante.
- Mes partido (parte con cortesía, parte sin): calculá vos lo que corresponde cobrar y escribí ese monto. No hay prorrateo automático.
- Las fechas de la cortesía están en `/gimnasios/[id]`, fila "Cortesía" de la tarjeta "Suscripción a GymBrOS".
- Una factura emitida **antes** de dar la cortesía no se anula sola: al guardar la cortesía la Admin avisa cuántas hay. Si no corresponde cobrarla, anulala con motivo (punto 5).
- El MRR del dashboard no suma a los gimnasios en cortesía (el chip "en cortesía" dice cuántos son) y vuelve a sumarlos solo el día siguiente al fin.

Se puede hacer de a una. No hay emisión masiva todavía: si son muchos gimnasios, repetir el formulario (el período no se puede duplicar: la RPC devuelve `ALREADY_EXISTS`).

## 3. Registrar los pagos

Cuando entra una transferencia, en la misma fila de la factura:

- monto, medio y fecha;
- la pantalla genera la clave de idempotencia al abrir la fila: **doble clic no duplica** el pago.

La factura pasa a `partial` o `paid` sola (el estado se calcula desde los pagos, no se edita a mano).

## 4. Factura fiscal

El CAE se carga en la fila de la factura (14 dígitos). Queda guardado en `saas_invoices.arca_cae` y auditado.

## 5. Correcciones

- **Monto mal**: no se edita. Anular con motivo (`ALREADY_VOIDED` si ya estaba anulada) y emitir de nuevo. Solo se anula una factura **sin pagos**: con un pago registrado la base la rechaza (`INVOICE_HAS_PAYMENTS`) y la pantalla no muestra «Anular», porque los pagos no se borran y quedaría plata cobrada sin factura. En ese caso la diferencia se arregla en la factura siguiente, con el monto a mano. Una factura anulada deja libre su período y se puede emitir otra para el mismo mes. Sigue sin poder haber dos facturas vigentes para el mismo gimnasio y período (`ALREADY_EXISTS`). Esto vale desde la migración `20261117000001_plan_de_mejoras_rpc.sql`; en un ambiente que todavía no la tenga aplicada, el período anulado queda bloqueado.
- **Pago mal cargado**: no se puede borrar (`saas_payments` es inmutable). Se registra el ajuste que corresponda y se deja el motivo en la nota de soporte del gimnasio.

## 6. Cierre

- Exportar el CSV (`Exportar CSV`) y mandárselo al contador.
- Verificar en `/facturacion?vencidas=1` que no queden facturas viejas abiertas.
- Las facturas vencidas alimentan la tarjeta "Facturas vencidas" del dashboard.
