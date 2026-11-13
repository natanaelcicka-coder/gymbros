# 03 · Base de datos y contrato de las RPC

> Las migraciones `sql/0001` a `sql/0009` y `sql/seed.sql` **ya están escritas y probadas** (58 escenarios en `sql/prueba-rapida`: aislamiento entre gimnasios, MFA, idempotencia de pagos, imputación FIFO, anulación, límite del plan, check-in, recargos, tareas, Admin sin dinero de socios).
> El agente **las copia** a `supabase/migrations/` con prefijo de fecha y **escribe las RPC que faltan** siguiendo este contrato y el patrón de `0007_rpc_referencia.sql`.

---

## 1. Cómo copiar las migraciones

```
supabase/migrations/20261110000001_base.sql                 ← sql/0001_base.sql
supabase/migrations/20261110000002_identidad_gimnasios.sql  ← sql/0002_…
supabase/migrations/20261110000003_socios_planes_cuotas.sql
supabase/migrations/20261110000004_checkin_apto_avisos.sql
supabase/migrations/20261110000005_saas_admin.sql
supabase/migrations/20261110000006_rls.sql
supabase/migrations/20261110000007_rpc_referencia.sql
supabase/migrations/20261110000008_tareas_programadas.sql
supabase/migrations/20261110000009_cron_storage.sql         ← requiere pg_cron, pg_net y el Vault (tarea humana H-07)
supabase/seed.sql                                           ← sql/seed.sql
```

En **local**, `0009` se aplica igual: Supabase local trae pg_cron, pg_net y Vault. Como el Vault local no tiene `app_url`, el despacho programado falla sin efecto (el error queda en `cron.job_run_details`). En local, el worker se llama a mano con `curl` (ver `06_PRUEBAS`). En staging y producción, primero el dueño activa las extensiones y carga el Vault (tarea humana H-07).

Las RPC nuevas van en migraciones nuevas: `20261111000001_rpc_gimnasio.sql`, `…_rpc_socios.sql`, etc. **Cada una termina con `call private.apply_grants();`**.

---

## 2. Mapa del modelo

```
auth.users ─┬─ profiles (1:1)              user_contacts (teléfono cifrado + índice ciego)
            │
organizations ─ gyms ─┬─ gym_settings (1:1)      gym_saas_subscriptions (1:1) ─ saas_plans ─ saas_plan_features ─ saas_features
                      ├─ gym_branches            saas_invoices ─ saas_payments            usage_snapshots
                      ├─ gym_staff (owner | reception | trainer)      gym_staff_invites
                      ├─ gym_members (ficha; user_id opcional) ─┬─ gym_member_invites
                      │                                         ├─ memberships ─ invoices ─┬─ invoice_adjustments
                      │                                         │                          └─ payment_allocations ─ payments ─ payment_voids
                      │                                         ├─ checkins ← checkin_tokens
                      │                                         └─ medical_clearances (archivo cifrado en Storage "medical")
                      ├─ gym_plans ─ gym_plan_prices (versionados)
                      └─ gym_join_links ─ gym_join_requests
avisos: notifications (bandeja) · notification_deliveries (outbox email/push) · push_subscriptions · notification_preferences
plataforma: platform_staff · admin_access_grants · gym_status_events · support_notes · audit_logs · job_runs · rate_limits
vistas: invoice_balances (saldo y estado de cada cuota) · member_credits (saldo a favor)
```

**Ideas clave:**

- `gym_members` es la **ficha del socio en un gimnasio**. Puede existir sin cuenta: el gimnasio la carga o la importa, y se vincula cuando la persona acepta la invitación.
- Una persona tiene **un solo vínculo por gimnasio**: `unique (gym_id, user_id)`.
- Toda tabla de gimnasio tiene `unique (gym_id, id)` y **FKs compuestas** `(gym_id, x_id)`. Así la base **impide** que una cuota de un gimnasio apunte a un socio de otro.
- **Dinero inmutable:** cuotas, pagos, ajustes, imputaciones y anulaciones no se editan ni se borran (hay triggers). Las correcciones son filas nuevas.
- **Saldo** = monto de la cuota + ajustes − imputaciones de pagos no anulados. Lo calcula la vista `invoice_balances`.
- **Imputación FIFO:** `private.apply_member_credit()` aplica el saldo a favor a la cuota más vieja. Corre después de registrar un pago, de anular otro y de emitir cuotas.
- **Períodos sin corrimiento:** el inicio del período n es `anchor + n × período`. Un plan con alta el 31/01 vence el 28/02, el 31/03, el 30/04…
- **Planes con día fijo** (`billing_anchor = 'fixed_day'`, del 1 al 28): todos vencen ese día. El primer período es el que contiene la fecha de alta y se cobra completo. `// atajo: sin prorrateo en la v1; el gimnasio aplica un descuento si quiere.`
- **Pausa:** los períodos que **empiezan** dentro de la pausa no se emiten.
- **Socios activos** (para el plan SaaS, D-1) = fichas con al menos una membresía `active` (`private.gym_active_member_count`; no mira `gym_members.status`). Entran las membresías en pausa, las que tienen una baja programada a futuro (hasta que `job_end_memberships` las pasa a `ended`) y los socios con cuotas vencidas. No entran las fichas que solo tienen membresías `ended`, ni las archivadas (`archive_gym_member` exige que no tengan membresías activas).

---

## 3. Catálogo de errores

Toda RPC falla con `private.fail('CODIGO', 'detalle opcional')`. La app traduce el código con `src/lib/errors.ts`. **Códigos válidos** (agregá uno nuevo en los dos lugares):

