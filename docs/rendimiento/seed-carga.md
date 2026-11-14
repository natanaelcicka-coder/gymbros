# Seed de carga y medición (T54)

Mide las consultas del plan con volumen de producción: **1 gimnasio, 5000 socios, 60.000 cuotas, 200.000 check-ins**.

```bash
pnpm db:carga
```

Aplica las migraciones en PGlite (como `pnpm db:check`), carga los datos con `generate_series` y corre `EXPLAIN (ANALYZE, BUFFERS)` sobre `search_gym_members`, `list_debtors`, `report_summary` y `private.job_emit_invoices`. Tarda un par de minutos.

> **PGlite no es Supabase.** Corre Postgres compilado a WASM en un solo hilo: es entre 10 y 15 veces más lento que el motor nativo (ver la referencia de abajo). Los números de acá sirven para detectar consultas que explotan y para ver si el plan usa índices; **el veredicto de "menos de 300 ms" hay que darlo sobre Postgres real** (staging, cuando esté H-01).

## Veredicto en Postgres real (11/11/2026, Supabase local en Docker)

| Consulta                              | Antes    | Ahora    | Meta   |
| ------------------------------------- | -------- | -------- | ------ |
| `search_gym_members`                  | 13 ms    | 13 ms    | 300 ms |
| `list_debtors`                        | 169 ms   | 169 ms   | 300 ms |
| `report_summary` (todo un año)        | ~410 ms  | ~135 ms  | 300 ms |
| `job_emit_invoices` (5000 membresías) | 1,6 s    | 1,6 s    | 60 s   |

**Las cuatro entran.** `report_summary` no entraba: recorría `invoice_balances` cuatro veces y filtraba fechas con
`(x at time zone tz)::date`, que no usa índices. La migración `20261115000001_reporte_rapido.sql` hace una sola pasada por
las cuotas y usa rangos `[desde, hasta)` en `timestamptz` sobre los índices `(gym_id, fecha)` que ya existían.
Se comparó contra la versión anterior en tres rangos (un día, un mes y un año): mismo resultado.

Docker corre en una PC de escritorio; Supabase (São Paulo) puede dar otros números, pero con margen de 2×.

## Corrida en PGlite (6/11/2026, referencia)

| Consulta                                     | PGlite   | Estimado nativo¹ |
| -------------------------------------------- | -------- | ---------------- |
| `search_gym_members`                         | 42 ms    | ~3–5 ms          |
| `list_debtors`                               | 547 ms   | ~40–55 ms        |
| `report_summary`                             | 1.189 ms | ~80–120 ms       |
| `job_emit_invoices` (5000 membresías)        | 4.074 ms | ~300–400 ms      |
| _referencia:_ `count(*)` sobre 60.000 cuotas | 57 ms    | ~4–5 ms          |

¹ Regla de tres contra la fila de referencia. Es una estimación gruesa, no una medición.


## Índices que ya existen y son los que importan

- `invoices_gym_due` (gym_id, due_date) y `invoices_member_due` (gym_member_id, due_date).
- `checkins_gym_time` (gym_id, created_at desc) y `checkins_member_time`.
- `payment_allocations_invoice`, `invoice_adjustments_invoice` (los usan los laterales de `invoice_balances`).
- `gym_members_gym_phone`. (`gym_members_gym_name` se borró en 20261126000004: ninguna consulta lo usaba.)
- `memberships_member_start` (gym_member_id, start_date) y `audit_logs_time` (occurred_at desc), agregados en 20261126000004.

No se agregaron índices: `list_debtors` y `report_summary` agregan **todo** el gimnasio (60.000 cuotas), así que el recorrido completo es el plan esperado, y no apareció ningún `Seq Scan` sobre `gym_members` que se pueda evitar.

## Si en producción algo pasa los 300 ms

1. `EXPLAIN (ANALYZE, BUFFERS)` de la consulta en staging con datos equivalentes.
2. `list_debtors` es la siguiente más pesada (agrupa todas las cuotas abiertas por socio): si molesta, materializar el vencido.
3. Índices nuevos en una migración nueva (`create index concurrently` en producción).
