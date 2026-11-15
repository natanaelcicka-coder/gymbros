# 02 · Arquitectura, stack y código base

> Versiones verificadas en npm el **06/11/2026**. Instalá **esas mayores**; el lockfile fija la versión exacta.
> El código de referencia de `codigo-referencia/` **pasó el chequeo de tipos** (`tsc --strict`) contra estas versiones. El módulo de cifrado pasó sus 9 tests. Las migraciones SQL pasaron 58 pruebas de escenario (`sql/prueba-rapida`).

---

## 1. Stack

| Capa        | Paquete                                                                                                          | Versión verificada       | Notas                                                                                               |
| ----------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------- |
| Runtime     | Node.js                                                                                                          | **24 LTS** (mínimo 20.9) | El mismo en local, CI y Vercel                                                                      |
| Gestor      | pnpm                                                                                                             | 10.x o superior          | `corepack enable` y `packageManager` en el `package.json` raíz                                      |
| Monorepo    | turbo                                                                                                            | 2.11.x                   | Archivo `turbo.json` con `tasks` (formato v2)                                                       |
| Framework   | next                                                                                                             | **16.4.x**               | App Router, Turbopack, **`proxy.ts`** (no `middleware.ts`)                                          |
| UI          | react / react-dom                                                                                                | 19.3.x                   |                                                                                                     |
| Lenguaje    | typescript                                                                                                       | **5.9.3**                | **No usar 7.x** (todavía no es seguro con Next)                                                     |
| Estilos     | tailwindcss + @tailwindcss/postcss                                                                               | 4.3.x                    | Sin `tailwind.config.js`: la configuración va en CSS (`@import "tailwindcss"; @theme {...}`)        |
| Componentes | shadcn (CLI)                                                                                                     | 4.x                      | Componentes copiados en `packages/ui`                                                               |
| Íconos      | lucide-react                                                                                                     | última                   |                                                                                                     |
| 3D          | three (+ @types/three)                                                                                           | **0.187.0**              | Aprobada por el dueño el 14/11/2026, solo para el visor 3D de Mi progreso, cargada con `next/dynamic`. El maniquí es un modelo de Blender (Human Base Meshes, CC0; decisión del dueño del 15/11/2026) generado con `tools/body-model` y servido del mismo origen desde `packages/core/src/body/assets` |
| Datos       | @supabase/supabase-js                                                                                            | 2.119.x                  |                                                                                                     |
| Sesión SSR  | @supabase/ssr                                                                                                    | 0.12.x                   | `setAll(cookies, headers)` recibe headers de caché                                                  |
| CLI de base | supabase (CLI)                                                                                                   | 3.x                      | Docker es obligatorio para `supabase start`                                                         |
| Validación  | zod                                                                                                              | 4.x                      |                                                                                                     |
| Formularios | react-hook-form + @hookform/resolvers                                                                            | 7.91.x / 7.x             |                                                                                                     |
| Teléfonos   | libphonenumber-js                                                                                                | 1.13.x                   | Importar desde `libphonenumber-js/max` (solo en el servidor)                                        |
| Fechas      | date-fns + @date-fns/tz                                                                                          | 4.x / 1.x                |                                                                                                     |
| QR          | qrcode                                                                                                           | 1.5.x                    | Genera el QR del check-in y de las invitaciones                                                     |
| CSV         | papaparse                                                                                                        | 5.7.x                    | Importación de planillas (solo CSV en la v1)                                                        |
| PDF         | @react-pdf/renderer                                                                                              | 4.9.x                    | Reportes en PDF, solo en el servidor. Aprobada por el dueño el 15/11/2026                           |
| Email       | resend                                                                                                           | 6.x                      | Soporta `idempotencyKey`                                                                            |
| Push        | web-push                                                                                                         | **4.x**                  | ESM con exports con nombre (`import { sendNotification } from 'web-push'`); sumar `@types/web-push` |
| JWT (Admin) | jose                                                                                                             | 6.x                      | Verificar el JWT de Cloudflare Access                                                               |
| Errores     | @sentry/nextjs                                                                                                   | 11.x                     | `dataCollection` todo apagado + `tunnelRoute: '/monitoring'`                                        |
| Tests       | vitest 5.x · @playwright/test 1.65.x · pgTAP (incluido en Supabase) · otpauth 9.x (solo E2E, para el código MFA) |                          |                                                                                                     |
| Calidad     | eslint 10.x (flat config) + eslint-config-next 16.4.x · prettier · gitleaks                                      |                          | `next lint` ya no existe: se usa `eslint` directo                                                   |