`UNAUTHENTICATED` · `FORBIDDEN` · `MFA_REQUIRED` · `INVALID_INPUT` · `NOT_FOUND` · `ALREADY_EXISTS` · `ALREADY_LINKED` · `ALREADY_VOIDED` · `PLAN_LIMIT_REACHED` · `GYM_NOT_WRITABLE` · `FREE_PLAN_ALREADY_USED` · `SLUG_TAKEN` · `PROFILE_REQUIRED` · `ADULT_REQUIRED` · `TOKEN_INVALID` · `NOT_A_MEMBER` · `RATE_LIMITED` · `NO_PRICE` · `IMMUTABLE_ROW` · `INVOICE_HAS_PAYMENTS` · `DISCOUNT_EXCEEDS_BALANCE` · `PHONE_TAKEN` · `HAS_ACTIVE_MEMBERSHIP` · `LAST_OWNER` · `STAFF_LIMIT_REACHED` · `BRANCH_LIMIT_REACHED` · `FEATURE_NOT_IN_PLAN` · `EMAIL_MISMATCH` · `GYM_OVER_LIMIT` · `PROMO_INVALID` · `PROMO_EXPIRED` · `PROMO_EXHAUSTED` · `PROMO_ALREADY_USED` · `PROMO_NOT_APPLICABLE` · `PROMO_ALREADY_ACTIVE` · `PLAN_TOO_SMALL` · `NOT_IN_TRIAL` · `EXPORT_LIMIT_REACHED`

---

## 4. RPC ya escritas (en `0007`)

| RPC                                                          | Quién                 | Qué hace                                                                                                                               |
| ------------------------------------------------------------ | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `my_workspaces()`                                            | cualquiera logueado   | Perfil, teléfono, rol de plataforma, gimnasios como staff y como socio, `aal`                                                          |
| `upsert_my_profile(name, adult, terms_v, privacy_v)`         | cualquiera            | Onboarding. Exige mayor de 18 (`ADULT_REQUIRED`).                                                                                      |
| `set_my_phone(enc, hmac, hint)`                              | cualquiera            | Guarda el teléfono cifrado; si cambia, se pierde la verificación                                                                       |
| `create_gym(name, slug, branch_name, tz)`                    | logueado (MFA si ya lo activó) | Crea organización, gimnasio, configuración, sucursal, dueño y plan Free. Un Free por dueño.                                            |
| `create_gym_member(...)`                                     | dueño, recepción      | Alta de ficha; si hay duplicado por teléfono o email devuelve `{status:'duplicate', candidates}` sin crear (salvo `p_allow_duplicate`) |
| `reveal_member_contact(gym, member, 'phone'\|'email')`       | dueño, recepción      | Devuelve el cifrado para mostrar completo; **auditado**                                                                                |
| `create_membership(gym, member, plan, start)`                | dueño, recepción      | Alta con límite del plan SaaS; emite las cuotas que correspondan                                                                       |
| `register_payment(...)`                                      | dueño, recepción      | Idempotente; imputación FIFO; sin montos en la auditoría                                                                               |
| `void_payment(gym, payment, reason)`                         | dueño, recepción      | Anula; las cuotas se reabren y se reimputa el saldo a favor                                                                            |
| `issue_checkin_token(branch)`                                | dueño, recepción      | Token de 45 s para el QR de la tablet                                                                                                  |
| `checkin_by_qr(token)`                                       | socio vinculado       | Registra el ingreso y devuelve el semáforo; doble escaneo en 2 min = mismo check-in                                                    |
| `checkin_manual(gym, member, branch)`                        | dueño, recepción      | Para socios sin app                                                                                                                    |
| `recent_checkins(branch, since)`                             | dueño, recepción      | Lo que muestra la tablet (polling cada 2 s)                                                                                            |
| `create_member_invite(gym, member)`                          | dueño, recepción      | Token de un solo uso, 7 días; revoca los anteriores                                                                                    |
| `accept_member_invite(token)`                                | logueado con perfil   | Vincula la cuenta a la ficha; completa el teléfono si falta                                                                            |
| `svc_claim_deliveries(limit)` / `svc_complete_delivery(...)` | **solo service_role** | Worker de avisos                                                                                                                       |
| `admin_list_gyms(search, limit, offset)`                     | equipo (aal2)         | Lista con plan y uso                                                                                                                   |
| `admin_set_gym_status(gym, status, reason)`                  | superadmin, soporte   | Suspende, reactiva o cierra; avisa al dueño                                                                                            |

Helpers en `private`: `has_gym_role`, `is_gym_staff`, `assert_gym_role`, `assert_gym_writable`, `assert_platform_role`, `owns_gym_member`, `is_linked_member`, `gym_today`, `gym_active_member_count`, `gym_has_feature`, `member_access_status`, `medical_valid`, `apply_member_credit`, `emit_invoices_for_membership`, `notify_member`, `notify_user`, `audit`, `rate_limit`, `fail`, `new_token`, `sha256_hex`, `try_uuid`, `period_start`, `membership_anchor`.

---

## 5. RPC que escribe el agente (contrato)

Formato: **firma** · quién puede · validaciones · efecto · auditoría · errores propios. Todas siguen el patrón de AGENTS.md §2.

### 5.1 Perfil y avisos

- **`set_notification_preferences(p_email boolean, p_push boolean, p_motivation boolean)`** · cualquiera · upsert en `notification_preferences` del usuario. `motivation_enabled` (desde P6, default true) apaga solo los avisos automáticos; los recordatorios de cuota llegan igual.
- **`save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)`** · cualquiera · `endpoint` empieza con `https://` y tiene como máximo 1000 caracteres · upsert por `endpoint`; si el endpoint era de otro usuario, pasa al actual (el dispositivo cambió de cuenta) · rate limit 20/hora.
- **`delete_push_subscription(p_endpoint text)`** · solo las propias.
- **`mark_notifications_read(p_ids uuid[] default null)`** · `null` = todas las propias.

### 5.2 Gimnasio, sucursales y staff

