# Seed de carga y medición (T54)

Mide las consultas del plan con volumen de producción: **1 gimnasio, 5000 socios, 60.000 cuotas, 200.000 check-ins**.

```bash
pnpm db:carga
```

Aplica las migraciones en PGlite (como `pnpm db:check`), carga los datos con `generate_series` y corre `EXPLAIN (ANALYZE, BUFFERS)` sobre `search_gym_members`, `list_debtors`, `report_summary` y `private.job_emit_invoices`. Tarda un par de minutos.

> **PGlite no es Supabase.** Corre Postgres compilado a WASM en un solo hilo: es entre 10 y 15 veces más lento que el motor nativo (ver la referencia de abajo). Los números de acá sirven para detectar consultas que explotan y para ver si el plan usa índices; **el veredicto de "menos de 300 ms" hay que darlo sobre Postgres real** (staging, cuando esté H-01).

## Resultado de la última corrida (6/11/2026)

| Consulta                                     | PGlite   | Estimado nativo¹ |
| -------------------------------------------- | -------- | ---------------- |
| `search_gym_members`                         | 42 ms    | ~3–5 ms          |
| `list_debtors`                               | 547 ms   | ~40–55 ms        |
| `report_summary`                             | 1.189 ms | ~80–120 ms       |
| `job_emit_invoices` (5000 membresías)        | 4.074 ms | ~300–400 ms      |
| _referencia:_ `count(*)` sobre 60.000 cuotas | 57 ms    | ~4–5 ms          |

¹ Regla de tres contra la fila de referencia. Es una estimación gruesa, no una medición.

Con ese orden de magnitud, las cuatro deberían entrar en el objetivo (300 ms, y el job en 60 s), pero **no está verificado**.

## Índices que ya existen y son los que importan

- `invoices_gym_due` (gym_id, due_date) y `invoices_member_due` (gym_member_id, due_date).
- `checkins_gym_time` (gym_id, created_at desc) y `checkins_member_time`.
- `payment_allocations_invoice`, `invoice_adjustments_invoice` (los usan los laterales de `invoice_balances`).
- `gym_members_gym_name` (gym_id, lower(display_name)), `gym_members_gym_phone`.

No se agregaron índices: `list_debtors` y `report_summary` agregan **todo** el gimnasio (60.000 cuotas), así que el recorrido completo es el plan esperado, y no apareció ningún `Seq Scan` sobre `gym_members` que se pueda evitar.

## Qué hacer cuando haya staging

1. Correr el mismo SQL contra Postgres real con datos equivalentes.
2. `EXPLAIN (ANALYZE, BUFFERS)` de las cuatro; anotar `Execution Time`.
3. Si alguna pasa los 300 ms, mirar primero:
   - `report_summary`: hoy hace cinco subconsultas sobre `invoice_balances`, y la vista vuelve a calcular los laterales en cada una. Candidato a pasar a un solo `CTE` con los totales del período.
   - `list_debtors`: agrupa por socio; si molesta, un índice parcial `(gym_id, due_date) where due_date < current_date` no sirve (la fecha no es inmutable), pero sí materializar el vencido en una vista.
4. Recién ahí, migración nueva con el índice (`create index concurrently` en producción).
