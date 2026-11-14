# 04 · Plan de tareas de la v1.0

> Hacé las tareas **en orden**, una por sesión o por commit. Cada tarea dice qué leer, qué hacer y cuándo está terminada.
> Además de los criterios de cada tarea, siempre rige la **definición de terminado** de `AGENTS.md` §4.
> 🧑 = necesita algo del dueño (ver `07_TAREAS_HUMANAS.md`). Si no está, **frená y pedilo**: no inventes claves ni cuentas.

Resumen:

| Fase               | Tareas                    | Resultado                                                                                       |
| ------------------ | ------------------------- | ----------------------------------------------------------------------------------------------- |
| **F0 · Cimientos** | T00–T05                   | Monorepo, base de datos local con todas las migraciones, CI en verde                            |
| **F1 · Base**      | T10–T19 + T20–T23 (Admin) | Login, MFA, gimnasios, staff, socios, invitaciones, importación; Admin con lista de gimnasios   |
| **F2 · Gestión**   | T30–T40 + T41–T45 (Admin) | Planes, membresías, cuotas, pagos, check-in, apto, avisos, reportes; Admin con facturación SaaS |
| **Pre-piloto**     | T50–T56                   | Acceso de emergencia, E2E, seguridad, accesibilidad, staging                                    |

---

## F0 · Cimientos

### T00 · Esqueleto del monorepo