**No se instala nada más** sin preguntar (AGENTS.md §5). En particular: sin TanStack Query (Server Components + Server Actions alcanzan), sin librería de gráficos (llega en la v1.2), sin Serwist (el service worker de la v1 es un archivo chico escrito a mano) y sin librerías de estado global.

---

## 2. Plantillas de base (de los links que pasó el dueño)

| Plantilla                                                 | Uso                                                                               | Cómo                                                                                                                                                                                                                                                        |
| --------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Turborepo & Next.js Starter** (Vercel)                  | Esqueleto del monorepo                                                            | `pnpm dlx create-turbo@latest gymbros --package-manager pnpm`. Después se borran `apps/docs` y `apps/web`, y se crean `apps/app` y `apps/admin` con `create-next-app`.                                                                                      |
| **Supabase Starter** (`create-next-app -e with-supabase`) | **Solo como referencia** de las rutas de auth (`/auth/confirm`, `/auth/callback`) | No se copia entero. El código base de sesión es el de §5.                                                                                                                                                                                                   |
| **shadcn/ui**                                             | Componentes                                                                       | `pnpm dlx shadcn@latest init` dentro de `packages/ui`.                                                                                                                                                                                                      |
| Template PWA verde oscuro (si se compra)                  | Solo referencia visual de las pantallas del deportista                            | Va en `vendor/template-pwa/`, fuera del build. Se copian componentes visuales **después de revisarlos**. **No** se copian su auth, sus datos de demo, el Food Scanner ni Chart.js. Antes, el dueño confirma que la licencia permite usarlo en un SaaS pago. |

Descartadas: los starters con Stripe, Paddle, Auth0, Clerk o NextAuth, porque chocan con Supabase Auth y con "sin cobros en la app".

---

## 3. Estructura del repositorio

```
gymbros/
├── AGENTS.md                         ← reglas del agente (copiar de implementacion-v1/)
├── package.json                      ← scripts raíz, "packageManager": "pnpm@<versión>"
├── pnpm-workspace.yaml               ← packages: ["apps/*", "packages/*"]
├── turbo.json
├── .github/workflows/ci.yml
├── .gitleaks.toml
├── supabase/                         ← el CLI espera esta carpeta en la raíz
│   ├── config.toml
│   ├── migrations/                   ← 0001…0009 de implementacion-v1/sql + las nuevas
│   ├── seed.sql
│   └── tests/                        ← pgTAP: *.test.sql
├── apps/
│   ├── app/                          ← GymBrOS App (deportista + panel del gimnasio)
│   │   ├── public/ (sw.js, icons/)
│   │   ├── next.config.ts
│   │   └── src/
│   │       ├── proxy.ts
│   │       ├── app/
│   │       │   ├── (public)/         ← /, /login, /signup, /forgot-password, /legal/*
│   │       │   ├── auth/             ← /auth/callback, /auth/confirm, /auth/reset
│   │       │   ├── (athlete)/        ← /inicio, /g/[slug], /cuotas, /avisos, /perfil, /i/[token], /j/[token], /c/[token]
│   │       │   ├── (business)/panel/ ← /panel, /panel/nuevo, /panel/[slug]/...
│   │       │   ├── onboarding/, seguridad/mfa/, equipo/aceptar/[token]/
│   │       │   ├── api/internal/deliveries/route.ts
│   │       │   └── manifest.ts
│   │       ├── lib/ (supabase/, errors.ts, format.ts)
│   │       ├── server/
│   │       │   ├── actions/          ← Server Actions por módulo (members.ts, payments.ts…)
│   │       │   └── privileged/       ← ÚNICO lugar con la secret key
│   │       └── components/
│   └── admin/                        ← GymBrOS Admin (misma estructura, sin (athlete)/(business))
└── packages/
    ├── core/      ← esquemas Zod, reglas puras (formatos, semáforo para UI), plantillas de avisos
    ├── crypto/    ← cifrado por campo e índice ciego (SOLO servidor)
    ├── db/        ← tipos generados (database.types.ts) + export type Database
    ├── ui/        ← shadcn/ui + tokens de diseño
    └── config/    ← eslint, tsconfig base, prettier
```

