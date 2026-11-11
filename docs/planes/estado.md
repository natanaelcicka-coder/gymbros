# Estado del proyecto (handoff)

> Actualizado el 10/11/2026: arreglos de la revisión externa y T60–T63 (los hizo Claude; DeepSeek no estaba disponible). Manda `AGENTS.md` y `docs/implementacion-v1/`.

## Cómo retomar

```bash
cd "D:\Claude Code\GymBrOS\app\gymbros"
pnpm install
pnpm lint && pnpm typecheck && pnpm test && pnpm build
node tools/db/check.mjs        # 278 escenarios de base en PGlite (sin Docker)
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
| **F2 · T41** | ✅ Acciones sobre un gimnasio: plan, prueba, precio especial y estado, cada una con motivo y código TOTP nuevo. |
| **F2 · T42** | ✅ Facturación SaaS: emitir, cobrar (idempotente), anular y CAE, con filtros, CSV y la vista `saas_invoice_balances` (que además arregla la ficha del gimnasio). |
| **F2 · T43** | ✅ `/planes`: límites, precio y funciones por plan (`admin_update_saas_plan`, `admin_set_plan_feature`). |
| **F2 · T44** | ✅ `/usuarios`: búsqueda exacta por email o índice ciego del teléfono y notas de soporte cifradas. |
| **F2 · T45** | ✅ `/` con `admin_overview` y `/operacion` con `admin_job_runs` y `admin_delivery_stats`; test de que ninguna `admin_*` lee el dinero de los socios. |
| **Pre-piloto · T50** | ✅ Acceso de emergencia: abrir/cerrar con motivo, tope de 60 minutos, aviso a los dueños y teléfono revelado solo con acceso vigente (auditado). |
| **Pre-piloto · T52** | ✅ Revisión de seguridad en `docs/seguridad/revision-pre-piloto.md`: CSP sin `unsafe-eval`, rate limits, logs sin datos personales, cookies con `Secure` en producción y `pnpm audit` que corta en alto. `HttpOnly` queda en false (lo explicamos ahí). |
| **Pre-piloto · T56** | ✅ `docs/operacion/`: rotación de claves (`pnpm rotate-keys`, reanudable), backup/restore, incidentes, alta de equipo y facturación SaaS. El script no se probó contra una base real. |
| **Pre-piloto · T53** | 🟡 Revisión de accesibilidad de código en `docs/accesibilidad/`: labels, ícono+texto en el semáforo, alt del QR y "Saltar al contenido" en panel y Admin. Falta axe y teclado (van con T51). |
| **Pre-piloto · T54** | 🟡 Seed de carga (`pnpm db:carga`: 5000 socios, 60.000 cuotas, 200.000 check-ins) con `EXPLAIN ANALYZE` en PGlite y estimación nativa en `docs/rendimiento/`. **Sin veredicto**: los 300 ms se miden en Postgres real. |
| **Revisión externa (10/11)** | ✅ Arreglos 1–13 en `20261112000001`: filtros de socios en SQL, bloqueos en anulaciones y pagos SaaS, apto en su carpeta, auditoría de la Admin (además fallaba siempre por columnas inexistentes), tope en pedidos de ingreso, montos y límites de la Admin, CSV sin fórmulas, búsqueda de usuarios por POST y rotación de claves sin pisar cambios. |
| **T60 · Número de socio** | ✅ Correlativo por gimnasio con trigger, `set_member_number`, búsqueda por #número, columna en la importación y "socio desde". |
| **T61 · Foto de perfil** | ✅ Opcional, bucket privado `avatars`, sin EXIF (canvas + `lib/jpeg.ts`), URL firmada de 10 min. Sin probar contra Storage real. |
| **T62 · @usuario y buscador** | ✅ `set_gym_handle` (30 días, reservados, alias 90 días), `search_gyms`, `request_join_by_handle`, logo en `gym-logos` y pestaña Perfil público. |
| **T63 · Carnet** | ✅ `get_my_member_card` + `components/member-card.tsx` en /inicio y /g/[slug]. |
| **Pre-piloto · T51/T55** | ⬜ E2E con Playwright y staging. **Bloqueados**: Docker (H-02) para E2E; infra y dominio (H-01) para staging. |

## Números al día

- **278 escenarios** de base en verde, 61 tests unitarios, 2 apps compilando.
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


