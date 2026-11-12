# Revisión de seguridad pre-piloto (T52)

> Fecha: 6/11/2026 · Alcance: monorepo completo (`apps/app`, `apps/admin`, migraciones, CI).
> Lo que no se pudo verificar sin infraestructura está marcado como **pendiente**.

## Cómo se verificó

- `pnpm audit --prod` (dependencias de runtime).
- Revisión del código de `proxy.ts` (CSP, sesión), `next.config.ts` (encabezados), clientes de Supabase (cookies) y `public/sw.js`.
- Búsqueda de `console.*` en las dos apps (datos personales en logs).
- Búsqueda de `private.rate_limit(` en las migraciones.
- `tools/db/check.mjs` (278 escenarios) y `supabase/tests/00_guardias.test.sql` (16 aserciones pgTAP) para acceso cruzado y RLS.
- Lectura de `.github/workflows/ci.yml` (gitleaks, pgTAP, build).

## Checklist

| Punto                                                         | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Encabezados y CSP en producción, sin `unsafe-eval`            | ✅ `next.config.ts` manda HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy` y `Permissions-Policy`. La CSP sale de `proxy.ts` con nonce y `strict-dynamic`; `unsafe-eval` **solo** en desarrollo. `style-src` necesita `'unsafe-inline'` (estilos inline de los componentes).                                                                                                                                                    |
| Tests de acceso cruzado de todas las tablas y RPC             | ✅ 278 escenarios en PGlite (cada RPC tiene su caso `FORBIDDEN` y cruzado entre gimnasios) + 16 aserciones pgTAP de guardias, incluida "toda tabla de `public` tiene RLS activa". La corrida contra Supabase local (`supabase test db`) sigue **pendiente de Docker** (H-02).                                                                                                                                                                                      |
| `pnpm audit --prod` sin altas ni críticas                     | ✅ 1 aviso **moderado**: `minimatch` (<11.0.1) por la cadena `eslint-config-next → eslint-plugin-import` (solo build/lint, no se ejecuta en runtime). Sin altas ni críticas. CI ahora corta con `--audit-level=high`.                                                                                                                                                                                                                                              |
| Gitleaks sobre todo el historial                              | ⚠️ Corre en CI (`gitleaks-action`, `fetch-depth: 0`) en cada push y PR. **Local no está instalado**, así que no se pudo repetir acá; el hook de `.githooks` avisa y deja pasar.                                                                                                                                                                                                                                                                                    |
| Rate limits: login, invitaciones, check-in y revelar contacto | ✅ Login: los de Supabase (`signInWithPassword`). Invitaciones: `invite_staff` 20/h, `accept_invite` 10/h, `preview_join` 30/h. Check-in: `issue_checkin_token` 10/min, `checkin_by_qr` 10/min. Revelar contacto: `reveal_member_contact` 60/h y `get_medical_file_path` (solo dueño). Sumados: `set_my_phone` 5/h, `create_gym` 3/día, búsqueda de socios 120/h, exportaciones 10/día.                                                                            |
| Ningún log con email, teléfono o nombre                       | ✅ Único `console.warn` en `api/internal/deliveries`: dos líneas con el `delivery.id` y el motivo. Nada de nombres, emails ni teléfonos. **Pendiente**: revisar Sentry cuando haya DSN (H-10).                                                                                                                                                                                                                                                                     |
| Mensajes de error genéricos                                   | ✅ `toUserError()` traduce códigos a mensajes en español; nunca se muestra el mensaje crudo de Postgres. En la Admin, los errores se mapean a un puñado de mensajes; en un caso se concatena el código (`P0001`), nunca el texto del motor.                                                                                                                                                                                                                        |
| Sesiones: cookies `HttpOnly`, `Secure`, `SameSite=Lax`        | ⚠️ `SameSite=Lax` ✅ y ahora `Secure` en producción ✅ (se agregó `cookieOptions` en los clientes de servidor, el del navegador y los dos `proxy.ts`). **En la Admin, `HttpOnly` ✅** (no tiene cliente de Supabase en el navegador). **En la app, `HttpOnly` queda en `false`**: el cliente del navegador de `@supabase/ssr` (MFA y suscripción push) lee la sesión de la cookie. Mitigación actual: CSP con nonce, sin scripts inline salvo los que next firma. Seguimiento: mover MFA y push a Server Actions permitiría poner `HttpOnly`.                |
| La Admin no es accesible por `*.vercel.app`                   | ✅ Doble capa: `apps/admin/src/proxy.ts` verifica el JWT de Cloudflare Access (`Cf-Access-Jwt-Assertion` contra el JWKS del equipo) y el layout exige rol de plataforma + `aal2`. ⚠️ Falta confirmar en el deploy que el dominio de Vercel tenga Access delante (configuración, no código).                                                                                                                                                                        |
| OWASP ASVS nivel 2 (V2, V3, V4, V5, V7, V8, V9)               | ✅ Cubierto en lo verificable: contraseñas y MFA por Supabase (V2), sesión con `getClaims()` y nunca `getSession()` para autorizar (V3), RLS + RPC `security definer` con `assert_gym_role` en cada escritura (V4), Zod en cada Server Action más validación en la RPC (V5), errores genéricos y logs sin datos (V7), cifrado por campo con AES-GCM y borrado por cascada (V8), HSTS y `Secure` (V9). **Pendiente**: la verificación con navegador y la de Sentry. |

## Hallazgos y acciones

1. **Cookies sin `Secure`** → corregido: `cookieOptions: { secure: NODE_ENV === 'production' }` en los cinco clientes.
2. **`HttpOnly` en `false`** → decisión documentada arriba; el arreglo real es mover las dos llamadas del navegador (MFA y push) al servidor. Queda como deuda.
3. **`pnpm audit` en CI** → se agregó el paso con `--audit-level=high` para que un aviso alto o crítico corte el pipeline.
4. **Gitleaks local** → instalar la binary o correr `docker run zricethezav/gitleaks:latest detect --source . -v` antes de un release.
5. **Sentry** → cuando exista DSN (H-10) hay que confirmar que los `beforeSend` no manden datos personales (el proyecto no lo tiene instalado todavía).

## Pendiente para cerrar T52 de verdad

- Correr `pnpm audit`, gitleaks y el checklist de encabezados **contra el deploy real** (staging/producción).
- Revisar la configuración de Cloudflare Access del dominio de la Admin.
- Revisar las alertas configuradas en Sentry.
- Repetir `supabase test db` cuando haya Docker (H-02).