### Reglas de ESLint obligatorias (`packages/config`)

```js
// fragmento de eslint.config.mjs compartido
{
  rules: {
    'no-restricted-imports': ['error', {
      patterns: [
        { group: ['**/server/privileged/**'], message: 'Solo src/server/privileged y src/app/api/internal pueden usar la secret key.' },
        { group: ['drizzle-orm', 'prisma', '@prisma/*', 'pg', 'postgres'], message: 'Prohibido: saltea el RLS (AGENTS.md §6).' },
      ],
    }],
  },
},
// excepción: los archivos de src/server/privileged/** y src/app/api/internal/** desactivan la primera regla
```

Además, `packages/crypto` y todo `src/server/**` empiezan con `import 'server-only';`. Si un Client Component los importa, el build falla.

---

## 4. Variables de entorno

Archivo `.env.example` en cada app (sin valores reales). Las de servidor se cargan en Vercel como **Sensitive**, con valores **distintos por entorno** (local, staging y producción).

### apps/app

| Variable                                              | Dónde        | Qué es                                                                                                                                  |
| ----------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`                                 | cliente      | `https://app.<dominio>` (en local, `http://localhost:3000`)                                                                             |
| `NEXT_PUBLIC_SITE_URL`                                | cliente      | Solo en producción: `https://www.<dominio>`. Ahí se sirven la portada y lo legal; el resto redirige a la app. Vacía en local y previews |
| `COMING_SOON`                                         | servidor     | `1` solo en Production hasta el lanzamiento: la portada muestra "Muy pronto". Para abrir: borrarla y volver a publicar                  |
| `NEXT_PUBLIC_SUPABASE_URL`                            | cliente      | URL del proyecto                                                                                                                        |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`                | cliente      | `sb_publishable_…`                                                                                                                      |
| `SUPABASE_SECRET_KEY`                                 | **servidor** | `sb_secret_…` (salta el RLS)                                                                                                            |
| `FIELD_ENC_KEYS`                                      | **servidor** | JSON `{"k2026a":"<base64 32 bytes>"}`                                                                                                   |
| `FIELD_ENC_ACTIVE_KEY`                                | **servidor** | `k2026a`                                                                                                                                |
| `BLIND_INDEX_KEY`                                     | **servidor** | base64 de 32 bytes, distinta de las anteriores                                                                                          |
| `CRON_SECRET`                                         | **servidor** | El mismo valor que el secreto `cron_secret` del Vault de Supabase                                                                       |
| `RESEND_API_KEY`                                      | **servidor** |                                                                                                                                         |
| `EMAIL_FROM`                                          | servidor     | `GymBrOS <avisos@<dominio>>`                                                                                                            |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`                        | cliente      | Clave pública de Web Push                                                                                                               |
| `VAPID_PRIVATE_KEY`                                   | **servidor** |                                                                                                                                         |
| `VAPID_SUBJECT`                                       | servidor     | `mailto:soporte@<dominio>`                                                                                                              |
| `NEXT_PUBLIC_SENTRY_DSN`                              | cliente      | El DSN no es secreto. Sin él, Sentry queda apagado                                                                                      |
| `SENTRY_AUTH_TOKEN` / `SENTRY_ORG` / `SENTRY_PROJECT` | **build**    | Opcionales: suben los source maps a Sentry y los borran del deploy                                                                      |
| `TERMS_VERSION` / `PRIVACY_VERSION`                   | servidor     | Por ejemplo `2026-11-01`; se guarda qué versión aceptó cada persona                                                                     |

### apps/admin

Las mismas de Supabase y Sentry, más:

