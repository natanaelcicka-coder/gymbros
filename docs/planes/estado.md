# Estado del proyecto (handoff)

> Actualizado al cierre de la ronda 20. Lo que manda es `AGENTS.md` y `docs/implementacion-v1/`.

## Cómo retomar

```bash
cd "D:\Claude Code\GymBrOS\app\gymbros"
pnpm install
pnpm lint && pnpm typecheck && pnpm test && pnpm build
node tools/db/check.mjs        # 170 escenarios de base en PGlite (sin Docker)
```

Sin Docker no se puede correr `supabase db reset` / `supabase test db` (H-02 pendiente): los pgTAP
están escritos y los corre el CI.

## Fases

| Fase | Estado |
|---|---|
| **F0 · T00–T05** | ✅ Monorepo, config, migraciones, paquetes, CI y código base. Falta **Sentry** (necesita DSN) y el pgTAP completo (solo guardias). |
| **F1 · T10–T23** | ✅ Completa: auth, onboarding, MFA, panel, equipo, socios, invitaciones, importación, perfil y Admin (login, gimnasios, auditoría, equipo). |
| **F2 · T30** | ✅ Planes, precios y aumento programado (base + pantalla). |
| **F2 · T31** | 🟡 Base hecha (pausa, reanudar, baja). Falta la UI en la ficha: asignar plan, pausar, dar de baja, historial y el diálogo de `PLAN_LIMIT_REACHED`. |
| **F2 · T32** | 🟡 RPC de ajuste y anulación verificadas. Falta la tabla de cuotas con acciones (descuento, corrección, anular) en la ficha. |
| **F2 · T33–T45** | ⬜ Cobros, pantallas del deportista, check-in, apto, morosos, reportes, avisos, plan del gimnasio y Admin parte 2. |
| **Pre-piloto · T50–T56** | ⬜ Acceso de emergencia, E2E, seguridad, accesibilidad, rendimiento, staging, documentación operativa. |

## Números al día

- **170 escenarios** de base en verde (`tools/db/check.mjs`), 55 tests unitarios.
- **59 RPC** en la base; tipos generados con `pnpm db:types:local` (sin Docker).
- Guardias pgTAP en `supabase/tests/00_guardias.test.sql` (15 aserciones).

## Trampas conocidas del arnés de pruebas

- `tools/db/check.mjs` tiene variables de módulo (`inv`, `plan`, `ms`, `U`…): **usar nombres nuevos**.
- Los motivos de ajuste/anulación piden **3 caracteres o más**.
- `FOUND` en PL/pgSQL se pisa con cada `SELECT INTO`: guardarlo en una variable.
- En `security definer` con `search_path = ''`, `gen_random_bytes` no siempre está: usar `gen_random_uuid()`.

## Pendientes que necesitan al dueño

- **Docker Desktop** (H-02) para Supabase local y pgTAP.
- Claves reales: `FIELD_ENC_KEYS`, `BLIND_INDEX_KEY`, `CRON_SECRET`, `RESEND_API_KEY`, VAPID y Sentry.
- Textos legales definitivos (`/legal/*` hoy son provisorios).
