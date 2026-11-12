# Estado del proyecto (handoff)

> Actualizado el 11/11/2026: E2E, pgTAP, concurrencia, velocidad en Postgres real y rotación de claves probada, con Docker (H-02 ya resuelto). Manda `AGENTS.md` y `docs/implementacion-v1/`.

## Cómo retomar

```bash
# desde la raíz del repo
pnpm install
pnpm lint && pnpm typecheck && pnpm test && pnpm build
node tools/db/check.mjs        # 467 escenarios de base en PGlite (sin Docker)
npx supabase start && npx supabase db reset && npx supabase test db   # pgTAP sobre Postgres real
node tools/db/concurrencia.mjs # dos conexiones a la vez
pnpm build && pnpm e2e         # Playwright + axe (necesita supabase start y apps/*/.env.local)
```

Las variables locales las arma `probar-local.cmd`; el CI las genera solo (job `e2e`).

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
| **Pre-piloto · T56** | ✅ `docs/operacion/`: rotación de claves (`pnpm rotate-keys`, reanudable), backup/restore, incidentes, alta de equipo y facturación SaaS. Rotación **probada contra Supabase local** (11/11): 900 valores en lotes, `--dry-run` no escribe, la segunda corrida recifra 0 y todo descifra con la clave nueva. |
| **Pre-piloto · T53** | ✅ axe en 15 pantallas dentro de los E2E sin violaciones serias ni críticas (arregló el contraste del pie de la landing) y test de teclado del panel. Falta zoom 200 % y lector de pantalla real (`docs/accesibilidad/`). |
| **Pre-piloto · T54** | ✅ Medido en Postgres real (`pnpm db:carga -- --local`): búsqueda 13 ms, morosos 169 ms, reporte 135 ms (era 410: `20261115000001_reporte_rapido.sql`), job de cuotas 1,6 s. Ver `docs/rendimiento/`. |
| **Revisión externa (10/11)** | ✅ Arreglos 1–13 en `20261112000001`: filtros de socios en SQL, bloqueos en anulaciones y pagos SaaS, apto en su carpeta, auditoría de la Admin (además fallaba siempre por columnas inexistentes), tope en pedidos de ingreso, montos y límites de la Admin, CSV sin fórmulas, búsqueda de usuarios por POST y rotación de claves sin pisar cambios. |
| **T60 · Número de socio** | ✅ Correlativo por gimnasio con trigger, `set_member_number`, búsqueda por #número, columna en la importación y "socio desde". |
| **T61 · Foto de perfil** | ✅ Opcional, bucket privado `avatars`, sin EXIF (canvas + `lib/jpeg.ts`), URL firmada de 10 min. Sin probar contra Storage real. |
| **T62 · @usuario y buscador** | ✅ `set_gym_handle` (30 días, reservados, alias 90 días), `search_gyms`, `request_join_by_handle`, logo en `gym-logos` y pestaña Perfil público. |
| **T63 · Carnet** | ✅ `get_my_member_card` + `components/member-card.tsx` en /inicio y /g/[slug]. |
| **Pre-piloto · T51** | ✅ 13 E2E (eran 8; ver la fila de la auditoría integral) con Playwright contra Supabase local + `next start` (`e2e/`, job `e2e` del CI): dueño de punta a punta + socio invitado con check-in por QR en dos navegadores, importación de CSV, aislamiento (11 URLs de A para el dueño B), teclado, Admin detrás de un Cloudflare Access falso con firma real + suspensión, y subidas a Storage (apto cifrado y foto). El token del QR se pide por RPC: decodificar la imagen pedía otra dependencia. |
| **pgTAP (03 §6)** | ✅ 87 aserciones en 4 archivos: guardias (incluye `anon` sin privilegios ni EXECUTE), aislamiento genérico (toda tabla con `gym_id` y toda RPC con `p_gym_id`), roles de entrenador y recepción, tablas por `user_id`, socio solo ve lo suyo, sin aal2 no ve nada, Storage (`medical` y `avatars`, acceso cruzado) y pagos (idempotencia, FIFO, saldo a favor, anulación, inmutabilidad). Concurrencia real en `tools/db/concurrencia.mjs` (6 casos). No se portaron uno por uno los 462 escenarios: siguen en PGlite. |
| **Arreglos que salieron de los E2E (11/11)** | ✅ Un dueño nuevo no podía crear su gimnasio (`/panel/nuevo` pasó al grupo `(alta)`, "logueado + MFA"); la landing manda a `/signup?next=/panel/nuevo`; el onboarding respeta `next`; `/i`, `/j` y `/equipo/aceptar` piden onboarding (antes se aceptaba sin términos); plantillas de mail locales con `token_hash` (confirmar en local fallaba); estado de cuota en español; "Primeros pasos" se tildan solos. |
| **Auditoría integral y plan de mejoras (11/11/2026)** | ✅ Auditoría completa del repo: 95 hallazgos únicos (7 P1, 26 P2, 62 P3, ningún P0), más dos nuevos que encontraron los tests (P2-27, último superadmin; P3-63, `toUserError`), ya corregidos. Los 7 P1 quedaron corregidos; el detalle y lo que sigue pendiente están en [`docs/auditorias/`](../auditorias/).<br>Segunda ronda (ejecución del plan): migraciones `20261117000001` a `20261117000003`, aplicadas **solo en local** y con la segunda ronda todavía sin commitear. En staging van antes que el código.<br>Sin verificar: `supabase db reset` desde cero, las pantallas nuevas de la Admin a mano, el CI en GitHub y todo staging. Decisiones del dueño cerradas: dominio `gymbros.ar`, alcance del superadmin y textos legales v1.0. |
| **Tercera ronda (11/11/2026)** | ✅ Pulidos de §2 del plan de mejoras sin decisiones del dueño (buscador sin datos en la URL, Zod, entrenador sin pistas de contacto, kiosco, Admin, recordatorios por rango, worker, gitleaks, turbo). Migración `20261118000001`, solo en local. Detalle en `docs/auditorias/PLAN-DE-MEJORAS.md`. |
| **Pre-piloto · T55** | ⬜ Staging. **Bloqueado**: infra y dominio (H-01, H-03 a H-11). |

## Números al día

- **467 escenarios** de base en PGlite, **87 aserciones pgTAP** en 4 archivos, 6 de concurrencia, **13 E2E**, 136 tests unitarios (core 78, crypto 12, app 44, admin 2), 2 apps compilando.
- **68 RPC**; tipos generados con `pnpm db:types:local` (no requiere Docker).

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

- Claves reales: `FIELD_ENC_KEYS`, `BLIND_INDEX_KEY`, `CRON_SECRET`, `RESEND_API_KEY`, VAPID, Sentry.
- Textos legales definitivos (`/legal/*` son provisorios: **no** aceptarlos en un piloto).