| Variable                                                    | Qué es                                                                                                                                                       |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_ADMIN_URL`                                     | `https://admin.<dominio>`                                                                                                                                    |
| `CF_ACCESS_TEAM_DOMAIN`                                     | `https://<equipo>.cloudflareaccess.com`                                                                                                                      |
| `CF_ACCESS_AUD`                                             | Application Audience (AUD) Tag de la app de Access                                                                                                           |
| `FIELD_ENC_KEYS`, `FIELD_ENC_ACTIVE_KEY`, `BLIND_INDEX_KEY` | Solo para buscar por teléfono (índice ciego), notas de soporte y el acceso de emergencia. Se usan **únicamente** en `src/server/privileged/**`.              |
| `ADMIN_DEV_BYPASS_ACCESS`                                   | `1` **solo en local**. Nunca en Vercel.                                                                                                                      |
| `NEXT_PUBLIC_APP_URL`                                       | La misma URL de la app de socios; no es secreta (lleva `NEXT_PUBLIC_`). En la Admin la lee `src/server/app-ping.ts` para ver en `/estado` si la app responde |
| `SENTRY_API_TOKEN`                                          | **Servidor.** Token de solo lectura de Sentry (`org:read`, `project:read`, `event:read`) para `/estado`. Sin él, la pantalla dice cómo conectarlo            |
| `SENTRY_ORG`                                                | Además de servir al build, `/estado` la usa para leer la API de Sentry. Si falta, `gymbros-mw`                                                               |

**La Admin no tiene** `SUPABASE_SECRET_KEY`: lee todo por funciones `admin_*` con la sesión del miembro del equipo.

---

## 5. Código base (copiar tal cual desde `codigo-referencia/`)

| Archivo de referencia                                    | Destino | Qué hace                                                 |
| -------------------------------------------------------- | ------- | -------------------------------------------------------- |
| `apps/app/src/lib/supabase/server.ts`                    | igual   | Cliente con la sesión del usuario + `getClaims()`        |
| `apps/app/src/lib/supabase/client.ts`                    | igual   | Cliente del navegador (uso mínimo)                       |
| `apps/app/src/server/privileged/supabase-secret.ts`      | igual   | Cliente con la secret key (solo worker)                  |
| `apps/app/src/proxy.ts`                                  | igual   | Sesión + CSP con nonce + login obligatorio               |
| `apps/app/src/lib/errors.ts`                             | igual   | Código de error → mensaje en español                     |
| `apps/app/src/app/api/internal/deliveries/route.ts`      | igual   | Worker de email y push                                   |
| `apps/app/src/app/manifest.ts` + `apps/app/public/sw.js` | igual   | PWA instalable + push (sin caché de datos)               |
| `apps/app/next.config.ts`                                | igual   | Encabezados de seguridad                                 |
| `apps/admin/src/proxy.ts`                                | igual   | Verificación del JWT de Cloudflare Access + sesión + MFA |
| `packages/crypto/src/index.ts` + `index.test.ts`         | igual   | Cifrado, índice ciego, normalización de teléfono y email |
| `packages/core/src/notifications/index.ts`               | igual   | Plantillas de email                                      |

### 5.1 Cómo llama la app a una RPC (patrón de Server Action)

```ts
// apps/app/src/server/actions/payments.ts
'use server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';

const RegisterPayment = z.object({
  gymId: z.uuid(),
  gymMemberId: z.uuid(),
  amount: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/), // ya normalizado: "15000.50"
  method: z.enum(['cash', 'transfer', 'mercadopago_gym', 'card', 'other']),
  paidAt: z.iso.datetime({ offset: true }),
  idempotencyKey: z.uuid(), // lo genera el formulario al abrirse
  reference: z.string().max(120).optional(),
  notes: z.string().max(500).optional(),
});

export async function registerPayment(input: unknown) {
  const parsed = RegisterPayment.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: 'Revisá los datos ingresados.' };
  const v = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('register_payment', {
    p_gym_id: v.gymId,
    p_gym_member_id: v.gymMemberId,
    p_amount: v.amount as unknown as number,
    p_method: v.method,
    p_paid_at: v.paidAt,
    p_idempotency_key: v.idempotencyKey,
    p_reference: v.reference ?? null,
    p_notes: v.notes ?? null,
  });
  if (error) return { ok: false as const, error: toUserError(error).message };

  revalidatePath(`/panel`, 'layout');
  return { ok: true as const, paymentId: data };
}
```

> El monto viaja como string para no perder precisión. PostgREST lo convierte a `numeric`. El `as unknown as number` es porque los tipos generados dicen `number`.

### 5.2 Teléfonos y emails: siempre por `@gymbros/crypto`

