# 06 · Pruebas y aceptación de la v1.0

## 1. Capas de prueba

| Capa              | Herramienta                    | Dónde                                                    | Qué cubre                                                  |
| ----------------- | ------------------------------ | -------------------------------------------------------- | ---------------------------------------------------------- |
| Base de datos     | **pgTAP** (`supabase test db`) | `supabase/tests/*.test.sql`                              | RLS, RPC, dinero, límites, tareas. **La más importante.**  |
| Unitarias         | vitest                         | `packages/*/src/**/*.test.ts`, `apps/*/src/**/*.test.ts` | Cifrado, normalización, formatos, esquemas Zod, plantillas |
| Punta a punta     | Playwright + axe               | `apps/app/e2e`, `apps/admin/e2e`                         | Flujos completos, aislamiento por URL, accesibilidad       |
| Prueba rápida SQL | PGlite (`sql/prueba-rapida`)   | fuera del repo, solo referencia                          | Lo que ya se validó antes de empezar                       |

## 2. Cómo correr todo en local

```bash
pnpm install
pnpm db:start            # Supabase local (requiere Docker)
pnpm db:reset            # aplica migraciones + seed
pnpm db:test             # pgTAP
pnpm test                # vitest
pnpm dev                 # apps en :3000 (app) y :3001 (admin)
pnpm --filter app e2e    # Playwright
```

Worker de avisos a mano (en local no hay pg_cron llamando a tu localhost):

```bash
curl -X POST http://localhost:3000/api/internal/deliveries -H "Authorization: Bearer $CRON_SECRET"
```

Tareas programadas a mano (SQL Editor de Supabase Studio local, `http://localhost:54323`):

```sql
select private.job_emit_invoices();
select private.job_apply_late_fees();
select private.job_due_reminders();
```

## 3. Matriz de aceptación (todo en verde antes del piloto)

| #   | Escenario                                                  | Resultado esperado                                                                                                                  | Prueba                 |
| --- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| 1   | El mismo email con distintas mayúsculas                    | Un solo usuario (lo resuelve Supabase Auth)                                                                                         | E2E                    |
| 2   | El mismo celular escrito "+54 9 11…", "11 15…" o "+54 11…" | Mismo índice ciego → se detecta como duplicado                                                                                      | vitest + pgTAP         |
| 3   | Teléfono no verificado                                     | **No** bloquea la membresía (decisión v1: hay fichas sin app). No reserva el número: el índice único aplica solo a los verificados. | pgTAP                  |
| 4   | Google y contraseña con el mismo email                     | Una sola identidad (vinculación de Supabase)                                                                                        | E2E manual             |
| 6   | Dos altas simultáneas del mismo teléfono en un gimnasio    | Una ficha + un "duplicado"                                                                                                          | pgTAP (dos sesiones)   |
| 7   | Importación con duplicados                                 | Vista previa y decisión manual; reintentar no duplica                                                                               | pgTAP + E2E            |
| 14  | Staff del gimnasio A intenta ver o modificar datos de B    | Denegado en todas las tablas y RPC                                                                                                  | pgTAP + E2E            |
| 15  | El mismo pago enviado dos veces                            | Un solo pago, una sola imputación                                                                                                   | pgTAP + E2E            |
| 16  | Gimnasio suspendido                                        | Lee y exporta; no escribe; los socios no hacen check-in                                                                             | pgTAP                  |
| 17  | Exportación                                                | Solo el dueño, auditada                                                                                                             | pgTAP                  |
| A   | Staff sin MFA                                              | Pasados los 14 días de gracia (o con un factor ya activado), no ve nada del gimnasio                                                | pgTAP + E2E            |
| B   | `authenticated` hace insert, update o delete directo       | `permission denied` en todas las tablas                                                                                             | pgTAP                  |
| C   | Llamar a `svc_*` o a `private.job_*` desde la app          | `permission denied`                                                                                                                 | pgTAP                  |
| D   | Pagos                                                      | FIFO, parcial, saldo a favor, anulación que reabre y reimputa, montos inmutables                                                    | pgTAP                  |
| E   | Límite del plan                                            | 11.º socio activo en Free → `PLAN_LIMIT_REACHED`; los existentes siguen funcionando                                                 | pgTAP                  |
| F   | Check-in                                                   | Token vencido inválido; doble escaneo no duplica; no socio rechazado; semáforo correcto en los 3 colores                            | pgTAP + E2E            |
| G   | Cuotas                                                     | Sin corrimiento (31/01 → 28/02 → 31/03); día fijo; pausa; baja; aumento programado; recargo único                                   | pgTAP con fechas fijas |
| H   | Admin                                                      | No lee cobros de socios (test sobre `pg_proc`); sin rol o sin MFA, nada; todo auditado                                              | pgTAP                  |
| I   | Avisos                                                     | Idempotentes (dedupe); reintento con espera; sin datos de salud ni teléfonos en el payload                                          | pgTAP + vitest         |
| J   | Apto                                                       | Archivo cifrado en Storage; la recepción solo ve vigente sí/no                                                                      | E2E + manual           |
| K   | Seguridad web                                              | CSP sin violaciones; encabezados; `next` sin redirección abierta; sin datos personales en logs                                      | E2E + revisión         |
| L   | Accesibilidad                                              | axe sin violaciones serias ni críticas                                                                                              | E2E                    |
| M   | Llaves de acceso (passkeys)                                | Entra sin contraseña y la sesión queda en `aal1`: staff con MFA y Admin igual piden el código; agregarla avisa; quitada, no entra   | E2E + pgTAP + vitest   |
| N   | Cuenta propia en la Admin (`/configuracion`)               | Sin perfil en la App: cambia la contraseña con un código nuevo y entra con la nueva; sin código válido no cambia; cierra todo       | E2E + vitest           |
| O   | Confirmar con llave en la Admin                            | Confirma sin código y la sesión sigue en `aal2`; llave de otra cuenta, sin PIN o firma inválida, no confirma                        | E2E + vitest           |

> Los escenarios 5 y 8 a 13 de la spec (restauración y 90 días) son de la **v1.3** y no entran acá.

## 4. Fechas en los tests

Las RPC usan `now()` y la zona del gimnasio. Para probar vencimientos sin esperar:

- en **pgTAP**, crear las membresías con `start_date` en el pasado (hasta 3 meses atrás permitido) e insertar cuotas o pagos como `postgres` cuando haga falta un escenario armado;
- **no** cambiar la hora del sistema ni mockear `now()` con hacks. `// atajo: si hace falta más control, agregar un parámetro p_today a los job_* solo para tests.`

## 5. Antes del piloto (además de la matriz)

- [ ] Revisión de seguridad **externa** (persona o empresa contratada por el dueño) sobre staging.
- [ ] Simulacro de restauración de backup en un proyecto aparte.
- [ ] Procedimiento de incidentes escrito, con personas asignadas.
- [ ] Términos y política de privacidad del abogado publicados en `/legal/*`, con la lista de terceros.
- [ ] Inscripción de la base en la AAIP (la hace el dueño con el abogado).
- [ ] 3 gimnasios piloto con su plan configurado desde la Admin.
