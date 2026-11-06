# Estado del proyecto (handoff)

> Actualizado al cierre de la ronda 34. Manda `AGENTS.md` y `docs/implementacion-v1/`.

## Cómo retomar

```bash
cd "D:\Claude Code\GymBrOS\app\gymbros"
pnpm install
pnpm lint && pnpm typecheck && pnpm test && pnpm build
node tools/db/check.mjs        # 180 escenarios de base en PGlite (sin Docker)
```

Sin Docker no se puede correr `supabase db reset` / `supabase test db` (H-02 pendiente).
Los pgTAP de guardias están escritos y los corre el CI.

## Fases

| Fase | Estado |
|---|---|
| **F0 · T00–T05** | ✅ Monorepo, config, migraciones, paquetes, CI, código base. Falta **Sentry** (necesita DSN) y el pgTAP completo (solo guardias). |
| **F1 · T10–T23** | ✅ Auth, onboarding, MFA, panel, equipo, socios, invitaciones, importación, perfil y Admin (login, gimnasios, auditoría, equipo). |
| **F2 · T30** | ✅ Planes, precios y aumento programado (base + pantalla). |
| **F2 · T31–T32** | ✅ Membresías (pausa/baja) y cuotas (descuento/anulación), con UI en la ficha. |
| **F2 · T33** | ✅ Registrar cobro con monto sugerido e idempotencia. |
| **F2 · T34** | ✅ `/inicio`, `/g/[slug]`, `/cuotas`, `/avisos`. Falta la campanita con contador en los layouts. |
| **F2 · T35** | ✅ Kiosco con QR cada 30 s, `/c/[token]` y check-in manual. Sin probar 8 h seguidas. |
| **F2 · T36** | ✅ Apto físico: RPC, subida cifrada con magic bytes, descarga descifrada (solo el dueño) y filtro "vencido o por vencer (30 días)". Sin probar la subida contra Storage real (necesita Supabase local, H-02). |
| **F2 · T37** | ✅ Morosos y en riesgo: `list_debtors` (devuelve `{overdue_total, members, items}` con el total sumado en Postgres) y `list_at_risk`, con `/morosos`, `/en-riesgo` y "Copiar aviso". |
| **F2 · T38** | ✅ Reportes: `report_summary` (cobrado por medio, emitido, pendiente, vencido, altas, bajas, asistencias, activos), `/reportes` con rangos y `export_members`/`export_payments` en CSV (BOM, `;`, coma decimal), auditados y con tope de 10/día. |
| **F2 · T39** | ✅ Avisos: campanita con contador en los dos layouts, plantilla `gym_join_request.v1` que faltaba, test de que toda plantilla usada en SQL existe y worker que marca `skipped` (solo el id en el log) cuando falta `RESEND_API_KEY` o las claves VAPID. |
| **F2 · T40** | ✅ Plan GymBrOS: `/plan-gymbros` con plan, barra de socios (aviso desde el 90%), planes, facturas y pagos; banner de suspendido en todo el panel y botones de alta/cobro deshabilitados. `my_gym_access` es la única RPC nueva. |
| **F2 · T41–T45** | ⬜ Admin parte 2 (acciones sobre gimnasios, facturación SaaS, planes, usuarios, dashboard). |
| **Pre-piloto · T50–T56** | ⬜ Acceso de emergencia, E2E, seguridad, accesibilidad, rendimiento, staging, documentación. |

## Números al día

- **219 escenarios** de base en verde, 61 tests unitarios, 2 apps compilando.
- **68 RPC**; tipos generados con `pnpm db:types:local` (no requiere Docker).
- 15 aserciones pgTAP de guardias en `supabase/tests/00_guardias.test.sql`.

## Trampas ya pagadas (no repetir)

- `tools/db/check.mjs` tiene variables de módulo (`inv`, `plan`, `ms`, `U`…): usar nombres nuevos.
- Motivos de ajuste/anulación piden **3 caracteres o más**.
- En PL/pgSQL, `FOUND` se pisa con cada `SELECT INTO`: guardarlo en una variable.
- `gen_random_bytes` no está garantizado con `search_path = ''`: usar `gen_random_uuid()`.
- Los argumentos `text` nullables de las RPC se castean: `null as unknown as string`.
- En PowerShell, las rutas con `[slug]`/`[id]` necesitan `-LiteralPath`.
- El apto viaja por Server Action: `next.config.ts` sube `experimental.serverActions.bodySizeLimit` a 6 MB (el límite por defecto es 1 MB).
- El job de recordatorios usa `due_soon_days` del gimnasio: en los tests hay que leerlo, no asumir 3.

## Pendientes que necesitan al dueño

- **Docker Desktop** (H-02): Supabase local y pgTAP.
- Claves reales: `FIELD_ENC_KEYS`, `BLIND_INDEX_KEY`, `CRON_SECRET`, `RESEND_API_KEY`, VAPID, Sentry.
- Textos legales definitivos (`/legal/*` son provisorios: **no** aceptarlos en un piloto).
