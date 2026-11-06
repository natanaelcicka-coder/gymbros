# Plan de la fase F1 (T10–T23)

> F0 cerrado en el commit `953df61`. Este plan es el "plan corto" que pide `01_PROMPTS_DEEPSEEK.md` §2 antes de tocar archivos.
> Orden: T10 → T19, después T20–T23. Una tarea = un commit.

## Decisiones que se repiten en todas las tareas

- **Rutas**: grupos `(public)` (`/`, `/login`, `/signup`, `/forgot-password`, `/legal/*`), `(athlete)`
  (`/inicio`, `/g/[slug]`, `/cuotas`, `/avisos`, `/perfil`, `/i/[token]`, `/j/[token]`, `/c/[token]`),
  `(business)/panel` (`/panel`, `/panel/nuevo`, `/panel/[slug]/…`), más `onboarding/`, `seguridad/mfa/`,
  `equipo/aceptar/[token]/` y `auth/`.
- **Server Actions** en `src/server/actions/<modulo>.ts`; el esquema Zod va en
  `packages/core/src/schemas/<modulo>.ts` y se comparte con el formulario.
  Patrón: `safeParse` → `createClient()` → `rpc(...)` → `toUserError(error).message`.
- **Sin lógica de negocio en JS**: montos, saldos y emisión de cuotas los hace Postgres.
- **Nada de `.insert()/.update()/.delete()`** desde la app: si falta una escritura, se escribe la RPC en
  una migración nueva `supabase/migrations/2026…_rpc_<modulo>.sql` que termina con `call private.apply_grants();`.
- Después de cada migración: `pnpm db:check`, `pnpm db:types:local` y el archivo de tipos commiteado.
- **Componentes de UI**: se suman a `packages/ui` solo cuando la tarea los usa (form, dialog, select, tabs,
  sonner). Nada de shadcn "por las dudas".
- **`next` seguro**: un helper puro `safeNextPath()` en `packages/core` (solo rutas internas) con test, usado por
  login, confirm y callback.

## Tareas

| Tarea | Archivos principales | Base de datos | Tests | Riesgo a cuidar |
|---|---|---|---|---|
| **T10** Login y registro | `(public)/login`, `/signup`, `/forgot-password`, `auth/{callback,confirm,reset}/route.ts`, `actions/auth.ts`, `schemas/auth.ts` | — | unit de `safeNextPath` y del esquema | mensajes genéricos; `next=https://…` debe caer en `/inicio` |
| **T11** Onboarding | `onboarding/page.tsx` + `actions/profile.ts` | `upsert_my_profile`, `set_my_phone` (ya existen) | unit del esquema de teléfono | en la base solo cifrado + HMAC + últimos 4; el redirect siempre pasa por `my_workspaces()` |
| **T12** MFA | `seguridad/mfa/page.tsx`, `actions/mfa.ts`, `/perfil` (quitar factor) | — | manual + E2E en T51 | staff sin `aal2` no ve el panel; las RPC ya devuelven `MFA_REQUIRED` |
| **T13** Gimnasio y layout | `/panel`, `/panel/nuevo`, `(business)/panel/[slug]/layout.tsx`, selector | `create_gym` (existe) | — | `SLUG_TAKEN` y `FREE_PLAN_ALREADY_USED` con su mensaje |
| **T14** Configuración | `panel/[slug]/configuracion` (4 pestañas) | migración `…_rpc_gimnasio.sql`: `update_gym`, `update_gym_settings`, `create_branch`, `update_branch` | pgTAP: roles y rangos | la recepción no ve la pantalla; rangos validados en la RPC |
| **T15** Equipo | `panel/[slug]/equipo`, `equipo/aceptar/[token]` | `…_rpc_equipo.sql`: `invite_staff`, `accept_staff_invite`, `revoke_staff_invite`, `change_staff_role`, `revoke_staff` | pgTAP: `EMAIL_MISMATCH`, `LAST_OWNER` | sin `RESEND_API_KEY` se loguea **el link**, nunca el email |
| **T16** Socios | `panel/[slug]/socios` (lista), `socios/nuevo`, `socios/[id]` | `…_rpc_socios.sql`: `search_gym_members`, `get_gym_member`, `update_gym_member_name`, `set_gym_member_phone`, `set_gym_member_email`, `archive/unarchive_gym_member` | pgTAP: duplicado concurrente; entrenador no ve cuotas; `reveal` auditado | aislamiento entre gimnasios en cada RPC |
| **T17** Invitaciones | `i/[token]`, `j/[token]`, `panel/[slug]/solicitudes` | `…_rpc_invitaciones.sql`: `create_join_link`, `preview_join_link`, `request_join`, `resolve_join_request` | pgTAP: token de un solo uso, `ALREADY_LINKED` | el QR no puede filtrar datos de otro gimnasio |
| **T18** Importación CSV | `panel/[slug]/socios/importar` (4 pasos) | `…_member_imports.sql`: tabla + `import_members_preview`, `import_members_commit` | pgTAP: confirmar dos veces no duplica | parseo y cifrado **en el servidor**; límite de 2 MB / 2000 filas |
| **T19** Perfil | `(athlete)/perfil`, push + preferencias | `set_notification_preferences`, `save_push_subscription`, `verify_member_phone_in_person` | manual | explicación de iOS; `PHONE_TAKEN` |
| **T20–T23** Admin | `apps/admin/src/app/{login,mfa,gimnasios,auditoria,equipo}`, layout con 404 | solo `admin_*` (ya existen) | pgTAP de todas las `admin_*` | sin `platform_role` o sin `aal2` → 404; cada lectura auditada |

## Lo que no entra en F1

- Sentry (T05 pendiente): se configura cuando haya DSN (H-10).
- pgTAP completo: hoy corre en CI y en `tools/db/check.mjs`; falta Docker local (H-02) para `supabase test db`.