- **`update_gym(p_gym_id, p_name, p_payment_instructions)`** · dueño · nombre de 2 a 120 caracteres; instrucciones de hasta 500 (alias, CBU o link, solo texto) · auditoría `gym.update`.
- **`update_gym_settings(p_gym_id, p_grace_days, p_due_soon_days, p_invoice_lead_days, p_late_fee_type, p_late_fee_value, p_late_fee_after_days, p_inactivity_alert_days)`** · dueño · los mismos rangos que los `check` de la tabla · auditoría `gym.settings`.
- **`create_branch(p_gym_id, p_name, p_address)`** · dueño · si ya hay 1 sucursal activa, exige `gym_has_feature(gym,'multi_branch')` (si no, `BRANCHES_NOT_IN_PLAN`; solo Max la tiene) y respeta `saas_plans.max_branches` (`BRANCH_LIMIT_REACHED`).
- **`update_branch(p_branch_id, p_name, p_address, p_active)`** · dueño · no se puede desactivar la última sucursal activa (`INVALID_INPUT`).
- **`invite_staff(p_gym_id, p_email_sha256, p_email_hint, p_role)`** · dueño · respeta `max_staff` (`STAFF_LIMIT_REACHED`; cuentan el staff activo —el dueño incluido— y las invitaciones pendientes, salvo la del mismo email, que se reemplaza; lockea `gyms` para que dos invitaciones a la vez no pasen el tope) · token de 7 días, devuelve el token. **El email lo manda la Server Action en el momento** (plantilla `staff_invite.v1`, link `/equipo/aceptar/<token>`), no la cola. El servidor calcula `email_sha256 = sha256(email normalizado)`.
- **`accept_staff_invite(p_token)`** · logueado · token vigente, no usado ni revocado; el email **verificado** de la cuenta (`auth.users.email_confirmed_at` no nulo) tiene que coincidir: `private.sha256_hex(lower(auth.users.email)) = email_sha256` (si no, `EMAIL_MISMATCH`) · inserta o reactiva `gym_staff` · auditoría `staff.join` · devuelve `gym_id` y `slug`.
- **`revoke_staff_invite(p_gym_id, p_invite_id)`** · dueño.
- **`change_staff_role(p_gym_id, p_staff_id, p_role)`** y **`revoke_staff(p_gym_id, p_staff_id)`** · dueño · nunca dejar el gimnasio sin dueño activo (`LAST_OWNER`) · auditoría `staff.role` / `staff.revoke`.

### 5.3 Socios

- **`update_gym_member_name(p_gym_id, p_member_id, p_display_name)`** · dueño, recepción.
- **`set_gym_member_phone(p_gym_id, p_member_id, p_enc, p_hmac, p_hint)`** y **`set_gym_member_email(...)`** · dueño, recepción · `null` en los tres borra el dato · advisory lock como en el alta · devuelve candidatos duplicados igual que `create_gym_member` (con `p_allow_duplicate`).
- **`archive_gym_member(p_gym_id, p_member_id, p_reason)`** · dueño, recepción · falla con `HAS_ACTIVE_MEMBERSHIP` si tiene membresías activas. **`unarchive_gym_member(...)`** · lo inverso.
- **`search_gym_members(p_gym_id, p_query text, p_phone_hmac text, p_status text default 'active', p_limit int default 30, p_offset int default 0)`** · staff · `p_query` busca por nombre (`ilike`, de 2 a 60 caracteres); `p_phone_hmac` busca exacto por teléfono (el servidor lo calcula si lo que se escribió parece un teléfono) · devuelve `gym_member_id, display_name, phone_hint, email_hint, linked, access_status, medical_valid, balance_due, last_checkin_at` · auditoría `member.search` **sin el texto buscado**.
- **`get_gym_member(p_gym_id, p_member_id)`** · staff · ficha con membresías (y nombre del plan), últimas 24 cuotas con saldo, últimos 50 pagos (con estado de anulación), saldo a favor, últimos 30 check-ins, `medical_valid` y, **solo para el dueño**, `medical_expires_on`. El entrenador recibe nombre, estado y check-ins: **sin cuotas ni pagos** · auditoría `member.view`.
- **`verify_member_phone_in_person(p_gym_id, p_member_id)`** · dueño, recepción · la ficha tiene que estar vinculada (`user_id`) y la persona tiene que tener teléfono cargado · marca `user_contacts.verified_at`, `verification_method='staff_in_person'` y `verified_by` · si el número ya está verificado en otra cuenta → `PHONE_TAKEN` (atrapar `unique_violation`) · auditoría `contact.verify_in_person`.
- **`create_join_link(p_gym_id)`** · dueño, recepción · revoca el link activo anterior y devuelve el token nuevo (link `/j/<token>` + QR imprimible).
- **`preview_join_link(p_token)`** · logueado · devuelve solo `{gym_name}` · rate limit 30/hora.
- **`request_join(p_token, p_share_phone boolean)`** · logueado con perfil · si ya está vinculado → `ALREADY_LINKED` · crea `gym_join_requests` (`pending`) con su nombre y, si `p_share_phone`, una copia del teléfono cifrado desde `user_contacts` · avisa a recepción y dueño (`notify_user`, en la app).
- **`resolve_join_request(p_gym_id, p_request_id, p_action text, p_link_member_id uuid default null)`** · dueño, recepción · `approve`: si viene `p_link_member_id` (ficha sin cuenta del mismo gimnasio), la vincula; si no, crea una ficha nueva (`source='join_request'`) · `reject`: solo cambia el estado · auditoría `member.join_resolve`.
- **Importación de planilla** (necesita una migración con la tabla `member_imports(id uuid pk, gym_id, created_by, rows_total, created_count, skipped_count, linked_count, limit_reached_count, created_at)`):
  - **`import_members_preview(p_gym_id, p_rows jsonb)`** · dueño, recepción · función `member_import` (las dos RPC) · hasta 2000 filas · cada fila trae `{row, display_name, phone_enc/hmac/hint?, email_enc/hmac/hint?, plan_id?, next_due_date?}` (el servidor ya parseó el CSV, normalizó y cifró) · devuelve por fila `{row, errors[], dup_in_file_rows[], existing_member_id?}` · no escribe nada.
  - **`import_members_commit(p_gym_id, p_import_id uuid, p_rows jsonb)`** · igual que el anterior más `decision` por fila: `create | skip | link:<gym_member_id>` · **idempotente por `p_import_id`** (si ya existe, devuelve el resultado guardado) · si hay plan y `next_due_date`, crea la membresía con `start_date = next_due_date` (o sea, "pagado hasta esa fecha"); si se pasa del límite del plan, la fila queda `limit_reached` y la ficha se crea igual sin membresía · auditoría `member.import` con los conteos.