- **Leer:** `02_ARQUITECTURA_Y_STACK.md` §1–§3.
- **Hacer:**
  1. Desde `D:\Claude Code\GymBrOS\app`: `pnpm dlx create-turbo@latest gymbros --package-manager pnpm`. Borrar `apps/web`, `apps/docs` y los paquetes de ejemplo. Copiar `D:\Claude Code\GymBrOS\implementacion-v1\` a `gymbros/docs/implementacion-v1/` y su `AGENTS.md` a `gymbros/AGENTS.md`. Desde acá, todo se hace dentro de `gymbros/`.
  2. `apps/app` y `apps/admin` con `pnpm dlx create-next-app@16 <dir> --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-pnpm` (si pregunta algo más, como el React Compiler, responder "No"; Turbopack ya viene por defecto).
  3. Crear `packages/core`, `packages/crypto`, `packages/db`, `packages/ui` y `packages/config` (cada uno con `package.json` `"name": "@gymbros/<x>"`, `"private": true`, `"type": "module"` y `exports` hacia `src/index.ts`).
  4. Fijar `typescript@5.9.3` en la raíz. Agregar `"packageManager"` y `"engines": { "node": ">=24" }`.
  5. Scripts raíz: `dev`, `build`, `lint`, `typecheck`, `test` (vía turbo), y además `db:start` (`supabase start`), `db:reset` (`supabase db reset`), `db:test` (`supabase test db`) y `db:types` (`supabase gen types typescript --local > packages/db/src/database.types.ts`).
  6. `.gitignore` con `.env*` (salvo `.env.example`), `.vercel`, `.turbo`, `node_modules`, `supabase/.temp` y `vendor/`.
- **Terminado cuando:** `pnpm install && pnpm build` compila las dos apps; `pnpm lint` y `pnpm typecheck` pasan.

### T01 · Configuración compartida y secretos

- **Hacer:**
  - `packages/config`: `tsconfig.base.json` con `strict`, `noUncheckedIndexedAccess` y `noImplicitOverride`; ESLint flat con las reglas de `02 §3`; Prettier.
  - Hook local sin dependencias: `.githooks/pre-commit` que corre `gitleaks protect --staged` si gitleaks está instalado, y `git config core.hooksPath .githooks` documentado en el README.
  - `.gitleaks.toml` que además detecte `sb_secret_`, `FIELD_ENC_KEYS` y `BLIND_INDEX_KEY` con valores.
  - `.env.example` en cada app con **todas** las variables de `02 §4`, vacías.
- **Terminado cuando:** un import de `src/server/privileged/x` desde un componente hace fallar `pnpm lint`; un `.env` no se puede commitear.

### T02 · Supabase local y migraciones de referencia

- **Leer:** `03_BASE_DE_DATOS_Y_RPC.md` §1–§2 y §6.
- **Hacer:**
  1. `supabase init`. En `supabase/config.toml`:
     - `[auth] site_url = "http://localhost:3000"` y `additional_redirect_urls = ["http://localhost:3000/auth/callback", "http://localhost:3000/auth/confirm"]`;
     - `minimum_password_length = 10`;
     - `[auth.email] enable_confirmations = true`;
     - `[auth.mfa.totp] enroll_enabled = true` y `verify_enabled = true`.
  2. Copiar `sql/0001…0009` a `supabase/migrations/` con los nombres de `03 §1`, y `sql/seed.sql` a `supabase/seed.sql`.
  3. `pnpm db:start && pnpm db:reset`: tiene que aplicar todo sin errores.
  4. Portar `sql/prueba-rapida/test.mjs` a pgTAP en `supabase/tests/00_base.test.sql` (y en varios archivos si conviene).
  5. `pnpm db:types` y exportar `Database` desde `packages/db/src/index.ts`.
- **Terminado cuando:** `pnpm db:reset && pnpm db:test` pasan los 58 escenarios portados más los 9 obligatorios de `03 §6`.

### T03 · Paquetes base

- **Hacer:**
  - `packages/crypto`: copiar `codigo-referencia/packages/crypto/src/*` (con `import 'server-only'` arriba de `index.ts`, después de verificar que vitest lo tolera; si no, mockearlo en `vitest.config.ts` con `alias: { 'server-only': path/al/archivo-vacío }`). Agregar `libphonenumber-js`.
  - `packages/core`: copiar `notifications/index.ts`; crear `format.ts` (`formatMoney`, `formatDate`, `toAmountString(input)` que acepta "15.000,50" o "15000.50" y devuelve "15000.50" o lanza) **con tests**; carpeta `schemas/` para los Zod de cada formulario.
  - `packages/ui`: `shadcn init` (Tailwind v4) y tema provisorio verde oscuro con variables CSS (`--background`, `--primary`, etc.) en modo claro y oscuro. Componentes iniciales: button, input, label, form, dialog, sheet, table, badge, card, dropdown-menu, select, toast (sonner), skeleton, tabs, alert.
- **Terminado cuando:** `pnpm test` corre los 9 tests de crypto y los de `format.ts` (incluido "15.000,50" → "15000.50" y el rechazo de "1,2,3").

### T04 · CI

- **Hacer:** `.github/workflows/ci.yml` con estos jobs:
  1. `quality`: pnpm install con caché, lint, typecheck y test.
  2. `database`: `supabase/setup-cli@v1`, `supabase start`, `supabase db reset` y `supabase test db`.
  3. `secrets`: gitleaks (`gitleaks/gitleaks-action@v2`).
  4. `build`: build de las dos apps con variables de prueba.

  Más Dependabot semanal para npm y GitHub Actions.

- **Terminado cuando:** un PR de prueba muestra los 4 jobs en verde. Romper a propósito un test de RLS hace fallar `database`.

### T05 · Código base de la app

- **Hacer:** copiar a `apps/app` los archivos de `02 §5` (clientes de Supabase, `proxy.ts`, `errors.ts`, `next.config.ts`, `manifest.ts` y `sw.js`). En el layout raíz:
  - `lang="es-AR"`;
  - fuente con `next/font` (se sirve desde el propio dominio);
  - leer el nonce con `(await headers()).get('x-nonce')` y pasarlo a los `<Script>` propios, si los hay.

  Configurar Sentry con las reglas de `02 §5.5`. Hacer lo mismo en `apps/admin` con su `proxy.ts`.

- **Terminado cuando:**
  - en `pnpm dev`, la consola del navegador no muestra violaciones de CSP;
  - `curl -I` muestra HSTS, nosniff, `X-Frame-Options` y `Permissions-Policy`;
  - una ruta privada sin sesión redirige a `/login?next=…`.

---

## F1 · Base

### T10 · Login, registro y recuperación

- **Leer:** `02 §5.3` y `05_PANTALLAS_Y_FLUJOS.md` §2.
- **Hacer:** `/login`, `/signup`, `/forgot-password`, `/auth/callback`, `/auth/confirm` y `/auth/reset`, con email + contraseña y Google.
  - Mensajes **genéricos** (no revelan si un email existe).
  - El `next` se valida (solo rutas internas).
  - Botón "Cerrar sesión" y "Cerrar sesión en todos los dispositivos" (`signOut({ scope: 'global' })`).
- **Terminado cuando:** alta → confirmación por email (Inbucket/Mailpit local en `http://localhost:54324`) → login funciona; un `next=https://otro.com` termina en `/inicio`.

### T11 · Onboarding

- **Hacer:** `/onboarding`: nombre, "Soy mayor de 18 años", aceptación de términos y privacidad (links a `/legal/*`, versiones desde env) y teléfono obligatorio (`protectPhone` en la Server Action → `set_my_phone`). Después del login, siempre se pasa por `my_workspaces()` para decidir a dónde ir (`02 §5.3`).
- **Terminado cuando:** sin perfil no se puede entrar a ninguna pantalla privada (salvo onboarding y logout); un teléfono inválido muestra "Revisá el número"; en la base solo queda el cifrado, el HMAC y los últimos 4 dígitos.

### T12 · MFA

- **Hacer:** `/seguridad/mfa`: alta del factor TOTP (QR + código manual), verificación y desafío en cada login cuando `nextLevel = aal2`. Botón para quitar el factor en `/perfil` (pide el código actual).
- **Terminado cuando:** un staff sin MFA que entra a `/panel/...` va a `/seguridad/mfa`; con MFA ve su gimnasio; con sesión `aal1` las RPC del panel responden `MFA_REQUIRED` (lo cubre un test).

### T13 · Crear gimnasio y layout del panel

- **Hacer:** `/panel/nuevo` (nombre, dirección sugerida desde el nombre, primera sucursal; exige MFA antes). Layout de `/panel/[slug]` con selector de gimnasio (si tiene varios), menú según el rol y la marca del plan SaaS. `/panel` redirige al único gimnasio o muestra la lista.
- **Terminado cuando:** dueño nuevo → MFA → crea el gimnasio → ve el panel vacío con los "primeros pasos" (crear un plan, cargar socios, poner el QR). `SLUG_TAKEN` y `FREE_PLAN_ALREADY_USED` muestran su mensaje.

### T14 · Configuración del gimnasio

- **Hacer:** RPC `update_gym`, `update_gym_settings`, `create_branch` y `update_branch` (`03 §5.2`) + `/panel/[slug]/configuracion` con pestañas: Datos, Cómo pagan tus socios (texto libre, con vista previa de lo que ve el socio), Cuotas y recargos, Sucursales.
- **Terminado cuando:** pgTAP cubre roles y rangos; la recepción no ve esta pantalla.

### T15 · Equipo

- **Hacer:** RPC `invite_staff`, `accept_staff_invite`, `revoke_staff_invite`, `change_staff_role` y `revoke_staff`. Pantalla `/panel/[slug]/equipo` + `/equipo/aceptar/[token]`. El email de invitación se manda desde la Server Action con Resend (en local, sin `RESEND_API_KEY`: se loguea **el link**, nunca el email, y se muestra el link en pantalla para copiar).
- **Terminado cuando:** aceptar con otra cuenta (otro email) da `EMAIL_MISMATCH`; no se puede quedar sin dueño (`LAST_OWNER`); el invitado recién aceptado tiene que activar MFA para entrar.

### T16 · Socios: lista, alta y ficha

- **Hacer:** RPC `search_gym_members`, `get_gym_member`, `update_gym_member_name`, `set_gym_member_phone`, `set_gym_member_email`, `archive_gym_member` y `unarchive_gym_member`. Pantallas:
  - `/panel/[slug]/socios`: búsqueda con debounce de 300 ms por nombre o teléfono, filtros (activos, archivados, con deuda, apto vencido) y paginación;
  - `/socios/nuevo`: si hay duplicado, un diálogo con los candidatos y las opciones "Es la misma persona" (abre la ficha) o "Crear igual";
  - `/socios/[id]`: ficha.
  - "Ver teléfono completo": `reveal_member_contact` → descifrado en el servidor → se muestra 30 segundos y se vuelve a ocultar. Botón de `tel:` y de copiar.
- **Terminado cuando:** dos recepcionistas que dan de alta el mismo teléfono a la vez generan una sola ficha (test con dos transacciones); el entrenador ve la lista pero no cuotas ni pagos; cada "ver completo" deja auditoría.

### T17 · Invitaciones y solicitudes

- **Hacer:** RPC `create_join_link`, `preview_join_link`, `request_join` y `resolve_join_request`. En la ficha: "Invitar a la app" (`create_member_invite`) muestra el QR + el link para copiar y, si la ficha tiene email, ofrece enviarlo (`member_invite.v1`, directo desde la Server Action). Pantallas:
  - `/i/[token]` y `/j/[token]`: si no hay sesión, login o registro con `next`; después, confirmación: "Vas a vincularte a {gimnasio}" y, en `/j/`, la casilla "Compartir mi teléfono con el gimnasio";
  - `/panel/[slug]/solicitudes`: pendientes, con sugerencias de fichas sin cuenta por nombre parecido, y el QR del gimnasio para imprimir (A4).
- **Terminado cuando:** el token de invitación sirve una sola vez; el QR genérico crea una solicitud y la recepción la vincula a una ficha existente o crea una nueva; un socio ya vinculado ve `ALREADY_LINKED`.

### T18 · Importar planilla

- **Hacer:** migración `member_imports` + RPC `import_members_preview` e `import_members_commit` (`03 §5.3`). Pantalla `/panel/[slug]/socios/importar` en 4 pasos:
  1. **Subir** un CSV de hasta 2 MB y 2000 filas, con una plantilla descargable: `nombre;telefono;email;plan;pagado_hasta (dd/mm/aaaa)`.
  2. **Mapear columnas.**
  3. **Vista previa:** errores por fila, duplicados en el archivo y coincidencias con fichas existentes, con decisión por fila (crear, omitir o vincular).
  4. **Confirmar y ver el resultado.**

  El parseo (papaparse), la normalización y el cifrado se hacen **en el servidor**. `p_import_id` se genera al abrir el paso 4.

- **Terminado cuando:**
  - un CSV con 300 filas, 10 duplicadas y 5 teléfonos inválidos muestra exactamente eso;
  - confirmar dos veces no duplica nada;
  - las filas que superan el límite del plan quedan con ficha y sin membresía, y la pantalla lo informa.

### T19 · Perfil del deportista y verificación de teléfono

- **Hacer:** `/perfil`:
  - nombre y teléfono (cambiarlo pide la contraseña o un Google reciente);
  - avisos: activar el push (`02 §5.4`) y preferencias (`set_notification_preferences`, `save_push_subscription`);
  - MFA opcional;
  - cerrar sesión en todos los dispositivos.

  En la ficha (panel), el botón "Verificar teléfono (con el socio presente)" llama a `verify_member_phone_in_person`.

- **Terminado cuando:** el teléfono verificado en otra cuenta da `PHONE_TAKEN`; activar el push en Android guarda la suscripción; en iOS sin instalar se ve la explicación.

### T20–T23 · Admin, parte 1

- **T20:** esqueleto de `apps/admin`:
  - `/login` (solo email y contraseña, sin registro: los usuarios del equipo los crea el dueño) y `/mfa`;
  - layout que llama a `my_workspaces()` y, si no hay `platform_role` o `aal2`, devuelve 404;
  - `robots.txt` con `Disallow: /` y `noindex`.
- **T21:** `/gimnasios` (`admin_list_gyms`, búsqueda y paginación) y `/gimnasios/[id]` (`admin_gym_detail`).
- **T22:** `/auditoria` (`admin_audit_search`) y `/equipo` (`admin_list_platform_staff`, `admin_set_platform_staff`).
- **T23:** pgTAP de todas las `admin_*`, incluido el test que prohíbe tocar tablas del dinero de los socios.
- **Terminado cuando:** sin el header de Cloudflare Access (en un build de producción local) la Admin responde 404; un usuario sin rol de plataforma no ve nada; cada lectura queda en `audit_logs` con `actor_kind='platform'`.

---

## F2 · Gestión

### T30 · Planes del gimnasio

- **Hacer:** RPC `create_gym_plan`, `update_gym_plan`, `set_plan_price`, `schedule_price_increase` y `cancel_scheduled_price`. Pantalla `/panel/[slug]/planes`:
  - lista con el precio vigente y el próximo (si hay);
  - alta de plan, con período (mensual, semanal, por días o trimestral = 3 meses) y vencimiento (individual o día fijo del 1 al 28);
  - "Aumento programado": seleccionar planes, %, desde cuándo y redondeo, con **vista previa** de los precios nuevos antes de confirmar.
- **Terminado cuando:** el aumento del 8% con redondeo a 100 da los montos esperados (test SQL); los socios con membresía activa reciben `price_increase.v1`; no se puede cancelar un precio que ya se usó.

### T31 · Membresías

- **Hacer:** RPC `pause_membership`, `clear_membership_pause` y `cancel_membership`. En la ficha: "Asignar plan" (`create_membership`), pausar, dar de baja (con fecha efectiva y motivo) e historial. Si responde `PLAN_LIMIT_REACHED`: un diálogo que explica el límite y lleva a `/panel/[slug]/plan-gymbros`.
- **Terminado cuando:** la emisión de cuotas respeta la pausa y la baja (tests SQL con fechas fijas: alta el 31/01, día fijo 10, pausa de un mes, baja a mitad de período).

### T32 · Cuotas en la ficha

- **Hacer:** RPC `add_invoice_adjustment` y `void_invoice`. Tabla de cuotas: período, vence, monto, ajustes, pagado, saldo y estado (abierta, parcial, pagada, anulada), con acciones del dueño: descuento, corrección y anular.
- **Terminado cuando:** un descuento que supera el saldo da `DISCOUNT_EXCEEDS_BALANCE`; anular una cuota con pagos da `INVOICE_HAS_PAYMENTS`.

### T33 · Registrar cobro (la pantalla más usada)

- **Hacer:** `/panel/[slug]/cobros/registrar` y el mismo flujo desde la ficha:
  1. buscar al socio;
  2. ver la deuda total y las cuotas abiertas;
  3. monto, con sugerencia = deuda total y teclado numérico en tablet;
  4. medio de pago;
  5. fecha (hoy por defecto);
  6. confirmar.

  Generar el `idempotencyKey` **al abrir el formulario** (`crypto.randomUUID()`), no al enviarlo. Después de confirmar: el comprobante en pantalla (no es fiscal: decirlo) y "Registrar otro". Anular un pago pide el motivo.

- **Terminado cuando:**
  - doble clic o un reintento por mala conexión no duplican el pago (E2E);
  - un pago mayor a la deuda deja saldo a favor y la pantalla lo muestra;
  - todo el flujo se hace en ≤ 4 toques desde la ficha.

### T34 · Pantallas del deportista

- **Hacer:** `/inicio` (sus gimnasios con el semáforo y la próxima cuota), `/g/[slug]` (membresías, próxima cuota, historial de cuotas y pagos, "Cómo pagar": instrucciones del gimnasio con botón de copiar alias o CBU), `/cuotas` (todas sus cuotas) y `/avisos` (bandeja, `mark_notifications_read`).
- **Terminado cuando:** un socio con dos gimnasios ve los dos separados; nunca ve datos de otro socio (E2E con dos cuentas).

### T35 · Check-in

- **Hacer:**
  - **Kiosco** `/panel/[slug]/checkin?sucursal=<id>`: pantalla completa y modo oscuro. Pide `issue_checkin_token` cada 30 s y dibuja el QR (`qrcode`, nivel de corrección M, con `NEXT_PUBLIC_APP_URL/c/<token>`). Consulta `recent_checkins` cada 2 s y muestra el último ingreso grande (nombre, color, ícono, texto y "Apto vencido" si corresponde) durante 6 s. Botón para pantalla completa y Wake Lock si el navegador lo soporta.
  - **Socio** `/c/[token]`: llama a `checkin_by_qr` al entrar y muestra el resultado a pantalla completa, con color, ícono y texto grande.
  - **Recepción:** "Check-in manual" desde la ficha o la búsqueda.
- **Terminado cuando:** un QR de hace más de 45 s da `TOKEN_INVALID`; escanear dos veces no duplica; el kiosco aguanta 8 h sin recargar (prueba manual: dejarlo una noche).

### T36 · Apto físico

- **Hacer:** RPC `record_medical_clearance` y `get_medical_file_path` + subida cifrada (`03 §5.7`). En la ficha: vencimiento, estado y, para el dueño, ver el archivo. Filtro "apto vencido o por vencer (30 días)" en socios.
- **Terminado cuando:**
  - el archivo en Storage **no se puede abrir** sin descifrar (descargarlo crudo da bytes ilegibles);
  - la recepción ve solo "vigente sí/no";
  - un tipo de archivo falso (un `.exe` renombrado a `.pdf`) se rechaza.

### T37 · Morosos y socios en riesgo

- **Hacer:** RPC `list_debtors` y `list_at_risk`. Pantallas con orden por días de atraso, total, botón "Copiar aviso" (texto armado con nombre, fecha e instrucciones de pago) y acceso a la ficha y a registrar el cobro.
- **Terminado cuando:** los totales coinciden con la suma de los saldos vencidos (test SQL con datos fijos).

### T38 · Reportes y exportaciones

- **Hacer:** RPC `report_summary`, `export_members` y `export_payments`. Pantalla `/panel/[slug]/reportes` con rango (este mes, mes pasado o personalizado) y tarjetas: cobrado (por medio), emitido, pendiente, vencido, altas, bajas y asistencia. Tablas simples, **sin librería de gráficos**. Exportar CSV (solo el dueño).
- **Terminado cuando:** con datos de prueba fijos, cada número coincide con un cálculo hecho a mano en el test; cada exportación queda auditada.

### T39 · Avisos (email, push y en la app)

- **Hacer:** el worker `api/internal/deliveries` (ya escrito) conectado; la campanita con contador en el layout (deportista y panel); las plantillas de `packages/core`, con test de que cada template usado en SQL existe en `TEMPLATE_NAMES`.
  - En local, sin cron: `curl -X POST localhost:3000/api/internal/deliveries -H "Authorization: Bearer $CRON_SECRET"`.
  - Sin `RESEND_API_KEY` en local: el worker marca `skipped` y loguea solo el `delivery.id`.
  - En producción (`VERCEL_ENV=production`), si falta `RESEND_API_KEY`, `EMAIL_FROM` o alguna VAPID, el worker responde 500 `misconfigured` sin reclamar el lote y avisa a Sentry con los nombres de las variables: los avisos quedan pendientes y salen al corregir. Una lectura que falla (preferencias, cuenta, ficha, suscripciones) deja el aviso `failed` para reintento, no `skipped`.
- **Terminado cuando:**
  - una cuota que vence en 3 días genera exactamente un email, un push y un aviso en la app, aunque el job corra dos veces;
  - un push con suscripción vencida (410) borra la suscripción;
  - el payload de los emails no tiene teléfonos ni datos de salud (test).

### T40 · Plan GymBrOS del gimnasio

- **Hacer:** `/panel/[slug]/plan-gymbros` (solo el dueño): plan actual, socios activos contra el límite (barra, aviso desde el 90%), tabla de planes con precios (`saas_plans`), facturas SaaS y pagos registrados, y el texto "Para cambiar de plan escribinos a …" (en el piloto, el cambio lo hace el equipo desde la Admin). Banner en todo el panel cuando el gimnasio está suspendido o con la suscripción vencida. Con una cortesía vigente (T41): cartel al dueño todo el tiempo que dura, "sin cargo hasta el …" en lugar del precio y los límites del plan regalado (textos en `05` §2.7).
- **Terminado cuando:** con 9 de 10 socios en Free aparece el aviso; con el gimnasio suspendido, el panel muestra el banner y los botones de alta y cobro quedan deshabilitados con explicación.

### T41–T45 · Admin, parte 2

- **T41:** acciones en `/gimnasios/[id]`: cambiar plan, extender prueba, precio especial y suspender, reactivar o cerrar (cada una con motivo y reautenticación: pedir la contraseña o el código TOTP de nuevo). **Cortesía** (`admin_set_gym_courtesy`, solo superadmin): le regala a un gimnasio que ya eligió plan el plan más completo hasta una fecha (vacía = quitarla); pide el código TOTP y **no pide motivo**; mientras dura no se le cobra nada y el gimnasio no suma al ingreso mensual; al terminar vuelve solo a su plan. Avisa a los dueños al darla y 3 días antes del fin.
- **T42:** `/facturacion`: emitir factura SaaS, registrar pago (idempotente), anular y cargar el CAE; filtros por estado y vencimiento; exportar CSV para el contador. Una factura sin monto cuyo período toca una cortesía no se emite (`GYM_IN_COURTESY`); con el monto escrito a mano (puede ser 0), sí.
- **T43:** `/planes`: editar límites y funciones de cada plan SaaS (`admin_update_saas_plan`, `admin_set_plan_feature`). Acá el dueño de producto carga **sus** funciones por plan.
- **T44:** `/usuarios`: búsqueda exacta por email o teléfono (el servidor calcula el HMAC) y notas de soporte cifradas.
- **T45:** `/` (dashboard con `admin_overview`) y `/operacion` (`admin_job_runs`, `admin_delivery_stats`).
- **Terminado cuando:** ninguna pantalla de la Admin muestra montos de cuotas ni pagos de socios (revisión manual + el test de `pg_proc`).

---

## Pre-piloto

### T50 · Acceso de emergencia

RPC `admin_open_access_grant`, `admin_close_access_grant` y `admin_reveal_user_phone` + pantalla `/emergencia` (motivo de al menos 10 caracteres, alcance y duración de hasta 60 min; contador regresivo; cierre manual). `src/server/privileged/break-glass.ts` descifra el teléfono.

- **Terminado cuando:**
  - sin acceso vigente, revelar da `FORBIDDEN`;
  - a los 60 minutos deja de funcionar solo;
  - el dueño del gimnasio recibe `support_access.v1`.

### T51 · E2E con Playwright

Flujos:

1. alta del dueño → MFA (con `otpauth` para generar el código) → gimnasio → plan → socio → membresía → cobro → check-in por QR (dos contextos de navegador: tablet y socio);
2. invitación personal → el socio se registra → ve su cuota;
3. importación de CSV;
4. aislamiento: el dueño B intenta abrir URLs del gimnasio A (tiene que ver 404 o "sin permiso", nunca datos);
5. Admin: lista de gimnasios y suspensión.

Corre en CI contra Supabase local + `next start`.

### T52 · Revisión de seguridad interna

Checklist (dejar el resultado en `docs/seguridad/revision-pre-piloto.md`):

- [ ] Encabezados y CSP en producción, sin `unsafe-eval`.
- [ ] Tests de acceso cruzado de **todas** las tablas y RPC.
- [ ] `pnpm audit --prod` sin altas ni críticas.
- [ ] Gitleaks sobre todo el historial.
- [ ] Rate limits: login (los de Supabase), invitaciones, check-in y revelar contacto.
- [ ] Ningún log con email, teléfono o nombre (grep del código + revisión de Sentry).
- [ ] Mensajes de error genéricos.
- [ ] Sesiones: cookies `HttpOnly`, `Secure` y `SameSite=Lax`.
- [ ] La Admin no es accesible por `*.vercel.app`.
- [ ] Puntos aplicables de OWASP ASVS nivel 2 (V2 autenticación, V3 sesiones, V4 control de acceso, V5 validación, V7 errores y logs, V8 protección de datos, V9 comunicaciones).

### T53 · Accesibilidad

`@axe-core/playwright` en los E2E, sin violaciones serias ni críticas. Navegación con teclado en el panel. Contraste AA. El semáforo con ícono y texto.

### T54 · Rendimiento

Seed de carga: 1 gimnasio con 5000 socios, 60.000 cuotas y 200.000 check-ins. `EXPLAIN ANALYZE` de `search_gym_members`, `list_debtors`, `report_summary` y `job_emit_invoices`: cada una en menos de 300 ms (el job, en menos de 60 s). Agregar índices si hace falta.

### T55 · Staging

Workflow de deploy: en `main`, `supabase db push` contra staging (con `SUPABASE_ACCESS_TOKEN` y `SUPABASE_DB_PASSWORD` como secretos de GitHub) y deploy de Vercel preview. Prueba de humo automática: login de un usuario de prueba y una RPC de lectura. 🧑 Necesita H-01 a H-10.

### T56 · Documentación operativa

`docs/operacion/` con:

- cómo rotar claves de cifrado: script privilegiado `pnpm rotate-keys` que recifra los valores con `needsRotation()`, en lotes y con reanudación;
- cómo restaurar un backup (simulacro);
- procedimiento de incidentes (`SEGURIDAD_Y_DATOS.md` §8);
- cómo dar de alta a un miembro del equipo;
- cómo emitir las facturas SaaS del mes.
