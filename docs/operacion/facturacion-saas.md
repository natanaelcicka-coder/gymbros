# Facturar el mes a los gimnasios

Lo que GymBrOS le cobra a cada gimnasio. **No** tiene nada que ver con los cobros a los socios: esos los registra el gimnasio y GymBrOS no los ve.

Todo se hace desde la Admin → **Facturación** (`/facturacion`).

## 1. Revisar antes de emitir

- Dashboard (`/`): MRR, gimnasios por plan y facturas vencidas del mes anterior.
- Si hubo un cambio de precio especial o de plan, verificar en `/gimnasios/[id]` que el precio sea el correcto (`price_override` pisa al precio de lista).

## 2. Emitir las facturas

En `/facturacion`, formulario "Emitir factura":

- gimnasio;
- período (del 1 al último día del mes);
- vencimiento (por convención, el día 10 del mes siguiente);
- monto: **vacío** = se toma el precio vigente (precio especial o precio del plan).

Se puede hacer de a una. No hay emisión masiva todavía: si son muchos gimnasios, repetir el formulario (el período no se puede duplicar: la RPC devuelve `ALREADY_EXISTS`).

## 3. Registrar los pagos

Cuando entra una transferencia, en la misma fila de la factura:

- monto, medio y fecha;
- la pantalla genera la clave de idempotencia al abrir la fila: **doble clic no duplica** el pago.

La factura pasa a `partial` o `paid` sola (el estado se calcula desde los pagos, no se edita a mano).

## 4. Factura fiscal

El CAE se carga en la fila de la factura (14 dígitos). Queda guardado en `saas_invoices.arca_cae` y auditado.

## 5. Correcciones

- **Monto mal**: no se edita. Anular con motivo (`ALREADY_VOIDED` si ya estaba anulada) y emitir de nuevo: una factura anulada deja libre su período y se puede emitir otra para el mismo mes. Sigue sin poder haber dos facturas vigentes para el mismo gimnasio y período (`ALREADY_EXISTS`). Esto vale desde la migración `20261117000001_plan_de_mejoras_rpc.sql`; en un ambiente que todavía no la tenga aplicada, el período anulado queda bloqueado.
- **Pago mal cargado**: no se puede borrar (`saas_payments` es inmutable). Se registra el ajuste que corresponda y se deja el motivo en la nota de soporte del gimnasio.

## 6. Cierre

- Exportar el CSV (`Exportar CSV`) y mandárselo al contador.
- Verificar en `/facturacion?vencidas=1` que no queden facturas viejas abiertas.
- Las facturas vencidas alimentan la tarjeta "Facturas vencidas" del dashboard.