### 5.4 Planes del gimnasio

- **`create_gym_plan(p_gym_id, p_name, p_description, p_period_unit, p_period_count, p_billing_anchor, p_fixed_day, p_amount numeric, p_valid_from date)`** · dueño · crea el plan y su primer precio (`valid_from` puede ser hoy o antes) · auditoría `plan.create`.
- **`update_gym_plan(p_gym_id, p_plan_id, p_name, p_description, p_active)`** · dueño · el período y el día fijo **no se cambian** (para cambiarlos: plan nuevo).
- **`set_plan_price(p_gym_id, p_plan_id, p_amount, p_valid_from)`** · dueño · `amount` mayor que 0 · **hoy** cambia el precio actual en cualquier plan (decisión del dueño, 13/11; las cuotas ya emitidas quedan como estaban) · una fecha futura es un aumento programado: pide `scheduled_price_increases` (igual que `preview_price_increase` y `schedule_price_increase`, vía `private.assert_price_date`) y tiene que ser **posterior a hoy + `invoice_lead_days`** del gimnasio (7 por defecto), para no pisar cuotas ya emitidas: una fecha pasada → `INVALID_INPUT`; una fecha futura dentro de la ventana de emisión → `PRICE_IN_LEAD_WINDOW` · plan de otro gimnasio → `NOT_FOUND` · si ya hay precio en esa fecha → `ALREADY_EXISTS` · devuelve el id del precio · auditoría `plan.price_set`, sin montos.
- **`schedule_price_increase(p_gym_id, p_plan_ids uuid[], p_percent numeric, p_valid_from date, p_round_to numeric default 1, p_notify boolean default true)`** · dueño · `valid_from > hoy`; `percent` entre −50 y 300; `round_to` ∈ {1, 10, 100, 500, 1000} · por cada plan: `nuevo = round(precio_vigente_al(valid_from − 1) × (1 + percent/100) / round_to) × round_to` · inserta el precio · si `p_notify`, avisa a cada socio con membresía activa en ese plan (`price_increase.v1`, payload `{gym_name, plan_name, amount, valid_from}`, dedupe `price:<price_id>:<member_id>`) · devuelve `[{plan_id, old_amount, new_amount}]` · auditoría `plan.price_increase` **sin montos**.
- **`cancel_scheduled_price(p_gym_id, p_price_id)`** · dueño · solo si `valid_from > hoy` y ninguna cuota lo usa → `delete`.

### 5.5 Membresías

- **`pause_membership(p_gym_id, p_membership_id, p_from date, p_until date)`** · dueño, recepción · `from >= hoy`; `until > from`; como máximo 180 días · una pausa por vez (pisa la anterior si todavía no empezó).
- **`clear_membership_pause(p_gym_id, p_membership_id)`**.
- **`cancel_membership(p_gym_id, p_membership_id, p_effective_date date, p_reason text)`** · dueño, recepción · `effective_date >= max(hoy, start_date)` · si es hoy, pasa a `ended` en el momento · las cuotas ya emitidas **no se borran** · avisa al socio (`membership_cancelled.v1`) · auditoría `membership.cancel`.
- **`move_plan_members(p_gym_id, p_from_plan_id, p_to_plan_id) → jsonb`** · dueño · destino activo, del gimnasio y distinto (`SAME_PLAN`) · por socio: la vieja se da de baja ("Cambio de plan") en `period_start(ancla, …, periods_emitted)` (sin cuotas emitidas, se cierra ya y la nueva arranca en la misma fecha de alta) y la nueva arranca ese día con emisión normal · no toca cuotas emitidas ni pagos · saltea pausas sin terminar, bajas programadas y quien ya está en el destino · avisa `plan_changed.v1` · 20/h · auditoría `plan.move_members` · devuelve `{moved, skipped_paused, skipped_cancelling, skipped_duplicate, effective_from_min, effective_from_max}`.

### 5.6 Cuotas

- **`add_invoice_adjustment(p_gym_id, p_invoice_id, p_kind text, p_amount numeric, p_reason text)`** · dueño · `kind` ∈ {`discount` (negativo), `correction` (cualquier signo, distinto de 0)} · el saldo resultante tiene que quedar ≥ 0 (`DISCOUNT_EXCEEDS_BALANCE`) · después, `apply_member_credit` · auditoría `invoice.adjust` sin montos.
- **`void_invoice(p_gym_id, p_invoice_id, p_reason)`** · dueño · si tiene pagos imputados no anulados → `INVOICE_HAS_PAYMENTS` · auditoría `invoice.void`.

### 5.7 Apto físico

- **`record_medical_clearance(p_gym_id, p_member_id, p_issued_on date, p_expires_on date, p_file_path text)`** · dueño, recepción · función `medical_clearance` (`get_medical_file_path` no la pide: lo cargado se sigue abriendo) · `file_path` tiene que empezar con `<gym_id>/<member_id>/` · auditoría `medical.record`.
- **`get_medical_file_path(p_gym_id, p_clearance_id)`** · dueño o el propio socio · devuelve la ruta · auditoría `medical.file_view`. El servidor descarga el archivo **con la sesión del usuario** (la política de Storage vuelve a verificar), lo descifra con `decryptFile` y lo devuelve con `Cache-Control: no-store` y `Content-Disposition: inline`.
- **Subida:** la Server Action valida tipo real (PDF/JPG/PNG por los primeros bytes) y tamaño (≤ 4 MB), cifra con `encryptFile`, sube a `medical/<gym_id>/<member_id>/<uuid>.bin` con `contentType: 'application/octet-stream'` y llama a `record_medical_clearance`.

### 5.8 Reportes (dueño; listas operativas también recepción)