```ts
import { protectPhone, protectEmail } from '@gymbros/crypto';
const phone = protectPhone(input.phone); // { encrypted, hmac, hint } → lanza INVALID_PHONE si no es válido
await supabase.rpc('create_gym_member', {
  p_gym_id,
  p_display_name,
  p_phone_encrypted: phone.encrypted,
  p_phone_hmac: phone.hmac,
  p_phone_hint: phone.hint,
  p_email_encrypted: email?.encrypted ?? null,
  p_email_hmac: email?.hmac ?? null,
  p_email_hint: email?.hint ?? null,
});
```

Para **buscar** por teléfono: `blindIndex(normalizePhone(q).indexKey)` y se compara con `phone_hmac`. En Argentina, el índice ciego se calcula **sin el 9 de celular**, así "+54 9 11…", "11 15…" y "+54 11…" se reconocen como el mismo número.

### 5.3 Auth: rutas y configuración

- **Email y contraseña:** `signUp` con `emailRedirectTo = ${APP_URL}/auth/confirm`. Contraseña de 10 caracteres como mínimo.
- **`/auth/confirm`** (Route Handler): valida con Zod `type` (lista cerrada: signup, recovery, email) y la forma de `token_hash`, y llama a `supabase.auth.verifyOtp({ type, token_hash })`. Si es un alta y `confirmation_sent_at` es más de 5 segundos posterior a `created_at` (hubo un segundo registro o un reenvío), anula la contraseña guardada y redirige a `/auth/reset?next=…` para que la elija quien abrió el link; una recuperación va siempre a `/auth/reset`; el resto sigue a `next` (validado) o al inicio. Las plantillas de email de Supabase tienen que apuntar a `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` (tarea humana).
- **Google:** `signInWithOAuth({ provider: 'google', options: { redirectTo: ${APP_URL}/auth/callback?next=… } })`. **`/auth/callback`** llama a `exchangeCodeForSession(code)`.
- **Recuperar contraseña:** `resetPasswordForEmail(email, { redirectTo: ${APP_URL}/auth/confirm?next=<next interno o /auth/reset> })`. El mensaje es siempre el mismo: "Si el email existe, te mandamos un link".
- **MFA (TOTP):** en `/seguridad/mfa`:
  1. `supabase.auth.mfa.enroll({ factorType: 'totp' })` → mostrar `totp.qr_code` y el secreto;
  2. `mfa.challenge({ factorId })`;
  3. `mfa.verify({ factorId, challengeId, code })` → la sesión pasa a `aal2`;
  4. en cada login de staff, si `mfa.getAuthenticatorAssuranceLevel()` da `nextLevel = aal2` y `currentLevel = aal1`, se pide el código.