- **`report_summary(p_gym_id, p_from date, p_to date)`** · dueño · rango de hasta 366 días · devuelve jsonb: `collected` (pagos no anulados por `paid_at` en el rango, en la zona del gimnasio), `collected_by_method`, `invoiced` (cuotas no anuladas con `period_start` en el rango, más ajustes), `pending_total` (saldo abierto total hoy), `overdue_total`, `overdue_members`, `new_members`, `ended_memberships`, `checkins`, `active_members` y (desde P3) `overdue_rate` (socios con cuotas vencidas / socios activos × 100, 1 decimal, como texto; null sin socios activos). El cuerpo vive en `private.gym_report(p_gym_id, p_from, p_to)` (sin autorización ni tope de rango), que usa también el informe al dueño: las cifras son las mismas.
- **`list_debtors(p_gym_id)`** · dueño, recepción · socios con saldo vencido: `gym_member_id, display_name, phone_hint, overdue_total, oldest_due_date, days_overdue, linked`. La pantalla arma el texto del aviso para copiar ("Hola {nombre}, te recordamos que tenés la cuota vencida desde el {fecha}. {instrucciones de pago}").
- **`list_at_risk(p_gym_id, p_days int default null)`** · dueño, recepción · socios con membresía activa y sin check-in en `p_days` (por defecto, `inactivity_alert_days`).
- **`export_members(p_gym_id)`** · dueño · `private.assert_export_slot`: función `csv_export` (o solo lectura por exceso de socios, para poder llevarse los datos; atajo a confirmar con el dueño) y tope `saas_plans.max_csv_exports_per_day` por gimnasio y por día del gimnasio, sumando socios y pagos y contando en `audit_logs` (`EXPORT_LIMIT_REACHED`; null = sin tope); además un freno técnico oculto de 100/día por gimnasio (`RATE_LIMITED`) · una a la vez por gimnasio (lock advisory) · devuelve filas con los valores **cifrados**; el servidor descifra y arma el CSV (UTF-8 con BOM, separador `;` para Excel en español) · auditoría `export.members`.
- **`export_payments(p_gym_id, p_from, p_to)`** · dueño · igual · auditoría `export.payments`.

### 5.9 SaaS (vista del dueño)

Sin RPC nuevas: el dueño lee `gym_saas_subscriptions`, `saas_plans`, `saas_invoices`, `saas_payments` y `usage_snapshots` por RLS. La pantalla muestra el uso contra el límite y avisa desde el 90%.

**Funciones por plan (`20261123000001`).** `saas_features (code, label, sort_order)` es el catálogo (lectura para `authenticated`); `saas_plan_features.feature` tiene FK a él, así que solo existen funciones que frenan algo: `member_import`, `scheduled_price_increases`, `medical_clearance`, `csv_export`, `custom_branding`, `multi_branch`. Socios activos: ver D-1 en §2.

- **`private.assert_feature(p_gym_id, p_feature)`** · `FEATURE_NOT_IN_PLAN` si `gym_has_feature` da false (lee solo `plan_code`: una prueba da las funciones de su plan).
- **`my_gym_plan(p_gym_id)`** · dueño, recepción, entrenador · lo único que pregunta la UI: `{ plan_code, plan_name, features: { <code>: { enabled, label, min_plan } }, limits: { members, staff, branches, csv_exports_today: { used, max } } }`. `min_plan` = nombre del plan activo más chico que la tiene (o null); `max` null = sin tope; `staff.used` = staff activo + invitaciones vigentes (igual que `invite_staff`).
- **Matriz (`20261123000002`, 13/11/2026).** Free: sin `member_import`, `scheduled_price_increases`, `medical_clearance`, `csv_export` ni `custom_branding` (el carnet trae `gymbros_mark = true`: "Hecho con GymBrOS"). Estándar, Plus y Max: las cinco. `multi_branch` solo Max. Equipo (`max_staff`, el dueño cuenta): 2 / 5 / 15 / sin tope. CSV por día (`max_csv_exports_per_day`): Free 10 (sin uso: no tiene la función) / 10 / 30 / sin tope. En un plan pago al 100 % de socios solo se frenan las altas nuevas (`create_membership` → `PLAN_LIMIT_REACHED`); la solo lectura sigue siendo solo por exceso. El staff que ya está no se toca al bajar de plan.
- **Bajar de plan no borra nada:** ninguna RPC, tarea ni trigger borra datos por cambiar de plan; las lecturas no se condicionan por función. Solo se frena crear cosas nuevas.
- **Acceso anticipado y votos (`20261123000003`, P2).** `saas_features.beta` y `gym_saas_subscriptions.early_access` (grupo beta). Catálogo suma `early_access` y `roadmap_votes`, solo Max. `gym_has_feature`: si la función está en beta, la tienen solo los gimnasios con `early_access = true` cuyo plan incluye `early_access`; si no, decide el plan. Al bajar de Max el `early_access` queda guardado pero no vale. Ninguna función nace en beta por ahora (prelanzamiento, decisión del dueño 13/11). `my_gym_plan` suma `features.<code>.beta` y `early_access` (efectivo). Votos: `roadmap_options` (las activas, lectura para `authenticated`) y `roadmap_votes` (cada dueño ve solo las de su gimnasio). **`cast_roadmap_vote(p_gym_id, p_option_id)`** · dueño, con `roadmap_votes` · un voto por opción, 3 por trimestre del gimnasio (`YYYY-Qn`), no se retiran; devuelve los que quedan; `ALREADY_VOTED`, `VOTES_EXHAUSTED`, `NOT_FOUND` (opción inactiva); audita `roadmap.vote` con `{quarter}`.
- **Informe al dueño (`20261123000004`, P3).** Función `owner_report`, solo Max, nace fuera del beta. Tablas `owner_report_settings` (`frequency` weekly/monthly/off; sin fila = weekly; la lee el dueño), `owner_report_optouts` (cada dueño ve solo la suya) y `owner_report_runs` (`unique (gym_id, frequency, period_start)`; `figures` = `{current, previous, change}` con montos: la Admin nunca la lee). **`set_owner_report_frequency(p_gym_id, p_frequency)`** · dueño, con `owner_report`, no suspendido · audita `owner_report.settings` con `{frequency}`. **`set_owner_report_subscription(p_gym_id, p_enabled)`** · dueño, sin exigir la función (para darse de baja después de bajar de plan) · audita `owner_report.optout` con `{enabled}`. Tarea `private.job_owner_reports()` (cron `gymbros-owner-reports`, 12:00 UTC = 09:00 ART, en `20261123000005_informe_al_dueno_cron_storage.sql`) → `private.owner_report_for(gym, día del gimnasio)`: semanal los lunes (lunes a domingo anterior) o mensual el día 1 (mes anterior); lo de rango se compara contra el período anterior y lo que es foto de hoy (pendiente, vencido, morosidad, activos) contra el informe anterior; las variaciones las calcula Postgres. Encola `owner_report.v1` (solo email, dedupe `owner_report:<run>:<dueño>`) a cada dueño activo sin baja; un reintento no duplica. `job_runs.detail` = `gimnasios=N`, sin cifras. Si el job no corre un lunes o un día 1, ese período no se reenvía. `job_weekly_owner_summary` ya no le escribe a un Max con el informe prendido.
- **Alertas de caja (`20261123000006`, P4).** Función `cash_alerts`, solo Max, nace fuera del beta. Tablas `gym_cash_alert_settings` (umbrales `void_count` 2-50 = 3, `void_days` 1-60 = 7, `discount_percent` 1-99 = 30, `late_days` 1-365 = 7; sin fila valen los de por defecto) y `cash_alerts` (`kind` voids_by_staff / big_discount / late_void, `staff_user_id`, `source_id` = cobro o cuota, `metric`, `threshold`; `unique (gym_id, kind, source_id)`: sin actividad nueva no se repite); las dos las lee solo el dueño, y la Admin nunca lee `cash_alerts`. Índices nuevos `payment_voids (gym_id, created_at)` e `invoice_adjustments (gym_id, created_at)`. **`set_cash_alert_settings(p_gym_id, p_void_count, p_void_days, p_discount_percent, p_late_days)`** · dueño, con `cash_alerts`, no suspendido · `INVALID_INPUT` con el campo fuera de rango · audita `cash_alert.settings` con los cuatro umbrales (sin montos). `private.cash_alerts_for(gym)` mira 8 días atrás: una persona con `void_count` anulaciones de cobros o más en `void_days` días (origen = su última anulación, así una nueva vuelve a alertar); una cuota con descuentos y correcciones negativas que suman **más** del `discount_percent` de la cuota (acumulado; alerta una vez por cuota); un cobro anulado más de `late_days` días del gimnasio después de registrado. Las anulaciones de cuotas no cuentan; "corregido" = anulado. No bloquea nada. Tarea `private.job_cash_alerts()` (cron `gymbros-cash-alerts`, 13:00 UTC = 10:00 ART, en `20261123000007_alertas_de_caja_cron_storage.sql`): gimnasios activos, no suspendidos y con la función; si hubo alertas nuevas, `cash_alert.v1` a cada dueño activo solo en la app y el celular (sin email; dedupe `cash_alert:<gym>:<día>:<dueño>`, a lo sumo uno por día; payload `{gym_name, slug}`). `job_runs.detail` = `gimnasios=N`.
- **Proyección de ingresos (`20261123000008`, P5).** Función `revenue_projection`, solo Max, nace fuera del beta. `private.revenue_projection_core(gym, día)` (stable, todo en `numeric`, en días del gimnasio): emitido del mes (misma fórmula que `invoiced` de `gym_report`), cobrado del 1 a hoy (misma que `collected`, sin anulados) y `pending = greatest(emitido − cobrado, 0)`; en cada uno de los 3 meses cerrados anteriores, la tasa = lo cobrado después de "esta misma altura del mes" sobre lo que quedaba pendiente a esa altura, recortada a [0, 1] (1 si no quedaba nada). `history_months` = cuántos de esos 3 meses inmediatos tienen cuotas emitidas; con 3, `min`/`max` = cobrado + pendiente × la peor / la mejor tasa (redondeo a 2 decimales); si no, null. Devuelve `{month_start, today, invoiced, collected, pending, history_months, rates_percent (del más viejo al más nuevo, solo meses con cuotas), min, max, imported_recently (una importación en los últimos 4 meses)}`, montos como texto. **`revenue_projection(p_gym_id)`** · dueño, con `revenue_projection` · usa el día del gimnasio. `owner_report_for` suma `projection` al payload del informe **semanal** si el gimnasio tiene la función (el mensual no). La Admin nunca la lee (guardia en `00_guardias`). Un cobro cargado con fecha vieja (`register_payment` acepta hasta 400 días) mueve las tasas de meses ya cerrados.
- **Avisos automáticos (`20261123000009`, P6).** Función `auto_rules`, solo Max, nace fuera del beta. Tablas `gym_auto_rules` (`(gym_id, rule)`, `rule` inactive / welcome, `enabled`, `days` 3-90, `message` 10-280 sin espacios de más; sin fila = apagada; la lee solo el dueño) y `auto_notice_log` (`gym_member_id`, `rule`, `sent_on`; `unique (gym_member_id, rule, sent_on)`, FK compuesta al socio del mismo gimnasio; la leen el dueño y la recepción, para la ficha). `notification_preferences.motivation_enabled`. **`set_auto_rule(p_gym_id, p_rule, p_enabled, p_days, p_message)`** · dueño, con `auto_rules`, no suspendido · `INVALID_INPUT` con el campo; el mensaje no admite `<`, `>`, `$`, `@`, `http` ni `www.` · audita `auto_rule.update` con `{rule, enabled, days}` (sin el texto). `private.auto_notices_for(gym, día)` devuelve `{inactive, welcome}`: socios con ficha activa y cuenta en la app, con `motivation_enabled`, con una membresía activa que no está en pausa ese día y sin baja pedida (aunque rija a futuro), sin otro aviso automático en los últimos 7 días; `welcome` = sin check-ins, alta entre N+30 y N días atrás, nunca saludado; `inactive` = al menos un check-in, el último hace N días o más, sin otro `inactive` en 30 días. Encola `auto_inactive.v1` / `auto_welcome.v1` con `notify_member` (`{gym_name, text}`, con `{nombre}` = primer nombre y `{dias}` = días reales; dedupe `auto:<log>`). Tarea `private.job_auto_notices()` (cron `gymbros-auto-notices`, 12:15 UTC = 09:15 ART, en `20261123000010_avisos_automaticos_cron_storage.sql`): gimnasios activos, no suspendidos y con la función; `job_runs.detail` = `inactive=N welcome=N`. Bajar de plan no borra reglas ni historial.