- **Llaves de acceso (passkeys, WebAuthn de Supabase Auth):** otra forma de **entrar**, además de la contraseña y de Google. Reemplazan a la contraseña, **nunca al segundo factor**: la sesión queda en `aal1` (amr `passkey`), así que el staff con MFA y toda la Admin siguen pasando por el código. No cambia ninguna regla de `aal2`.
  - **App:** en `/login`, `supabase.auth.signInWithPasskey()` en el navegador. En `/perfil` se listan (`auth.passkey.list()`, en el servidor), se agregan (`auth.registerPasskey()` y después `auth.passkey.update({ passkeyId, friendlyName })`) y se quitan (`auth.passkey.delete({ passkeyId })`). Con un factor MFA verificado, Auth exige `aal2` para agregar o quitar (`insufficient_aal`). Los errores pasan por `passkeyError()` de `src/lib/errors.ts`.
  - **Admin:** sigue sin cliente de Supabase en el navegador. `POST /auth/passkey/start` (`auth.passkey.startAuthentication()` → `{ challengeId, options }`) y `POST /auth/passkey/verify` (`Origin` propio, JSON de hasta 16 KB, `passkeyVerifySchema`, bit de verificación del usuario en `authenticatorData` y `auth.passkey.verifyAuthentication()`), que deja la sesión en la cookie HttpOnly; después el proxy manda a `/mfa`. En `/configuracion` cada persona del equipo lista (`auth.passkey.list()`, en el servidor), agrega y quita las llaves de su cuenta con las Server Actions de `src/server/actions/passkeys.ts`, que usan la API de dos pasos: `startPasskeyAction` (pide un código TOTP nuevo con `verifyTotp`, nunca una llave, y recién ahí `auth.passkey.startRegistration()`), la ceremonia en el navegador (`navigator.credentials.create()` con `residentKey` y `userVerification` en `required`), `finishPasskeyAction` (`passkeyRegisterSchema`, `auth.passkey.verifyRegistration()` y `auth.passkey.update()` para el nombre) y `removePasskeyAction` (`auth.passkey.delete()`, sin código). Cada acción vuelve a exigir equipo de GymBrOS + `aal2` con `requirePlatformStaff()`; los errores de Auth pasan por `toAuthError()` de `src/lib/errors.ts`.
  - **Cuenta propia en la Admin (`/configuracion`):** quien entra solo por la Admin no tiene perfil en la App, así que su cuenta se maneja ahí. El email sale de `auth.getClaims()` y la fecha del segundo factor de `auth.mfa.listFactors()`, los dos en el servidor; el factor no se quita ni se cambia desde la pantalla. `src/server/actions/account.ts`: `changePasswordAction` (`changePasswordSchema` de `packages/core`, un código TOTP nuevo con `reauthenticate` y `auth.updateUser({ password })`; **no** quita las llaves) y `signOutEverywhereAction` (`auth.signOut({ scope: 'global' })` y a `/login`). Las dos exigen `requirePlatformStaff()` y traducen los errores con `toAuthError()` (`same_password`, `weak_password`, `reauthentication_needed`, `over_request_rate_limit`).
  - **Confirmar con la llave en la Admin:** donde la Admin pide un código nuevo (acciones sobre un gimnasio, `/equipo`, `/emergencia` y la contraseña de `/configuracion`), la llave lo puede reemplazar. `reauthenticate(supabase, formData)` de `src/server/reauth.ts` acepta el campo `codigo` o el campo oculto `llave`. La llave sale de `<PasskeyConfirm />`: `startReauthPasskeyAction` (`requirePlatformStaff()` y `auth.passkey.startAuthentication()`), `navigator.credentials.get()` con `userVerification: 'required'` y el envío del mismo formulario. En el servidor: `passkeyVerifySchema`, hasta 16 KB, bit de verificación del usuario y `auth.passkey.verifyAuthentication()` **con un cliente aparte sin cookies**, porque Auth solo verifica una llave abriendo una sesión `aal1` y eso no puede pisar la `aal2` de la cookie. Si el usuario de esa sesión no es el de `getClaims()`, se rechaza. La sesión de prueba se cierra enseguida (`signOut({ scope: 'local' })`). Es una confirmación, no un ingreso: la Admin sigue exigiendo `aal2` y el login con llave sigue pidiendo el código.
  - **Al agregar una llave** la base le avisa a la persona (`passkey_added.v1`, `03 §5.1`). **Al guardar una contraseña nueva en `/auth/reset`** se quitan todas las llaves de la cuenta.
  - **RP ID y orígenes** (Auth rechaza cualquier otro origen; App y Admin comparten el RP ID para que la misma llave sirva en las dos):

    | Entorno    | `rp_id`      | Orígenes                                                          | Dónde se configura                                              |
    | ---------- | ------------ | ----------------------------------------------------------------- | --------------------------------------------------------------- |
    | Local      | `localhost`  | `http://localhost:3000` y `http://localhost:3001`                 | `supabase/config.toml`: `[auth.passkey]` y `[auth.webauthn]`    |
    | Staging    | `gymbros.ar` | `https://staging.gymbros.ar` y `https://admin-staging.gymbros.ar` | Dashboard de Supabase, antes de publicar el código (`07`, H-20) |
    | Producción | `gymbros.ar` | `https://app.gymbros.ar` y `https://admin.gymbros.ar`             | Igual que staging                                               |

    **Cambiar el `rp_id` invalida todas las llaves ya creadas.** En local el origen es `localhost`, no `127.0.0.1` (WebAuthn no acepta una IP como RP ID), y después de tocar `config.toml` hay que reiniciar Supabase. `[auth.mfa.web_authn]` queda apagado: la llave no es un segundo factor.
- **Después del login:** se llama a `rpc('my_workspaces')` y se decide a dónde ir:
  - sin perfil → `/onboarding`;
  - staff sin `aal2` → `/seguridad/mfa`;
  - staff → `/panel`;
  - socio → `/inicio`;
  - nada de lo anterior → `/inicio` vacío con "Pedile a tu gimnasio el link o el QR".

### 5.4 PWA y push