### 5.10 Admin (todas: `assert_platform_role` + MFA + auditoría con `actor_kind='platform'`)

| RPC                                                                                                                                                                                    | Roles                                                                      | Qué devuelve o hace                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `admin_overview()`                                                                                                                                                                     | todos                                                                      | MRR (suma de los precios vigentes de las suscripciones `active` y `past_due`, con `price_override` si hay), gimnasios por estado y por plan, facturas SaaS vencidas, gimnasios ≥ 90% del límite, gimnasios sin check-ins en 7 días, accesos de emergencia activos, tareas con error en 24 h, avisos fallidos |
| `admin_gym_detail(p_gym_id)`                                                                                                                                                           | todos                                                                      | Datos del gimnasio, dueños (nombre), cantidad de staff y sucursales, suscripción, últimas 30 fotos de uso, eventos de estado. **Nada de cobros a socios. Teléfonos: solo los últimos 4 dígitos.**                                                                                                            |
| `admin_change_gym_plan(p_gym_id, p_plan_code, p_reason)`                                                                                                                               | superadmin, finanzas                                                       | Cambia el plan; si baja a un plan con un límite menor que el uso actual, lo permite pero lo marca en la respuesta                                                                                                                                                                                            |
| `admin_extend_trial(p_gym_id, p_until, p_reason)`                                                                                                                                      | superadmin, finanzas, soporte                                              |                                                                                                                                                                                                                                                                                                              |
| `admin_set_price_override(p_gym_id, p_price, p_reason)`                                                                                                                                | superadmin, finanzas                                                       | Precio especial (piloto, descuento)                                                                                                                                                                                                                                                                          |
| `admin_issue_saas_invoice(p_gym_id, p_period_start, p_period_end, p_due_date, p_amount default null)`                                                                                  | superadmin, finanzas                                                       | `amount` por defecto = override o precio del plan                                                                                                                                                                                                                                                            |
| `admin_register_saas_payment(p_invoice_id, p_amount, p_method, p_paid_at, p_reference, p_idempotency_key)`                                                                             | superadmin, finanzas                                                       | Idempotente                                                                                                                                                                                                                                                                                                  |
| `admin_void_saas_invoice(p_invoice_id, p_reason)`                                                                                                                                      | superadmin, finanzas                                                       |                                                                                                                                                                                                                                                                                                              |
| `admin_set_arca_cae(p_invoice_id, p_cae)`                                                                                                                                              | superadmin, finanzas                                                       | Comprobante fiscal                                                                                                                                                                                                                                                                                           |
| `admin_search_user(p_email text, p_phone_hmac text)`                                                                                                                                   | superadmin, soporte                                                        | Uno de los dos, búsqueda **exacta** · `user_id`, nombre, email enmascarado, `phone_hint`, fecha de alta, gimnasios vinculados (nombres) y roles de staff                                                                                                                                                     |
| `admin_open_access_grant(p_gym_id, p_target_user_id, p_data_scope, p_reason, p_minutes int default 60)`                                                                                | superadmin                                                                 | `minutes` ≤ 60 · mientras haya un solo superadmin, se autoaprueba (`approved_by = uno mismo`) · avisa a los dueños del gimnasio y/o al usuario (`support_access.v1`)                                                                                                                                         |
| `admin_close_access_grant(p_grant_id)`                                                                                                                                                 | el que lo abrió o un superadmin                                            |                                                                                                                                                                                                                                                                                                              |
| `admin_reveal_user_phone(p_grant_id, p_user_id)`                                                                                                                                       | superadmin con acceso vigente de alcance `contact` que cubre a ese usuario | Devuelve el cifrado; la Admin lo descifra en `src/server/privileged/break-glass.ts` · auditoría                                                                                                                                                                                                              |
| `admin_add_support_note(p_gym_id, p_user_id, p_body_encrypted)` / `admin_list_support_notes(...)`                                                                                      | superadmin, soporte                                                        | Notas cifradas                                                                                                                                                                                                                                                                                               |
| `admin_audit_search(p_gym_id, p_actor_id, p_action, p_from, p_to, p_limit)`                                                                                                            | superadmin                                                                 |                                                                                                                                                                                                                                                                                                              |
| `admin_job_runs(p_limit)` / `admin_delivery_stats()`                                                                                                                                   | superadmin, soporte                                                        | Operación                                                                                                                                                                                                                                                                                                    |
| `admin_list_platform_staff()` / `admin_set_platform_staff(p_user_id, p_role, p_active, p_reason)`                                                                                      | superadmin                                                                 | No se puede desactivar al último superadmin                                                                                                                                                                                                                                                                  |
| `admin_set_early_access(p_gym_id, p_enabled, p_reason)` / `admin_roadmap_results(p_quarter default null)` | superadmin, soporte | Grupo beta de un gimnasio (la Admin pide además el código TOTP) / votos por opción del trimestre (null = el actual en hora de Buenos Aires): solo conteos, nunca qué gimnasio votó |
| `admin_set_feature_beta(p_feature, p_beta, p_reason)` / `admin_save_roadmap_option(p_id, p_title, p_description, p_active, p_reason)` | superadmin | Pone o saca una función del beta (republica la landing) / crea (`p_id` null) o edita una opción; más de 8 activas da `ROADMAP_FULL` (lock advisory) |
| `admin_set_plan_feature(p_plan_code, p_feature, p_enabled, p_reason)` / `admin_update_saas_plan(p_code, p_max_active_members, p_max_staff, p_max_branches, p_max_csv_exports_per_day, p_monthly_price, p_reason)` | superadmin                                                                 | Para cargar las funciones y límites que defina el dueño de producto (`p_feature` tiene que estar en `saas_features`)                                                                                                                                                                                                                                          |

**"Ver como" queda fuera del piloto:** mostraría los cobros del gimnasio, y la decisión del 05/11/2026 es que la Admin no los ve. Se resuelve después con una vista sin montos.

### 5.11 Promociones, fin de prueba y solo lectura por exceso (Fase 2 · `20261122000001`)

- **Tablas:** `promo_codes` (RLS sin políticas: los códigos son secretos; la Admin los lee por RPC) y `promo_redemptions` (el dueño ve los suyos). `gym_saas_subscriptions` suma `discount_percent` + `discount_from` + `discount_until` (van juntos; primer y último día inclusive: N meses = N facturas) y `over_limit_since`. Un solo gimnasio Free por dueño (`private.free_slot_taken`): cuenta el que está en prueba (termina en Free) y lo respetan `create_gym` y `choose_saas_plan('free')`.
- **Bloqueo de escritura:** `private.gym_write_block(gym)` → `null` | `'suspended'` | `'over_limit'` (más socios activos que el plan, con `over_limit_since` de 7 días o más; se calcula en vivo). `assert_gym_writable` falla `GYM_NOT_WRITABLE` o `GYM_OVER_LIMIT`. `cancel_membership` usa `assert_gym_not_suspended`: en solo lectura por exceso se pueden dar de baja planes.
- **App (dueño con aal2):** `check_promo_code(p_code)` (cualquier sesión, 30/h) · `redeem_promo_code(p_gym_id, p_code)` (10/h, contando los fallidos: los `PROMO_*` vuelven como `{error}` y no como excepción; `free_days` deja la suscripción en `trialing` del plan del código; `percent_off` fija el descuento) · `choose_saas_plan(p_gym_id, p_plan_code)` (10/día; `PLAN_TOO_SMALL` si socios activos, sedes activas o staff activo no entran; al cambiar de plan borra `price_override`) · `my_gym_access` suma `plan_name, max_active_members, trial_ends_on, over_limit_since, read_only_on, write_block, discount_percent, discount_until`.
- **Admin:** `admin_create_promo_code`, `admin_set_promo_code_active` (superadmin, finanzas) · `admin_list_promo_codes`, `admin_promo_redemptions`, `admin_signup_funnel(p_days)` (todos). `admin_issue_saas_invoice` descuenta el % si el período empieza dentro del descuento; `admin_overview` descuenta el MRR y suma `gyms_trialing`, `gyms_read_only_over_limit`, `gyms_in_over_limit_grace`; `admin_gym_detail` suma `discount_percent, discount_until, over_limit_since, write_block, promos`; `admin_extend_trial` solo con la prueba en curso (`NOT_IN_TRIAL`); `admin_change_gym_plan` sobre un gimnasio en prueba la termina (`active`). En solo lectura por exceso también andan `archive_gym_member` y desactivar una sede (`update_branch` sin otros cambios).
- **Tarea diaria** `private.job_saas_lifecycle()` (cron `gymbros-saas-lifecycle`, 03:20 UTC, en `20261122000002_fin_de_prueba_cron_storage.sql`): prueba vencida → plan Gratis (`trial_ended.v1`); prueba que vence en 3 días → `trial_ending.v1`; exceso → marca `over_limit_since` y avisa `plan_over_limit.v1`; si ya no se pasa, lo limpia.

- **Segundo factor con gracia (`20261122000004`, decisión del 13/11/2026):** `private.staff_mfa_ok(gym)` = aal2, o sin factor verificado (`private.user_has_verified_mfa()`) y dentro de los 14 días de su fila de `gym_staff`; lo usan `has_gym_role` (y con él todas las políticas) y `assert_gym_role`. `create_gym` acepta aal1 si no tiene factor. `my_workspaces` suma `has_mfa` y, por gimnasio, `mfa_required_from` y `mfa_ok`. La Admin sigue con aal2 siempre.

---

## 6. Tests de base obligatorios (pgTAP, en `supabase/tests/`)

Portar **todos** los escenarios de `sql/prueba-rapida/test.mjs` a pgTAP y sumar uno por cada RPC nueva. Plantilla:

```sql
begin;
select plan(3);

-- usuarios de prueba (como postgres)
insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('11111111-1111-4111-8111-111111111111', 'a@test.com', now(), 'authenticated', 'authenticated');

-- actuar como un usuario con MFA
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","aal":"aal2","role":"authenticated"}', true);
set local role authenticated;

select lives_ok($$ select public.upsert_my_profile('Ana', true, 't1', 'p1') $$, 'perfil');
select throws_ok($$ select public.create_gym('X', 'x', 'Central') $$, 'P0001', 'INVALID_INPUT', 'slug demasiado corto');
select is((select count(*)::int from public.gym_members), 0, 'no ve socios ajenos');

select * from finish();
rollback;
```

Tests **que no pueden faltar** (también están en `06_PRUEBAS_Y_ACEPTACION.md`):

1. Staff del gimnasio A no lee ni escribe nada del gimnasio B (cada tabla y cada RPC).
2. Un socio solo ve sus fichas, cuotas, pagos y check-ins.
3. Staff sin `aal2` no ve nada del gimnasio pasados los 14 días de gracia (o si ya activó un factor).
4. `authenticated` no puede hacer insert, update ni delete directo en ninguna tabla.
5. `authenticated` no puede ejecutar `svc_*` ni `private.job_*`.
6. Pagos: idempotencia, FIFO, anulación, saldo a favor e inmutabilidad.
7. Límite del plan SaaS con altas concurrentes (dos transacciones).
8. Ninguna función `admin_*` menciona tablas del dinero de los socios (consulta sobre `pg_proc.prosrc`).
9. Todas las tablas de `public` tienen RLS; todas las `security definer` tienen `search_path` fijo.