- `manifest.ts` + `public/sw.js` (ya escritos). El service worker se registra en un Client Component del layout del deportista: `navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })`.
- **Activar avisos** (botón en `/perfil`, nunca automático):
  1. `Notification.requestPermission()`;
  2. `registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: <VAPID pública en Uint8Array> })`;
  3. Server Action → `rpc('save_push_subscription', …)` con `endpoint`, `keys.p256dh` y `keys.auth`.
- **iPhone:** el push funciona solo si el socio **instaló** la app ("Agregar a pantalla de inicio", iOS 16.4 o superior). Mostrar esa explicación en iOS cuando no está en modo `standalone`.
- **Check-in en iPhone:** al escanear el QR con la cámara se abre Safari, que no comparte la sesión con la PWA instalada. La primera vez el socio inicia sesión en Safari y desde ahí queda. `// atajo: escáner dentro de la app en la v1.1 si el piloto lo pide`.

### 5.5 Sentry

Las reglas viven en `packages/core/src/sentry.ts` y las usan las dos apps (`instrumentation.ts` e `instrumentation-client.ts`):

- `dataCollection` con todo apagado: en la v11 `sendDefaultPii` ya no existe y, sin esto, Sentry manda cookies, headers, cuerpos y variables locales.
- `beforeSend` deja del request solo la URL sin query y del usuario solo el `id` (UUID). `beforeBreadcrumb` borra los `console.*` y saca la query de las URLs. No se mandan logs ni trazas: solo errores.
- `tunnelRoute: '/monitoring'` en modo handler (`src/app/sentry-tunnel/route.ts`): el envío es al mismo dominio, así el CSP no abre terceros. En la Admin, `/monitoring` pasa por Cloudflare Access pero no exige sesión.
- Los errores que atrapan `error.tsx` y `global-error.tsx` van a Sentry; los del servidor, por `onRequestError`.
- Además, en sentry.io hay que dejar activado el scrubbing de datos sensibles (H-13).
- La pantalla `/estado` de la Admin lee issues y errores por hora con `SENTRY_API_TOKEN` (solo lectura: `org:read`, `project:read`, `event:read`; solo en `src/server/sentry-api.ts`). **No es** el `SENTRY_AUTH_TOKEN` de los source maps: ese tiene scope `org:ci` y no puede leer issues.

### 5.6 Tareas programadas y avisos

- **pg_cron** corre las funciones `private.job_*` (ver `sql/0009`), en hora UTC.
- Cada minuto, pg_cron llama por **pg_net** a `POST /api/internal/deliveries` con `Authorization: Bearer <CRON_SECRET>`. El worker toma hasta 50 avisos (`svc_claim_deliveries`), los envía y marca el resultado (`svc_complete_delivery`). Si falla, reintenta con espera creciente (hasta 5 intentos).
- Las colas de Supabase (pgmq) **no se usan en la v1**: la tabla `notification_deliveries` con `for update skip locked` cumple la misma función. `// atajo: pasar a pgmq o a un worker en Railway si superamos ~50.000 avisos por día`.

### 5.7 Entornos y despliegue

| Entorno    | Supabase                                | Vercel                 | Datos                        |
| ---------- | --------------------------------------- | ---------------------- | ---------------------------- |
| Local      | `supabase start` (Docker)               | `pnpm dev`             | `seed.sql` + datos de prueba |
| Staging    | Proyecto `gymbros-staging` en São Paulo | Preview (rama `staging`) | Ficticios                    |
| Producción | Proyecto `gymbros-prod` en São Paulo    | Production (tags `v*`) | Reales                       |

- Las migraciones llegan a staging/producción con `supabase db push` desde CI, **nunca a mano**.
- Vercel: proyectos separados `gymbros-app` y `gymbros-admin`, región de funciones `gru1`, Root Directory `apps/app` y `apps/admin`.
- La Admin en Vercel tiene **Deployment Protection** activada para las URLs `*.vercel.app` y solo se accede por `admin.<dominio>`, que pasa por Cloudflare Access.
- La Admin muestra el cartel "STAGING · entorno de prueba" (y "[STAGING] " en el título de la pestaña) cuando `NEXT_PUBLIC_VERCEL_ENV` es `preview`. Esa variable la define Vercel sola (`production` / `preview`): no se carga a mano ni va en `.env.example`. En local no existe: con `pnpm dev` el cartel dice "LOCAL · entorno de prueba". En producción nunca hay cartel.
