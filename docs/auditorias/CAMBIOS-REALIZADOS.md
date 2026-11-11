# Cambios realizados en la auditoría integral

Fecha: 11/11/2026. Rama: `feat/landing`. Los códigos (`P1-01`, `P2-03`, etc.) son los de `AUDITORIA-INTEGRAL.md`.

Etiquetas usadas: **Confirmado** / **Probable** / **Potencial** (riesgo) / **Recomendación** / **Corregido** / **Corregido en parte** / **Pendiente**.

"Corregido" quiere decir: el cambio está en el árbol de trabajo y pasaron lint, typecheck, tests y build. **No** quiere decir probado a mano en el navegador. Donde algo no se corrió, se dice.

---

## 1. Resumen

De 95 hallazgos únicos (7 P1, 26 P2, 62 P3; 0 P0; 1 descartado):

| Estado | Total | P1 | P2 | P3 |
|---|---|---|---|---|
| **Corregido** | 21 | 5 | 8 | 8 |
| **Corregido en parte** | 14 | 2 | 8 | 4 |
| **Pendiente** | 60 | 0 | 10 | 50 |

- **Nada está commiteado.** Todo quedó como cambios sin confirmar en el árbol de trabajo: 37 archivos modificados (381 líneas agregadas, 148 quitadas) y 19 archivos nuevos (código, configuración, tests y la migración), más esta carpeta de documentos.
- **La migración nueva se aplicó solo a la base local** (`supabase migration up` contra el Supabase de Docker). No se tocó staging ni producción. El CLI está enlazado al proyecto `gymbros-staging`, pero ningún comando se corrió contra el remoto.
- No se actualizó ninguna dependencia ni cambió el lockfile.
- De los 62 P3, 53 no pasaron por el verificador adversarial; los otros nueve son hallazgos que el verificador bajó desde P2 y sí están verificados. Los arreglos de P3 se apoyan en la evidencia del auditor y en el revisor de cada zona.
- Nada se probó a mano en navegador (375 px, 1280 px, teclado, consola). Lo único corrido en navegador son los 9 E2E de la sección 4, y no cubren la mayoría de los flujos corregidos.

---

## 2. Cambios por grupo

### 2.1 Base de datos

Archivos del grupo: `supabase/migrations/20261116000001_arreglos_auditoria_integral.sql` (nuevo), `tools/db/check.mjs`, `supabase/tests/01_aislamiento.test.sql`.

La migración es aditiva: redefine funciones con `create or replace` partiendo de la última definición vigente, sin cambiar firmas ni tipos de retorno (por eso `packages/db/src/database.types.ts` quedó igual). El revisor comparó cada redefinición contra la definición previa: la única diferencia en cada una es la línea del arreglo.

#### La migración, punto por punto

| # | Qué hace | Código | Problema que corrige | Test que lo cubre |
|---|---|---|---|---|
| 1 | Redefine `private.apply_grants()`: en el esquema `private`, el rol `authenticated` conserva EXECUTE solo sobre los 7 helpers que usan las políticas RLS y de Storage (`has_gym_role`, `is_gym_staff`, `is_linked_member`, `owns_gym_member`, `can_view_avatar`, `is_platform_superadmin`, `try_uuid`). Al resto se le revoca y queda para `service_role`. Además revoca a `PUBLIC` el propio procedimiento `apply_grants`. | P2-01 | Funciones `private.*` que escriben (por ejemplo `private.audit`) eran ejecutables por cualquier usuario autenticado. | `check.mjs`: ninguna función de `private` fuera de la lista es ejecutable por `authenticated`, y `private.audit` como usuario da "permission denied". pgTAP `01_aislamiento`: aserción nueva (plan 13 → 14). |
| 2 | Redefine `public.set_plan_price`: agrega el `return v_id` que faltaba, tope de monto (`> 9999999999.99` → `INVALID_INPUT`), `private.assert_price_date` y auditoría `plan.price_set` sin montos. | P2-03 | La función fallaba siempre (no tenía RETURN), no auditaba y no respetaba la ventana de emisión. | `check.mjs`: camino feliz devuelve uuid, queda fila en `audit_logs`, fecha dentro de la ventana → `PRICE_IN_LEAD_WINDOW`, monto enorme → `INVALID_INPUT`. Sin la migración el camino feliz revienta (bug reproducido). |
| 3 | Redefine `reveal_member_contact` (`p_kind is null or ...`), `set_my_phone` (`p_hmac is null or`, `p_hint is null or`), `preview_price_increase` y `schedule_price_increase` (`p_round_to := coalesce(p_round_to, 1)` antes de la cuenta). | P3-07 | Con `null` explícito, `not in` y `!~` dan NULL y la validación no cortaba; en los aumentos la cuenta daba `null`. | `check.mjs`: `reveal` con kind null → `INVALID_INPUT`; `set_my_phone` con nulos → `INVALID_INPUT`; `preview` y `schedule` con `round_to` null devuelven `new_amount` no nulo (el de `schedule` lo agregó el revisor). |
| 4 | Crea tres triggers `before truncate` (`audit_logs_no_truncate`, `saas_payments_no_truncate`, `gym_status_events_no_truncate`) que ejecutan `private.forbid_change()`. | P3-20 | Esas tablas de solo inserción se podían vaciar con TRUNCATE. | `check.mjs`: el truncate de cada una falla con `IMMUTABLE_ROW`. |
| 5 | Redefine `accept_member_invite`: el update de la ficha exige `status = 'active'`. | P3-09 | Una invitación pendiente seguía vinculando al usuario con una ficha ya archivada. | `check.mjs`: crear invitación, archivar la ficha, aceptar → `TOKEN_INVALID`. |
| 6 | Redefine `pause_membership`: `ALREADY_EXISTS` solo si hay una pausa vigente (`paused_from <= hoy` y `paused_until > hoy`). | P1-04 (parte de base) | Una pausa ya terminada bloqueaba programar la siguiente. | `check.mjs`: con pausa terminada se programa otra; con pausa en curso sigue `ALREADY_EXISTS`. |
| 7 | Redefine `change_staff_role` y `revoke_staff`: bloquean la fila del gimnasio (`for update`) antes de contar dueños. | P3-05 | Dos dueños que se revocaban a la vez podían dejar al gimnasio sin dueño. | **Sin test de concurrencia.** Los tests existentes de `LAST_OWNER` siguen pasando. Correcto por lectura del revisor. |
| — | `call private.apply_grants();` al final. | — | Aplica el punto 1 a todas las funciones. | — |

Verificación del conjunto: el revisor hizo una prueba de mutación (aplicar solo las secciones 1 y 2): fallan los 8 tests de las secciones 3 a 7, o sea que los tests nuevos no pasarían sin el arreglo.

#### Otros cambios del grupo

| Código | Cambio | Archivos | Test |
|---|---|---|---|
| P2-01 | `check.mjs` llamaba a `private.member_access_status` como `authenticated` en 3 lugares; ahora lo consulta como superusuario (la función no depende de quién llama). | `tools/db/check.mjs` | Los propios escenarios. |
| P3-55 | La guardia JS de "las `admin_*` no leen dinero de socios" usaba una regex con sintaxis de Postgres (`\m...\M`) que en JavaScript no matcheaba nada: nunca podía fallar. Se cambió por `/public\.(...)\b/i`. | `tools/db/check.mjs` | Regex probada con node + assert (4 casos). No se inyectó una `admin_*` mala para verla fallar de punta a punta; la guardia SQL del mismo archivo cubre la misma regla. |

### 2.2 Servidor de la app

| Código | Estado | Problema corregido y justificación | Archivos | Test |
|---|---|---|---|---|
| P1-01 | **Corregido** | El proxy mandaba al login al worker de avisos, así que no salía ningún email ni push. Se agregó `/api/internal/` a los prefijos públicos; el handler sigue validando `CRON_SECRET` con `timingSafeEqual` y devuelve 401. | `apps/app/src/proxy.ts`, `apps/app/src/proxy.test.ts` (nuevo) | `proxy.test.ts`: `/api/internal/deliveries` es pública; `/api`, `/api/internal`, `/api/internalx/...`, `/api/otra`, `/panel` e `/inicio` no. El 401 real por HTTP **no se probó**. |
| P1-02 | **Corregido en parte** | El staff con MFA no podía recuperar la contraseña. `/auth/reset` redirige a `/seguridad/mfa?next=/auth/reset` si la sesión está en aal1 y hay un factor verificado; `resetPassword` hace lo mismo ante `insufficient_aal`. | `apps/app/src/app/auth/reset/page.tsx`, `apps/app/src/server/actions/auth.ts` | Ninguno. Flujo no probado de punta a punta. |
| P2-12 | **Corregido en parte** | Llamadas externas sin timeout en el worker. Timeout de 10 s en web-push y en Resend, y corte del lote a los 45 s (comentario `atajo`). | `apps/app/src/app/api/internal/deliveries/route.ts` | Ninguno; solo typecheck. |
| P2-13 | **Corregido en parte** | El endpoint de push aceptaba cualquier URL https. Lista de hosts permitidos en el Zod de `savePushSubscriptionAction`. | `apps/app/src/server/actions/profile.ts` | Sin test en el repo. Regex probada a mano con node (4 aceptados, 6 rechazados). |
| P2-15 | **Corregido** | La rotación de claves no recifraba `gym_join_requests.phone_encrypted`. Se agregó a `TARGETS` y a la documentación. | `tools/keys/rotate.mts`, `docs/operacion/rotacion-claves.md` | Ninguno. El script **no se corrió** contra la base. |
| P2-16 | **Corregido en parte** | El simulacro de restore no probaba el descifrado. Nuevo modo `--verify`: descifra todo sin escribir, imprime `Verificados: N`, sale con 2 si falla alguna fila y con 1 si N es 0. El documento de restore ahora lo usa. | `tools/keys/rotate.mts`, `docs/operacion/backup-y-restore.md` | Ninguno. `--verify` **no se corrió** contra Supabase local. |
| P2-20 | **Corregido en parte** | Los errores de lectura se tragaban. `getWorkspaces` devuelve `null` solo si no hay sesión; si falla la RPC `my_workspaces` hace `throw` (solo con el código). | `apps/app/src/server/workspaces.ts`, `apps/app/src/server/workspaces.test.ts` (nuevo) | `workspaces.test.ts`: sin sesión → null y no llama a la RPC; error de RPC → throw; con sesión → dato. |
| P2-26 | **Corregido en parte** | `my_workspaces` se llamaba 3 veces por pantalla. `getWorkspaces` va envuelta en `cache()` de React y hay un `getGymWritable(gymId)` cacheado. | `apps/app/src/server/workspaces.ts`, `panel/[slug]/layout.tsx`, `panel/[slug]/socios/page.tsx`, `panel/[slug]/cobros/registrar/page.tsx` | Indirecto por `workspaces.test.ts`. La cantidad de llamadas **no se midió**. |

### 2.3 Panel del gimnasio y pantallas del socio

Las rutas `panel/[slug]/...` son `apps/app/src/app/(business)/panel/[slug]/...`.

| Código | Estado | Problema corregido y justificación | Archivos | Test |
|---|---|---|---|---|
| P1-03 | **Corregido en parte** | "Deuda total" y el monto sugerido sumaban cuotas anuladas. Ahora solo suman las de estado `open` o `partial`, igual que `balance_due` en `search_gym_members`. | `panel/[slug]/cobros/registrar/page.tsx`, `.../registrar/debt.ts` (nuevo), `.../registrar/debt.test.ts` (nuevo) | `debt.test.ts`: abierta 30000 + anulada 30000 + parcial 1500,50 = 31500,50; solo anulada = 0,00. |
| P1-04 | **Corregido** | La pausa no se podía reanudar desde la ficha. La ficha calcula la pausa con `paused_from`/`paused_until` (`until` exclusivo), muestra el rango y el botón "Reanudar" para pausas en curso o programadas. La parte de base es el punto 6 de la migración. | `panel/[slug]/socios/[id]/page.tsx` | UI sin test (no hay tests de componentes). Base: `check.mjs`. |
| P1-07 | **Corregido** | No había pantalla para anular un pago. Nuevo `PaymentVoidForm`: desplegable "Anular" con motivo y confirmación, junto a cada pago no anulado. Usa `voidPaymentAction` sin modificarla. | `panel/[slug]/socios/[id]/membership-forms.tsx`, `panel/[slug]/socios/[id]/page.tsx` | Ninguno. |
| P2-21 | **Corregido** | `/c/[token]` mostraba siempre "el código venció". Ahora pasa el error por `toUserError` y agrega links "Ir a mi inicio" y "Ver mis cuotas". | `apps/app/src/app/(athlete)/c/[token]/page.tsx` | Ninguno (mapeo sobre un helper existente). |
| P2-24 | **Corregido** | `/perfil` y el resultado del check-in no tenían forma de volver. Links "← Inicio" y, para staff, "← Panel". | `apps/app/src/app/(athlete)/perfil/page.tsx`, `apps/app/src/app/(athlete)/c/[token]/page.tsx` | Ninguno. |
| P2-25 | **Corregido en parte** | Fechas y horas renderizadas sin zona horaria (+3 h en producción). Nuevo `formatDateTime` (Buenos Aires, 24 h) en ingresos de la ficha, `/avisos` y el exportador; las fechas sin hora usan `formatDate(gymToday(...))`. | `apps/app/src/lib/date-time.ts` (nuevo), `apps/app/src/lib/date-time.test.ts` (nuevo), `panel/[slug]/socios/[id]/page.tsx`, `panel/[slug]/socios/page.tsx`, `panel/[slug]/en-riesgo/page.tsx`, `apps/app/src/app/(athlete)/avisos/page.tsx`, `panel/[slug]/reportes/exportar/route.ts` | `date-time.test.ts`: `2026-11-12T00:30:00Z` muestra 11/11/2026 y 21:30. |
| P3-47 | **Corregido en parte** | El menú mostraba "Check-in" al entrenador, que no tiene permiso. Se sacó `trainer` de esa entrada. | `panel/[slug]/layout.tsx` | Ninguno. |

### 2.4 GymBrOS Admin

| Código | Estado | Problema corregido y justificación | Archivos | Test |
|---|---|---|---|---|
| P1-05 | **Corregido** | `/planes` estaba roto para el superadmin: `FEATURES` se exportaba desde un archivo `'use server'`. Se movió a un módulo propio. | `apps/admin/src/lib/plan-features.ts` (nuevo), `apps/admin/src/server/actions/plans.ts`, `apps/admin/src/app/(admin)/planes/plan-forms.tsx` | Ninguno. Los E2E no abren `/planes`. |
| P1-06 | **Corregido** | El segundo cobro parcial de una factura SaaS no se guardaba y la pantalla decía "Listo.". La action ahora lee `duplicate: true` y devuelve un error claro; la clave de idempotencia se renueva solo después de un cobro confirmado (doble clic y reintento siguen creando un solo pago). La RPC no se tocó. | `apps/admin/src/lib/payment-result.ts` (nuevo), `apps/admin/src/lib/payment-result.test.ts` (nuevo), `apps/admin/src/server/actions/billing.ts`, `apps/admin/src/app/(admin)/facturacion/billing-forms.tsx` | `payment-result.test.ts` (2 casos) sobre la función pura. La rotación de la clave **no tiene test automático**. |
| P2-10 | **Corregido** | La Admin no tenía cómo cerrar sesión. Nueva ruta `POST /auth/logout` y botón "Salir" en el encabezado. | `apps/admin/src/app/auth/logout/route.ts` (nuevo), `apps/admin/src/app/(admin)/layout.tsx` | Ninguno. |
| P3-25 | **Corregido** | La lista de gimnasios mostraba vacío el estado de suscripción: leía `subscription_status` y la RPC devuelve `saas_status`. | `apps/admin/src/app/(admin)/gimnasios/page.tsx` | Ninguno. |
| P3-27 | **Corregido** | `jwtVerify` sin algoritmo fijado y, sin `CF_ACCESS_AUD`, no se validaba la audiencia. Ahora fija `RS256` y responde 404 si falta `CF_ACCESS_TEAM_DOMAIN` o `CF_ACCESS_AUD`. | `apps/admin/src/proxy.ts` | Sin test unitario. Los dos E2E de `04-admin` pasaron después del cambio. |

### 2.5 UX compartida

| Código | Estado | Problema corregido y justificación | Archivos | Test |
|---|---|---|---|---|
| P2-19 | **Corregido en parte** | No existía ningún `loading.tsx`, `error.tsx` ni `not-found.tsx`. Se agregaron `not-found.tsx` y `error.tsx` en las dos apps y `loading.tsx` en dos segmentos de la app. La Admin no lleva `loading.tsx` a propósito (rompería el 404 del guard). `error.tsx` no muestra ni registra el error. | `apps/app/src/app/not-found.tsx`, `apps/app/src/app/error.tsx`, `apps/app/src/app/(athlete)/loading.tsx`, `apps/app/src/app/(business)/panel/[slug]/loading.tsx`, `apps/admin/src/app/not-found.tsx`, `apps/admin/src/app/error.tsx` (todos nuevos) | Sin tests propios. Los E2E `03` y `04` pasaron después del cambio. |
| P3-29 | **Corregido en parte** | Estados de error flojos en la Admin: solo se agregó el `error.tsx` de arriba. | `apps/admin/src/app/error.tsx` | Ninguno. |
| P2-22 | **Corregido en parte** | Foco visible con contraste insuficiente. El token `--ring` claro pasa de `#7a9a0c` a `#6b880a` y Button e Input usan el anillo sólido. Contraste calculado: de 1,62–1,72:1 a 3,35–4,08:1 según el fondo. | `packages/ui/src/styles.css`, `packages/ui/src/components/button.tsx`, `packages/ui/src/components/input.tsx` | Ninguno; contraste verificado por cálculo (fórmula WCAG), no en pantalla. |
| P2-23 | **Corregido** | Kiosco: sin aviso para lectores de pantalla, sin manejo de cortes de red, X roja con contraste 2,99:1 y sin "Apto vencido". Ahora: región `aria-live`, mensaje "Sin conexión. Reintentando…" con recuperación sola, clase `dark` (rojo 7,06:1) y texto "Apto vencido". | `panel/[slug]/checkin/kiosk.tsx` | Ninguno (no hay infraestructura de tests de componentes). |
| P3-14 | **Corregido en parte** | El sondeo del kiosco cada 2 s ya no se rompe ante un fallo: lo ignora y reintenta. | `panel/[slug]/checkin/kiosk.tsx` | Ninguno. |

### 2.6 Infraestructura

| Código | Estado | Problema corregido y justificación | Archivos | Test |
|---|---|---|---|---|
| P2-17 | **Corregido** | No existía ningún `.env.example` y el `.gitignore` de cada app lo ignoraba. Se crearon los dos, sin valores reales, con las variables que cada app lee de verdad. El de la Admin no incluye `SUPABASE_SECRET_KEY` porque su código no la lee. | `apps/app/.env.example`, `apps/admin/.env.example` (nuevos), `apps/app/.gitignore`, `apps/admin/.gitignore` | `git check-ignore -v` resuelve a la regla `!.env.example`. Gitleaks **no se corrió** sobre ellos. |
| P3-57 | **Corregido** | CI con acciones por tag mutable, sin permisos mínimos ni timeouts. Ahora: `permissions: contents: read`, `timeout-minutes` por job y las tres acciones de terceros fijadas por SHA. | `.github/workflows/ci.yml` | Solo se valida corriendo el CI, y **no se corrió**. |
| P3-60 | **Corregido en parte** | Documentación desactualizada: se quitó el "58 escenarios" del CI y de `check.mjs`, se corrigió la ruta vieja en `estado.md` y se actualizó el conteo de escenarios. | `.github/workflows/ci.yml`, `tools/db/check.mjs`, `docs/planes/estado.md`, `README.md` | Solo documentación. |

---

## 3. Archivos modificados y nuevos

Tomado de `git status --short` (sin `Logos/`, que no es de esta auditoría).

### Modificados (37)

```
.github/workflows/ci.yml
README.md
apps/admin/.gitignore
apps/admin/src/app/(admin)/facturacion/billing-forms.tsx
apps/admin/src/app/(admin)/gimnasios/page.tsx
apps/admin/src/app/(admin)/layout.tsx
apps/admin/src/app/(admin)/planes/plan-forms.tsx
apps/admin/src/proxy.ts
apps/admin/src/server/actions/billing.ts
apps/admin/src/server/actions/plans.ts
apps/app/.gitignore
apps/app/src/app/(athlete)/avisos/page.tsx
apps/app/src/app/(athlete)/c/[token]/page.tsx
apps/app/src/app/(athlete)/perfil/page.tsx
apps/app/src/app/(business)/panel/[slug]/checkin/kiosk.tsx
apps/app/src/app/(business)/panel/[slug]/cobros/registrar/page.tsx
apps/app/src/app/(business)/panel/[slug]/en-riesgo/page.tsx
apps/app/src/app/(business)/panel/[slug]/layout.tsx
apps/app/src/app/(business)/panel/[slug]/reportes/exportar/route.ts
apps/app/src/app/(business)/panel/[slug]/socios/[id]/membership-forms.tsx
apps/app/src/app/(business)/panel/[slug]/socios/[id]/page.tsx
apps/app/src/app/(business)/panel/[slug]/socios/page.tsx
apps/app/src/app/api/internal/deliveries/route.ts
apps/app/src/app/auth/reset/page.tsx
apps/app/src/proxy.ts
apps/app/src/server/actions/auth.ts
apps/app/src/server/actions/profile.ts
apps/app/src/server/workspaces.ts
docs/operacion/backup-y-restore.md
docs/operacion/rotacion-claves.md
docs/planes/estado.md
packages/ui/src/components/button.tsx
packages/ui/src/components/input.tsx
packages/ui/src/styles.css
supabase/tests/01_aislamiento.test.sql
tools/db/check.mjs
tools/keys/rotate.mts
```

### Nuevos (19, más los documentos de la auditoría)

```
apps/admin/.env.example
apps/admin/src/app/auth/logout/route.ts
apps/admin/src/app/error.tsx
apps/admin/src/app/not-found.tsx
apps/admin/src/lib/payment-result.test.ts
apps/admin/src/lib/payment-result.ts
apps/admin/src/lib/plan-features.ts
apps/app/.env.example
apps/app/src/app/(athlete)/loading.tsx
apps/app/src/app/(business)/panel/[slug]/cobros/registrar/debt.test.ts
apps/app/src/app/(business)/panel/[slug]/cobros/registrar/debt.ts
apps/app/src/app/(business)/panel/[slug]/loading.tsx
apps/app/src/app/error.tsx
apps/app/src/app/not-found.tsx
apps/app/src/lib/date-time.test.ts
apps/app/src/lib/date-time.ts
apps/app/src/proxy.test.ts
apps/app/src/server/workspaces.test.ts
supabase/migrations/20261116000001_arreglos_auditoria_integral.sql
docs/auditorias/   (los documentos de esta auditoría)
```

`packages/db/src/database.types.ts` no cambió: ninguna función cambió de firma.

---

## 4. Pruebas ejecutadas y resultados

Entorno: Windows 11, Node v26.13.0 (el repo pide >= 24), pnpm 10.34.9 vía `npx -y pnpm@10.34.9`, Supabase CLI 3.0.0, Docker Desktop con Supabase local. Todo se corrió sin caché de turbo.

| Verificación | Antes | Después |
|---|---|---|
| `pnpm lint` (6 paquetes) | pasa | pasa |
| `pnpm typecheck` (6 paquetes) | pasa | pasa |
| `pnpm test` | 101 tests: core 77, crypto 11, app 13 (3 archivos), admin 0 | 111 tests: core 77, crypto 11, app 21 (7 archivos), admin 2 (1 archivo) |
| `pnpm db:check` (PGlite) | 368 OK, 0 fallas | 384 OK, 0 fallas (16 escenarios nuevos) |
| `supabase test db` (pgTAP, Postgres local) | 39 aserciones, PASS | 40 aserciones, PASS (1 nueva) |
| `node tools/db/concurrencia.mjs` | 4 OK | 4 OK |
| `pnpm build` | pasa, 0 warnings | pasa |
| `supabase migration up` (LOCAL) | — | aplicó `20261116000001_arreglos_auditoria_integral.sql` sin error |
| `pnpm db:types:local` | — | sin cambios en `packages/db/src/database.types.ts` |
| `pnpm audit` y `pnpm audit --prod` | 1 moderada (minimatch, solo herramienta de lint; no llega al runtime) | no figura una nueva corrida; no cambió ninguna dependencia ni el lockfile |
| E2E (Playwright + axe) | **No corrido** (había un servidor de desarrollo del dueño en el puerto 3000) | **9 de 9 pasan** (3,4 min, 1 worker, sin reintentos) |
| `supabase db reset` desde cero en Postgres real | — | **No corrido** (borraría los datos de demo locales). PGlite sí aplica todas las migraciones desde cero |
| Prueba manual en navegador a 375 px y 1280 px, teclado, consola | — | **No hecha** |
| CI en GitHub | — | **No corrido** |

### E2E después de los cambios

Se corrieron contra Supabase local con la migración nueva aplicada y `next start` del build nuevo de las dos apps. Como no se corrieron antes, **no hay comparación antes/después**.

1. `01-dueno-y-socio`: dueño de punta a punta y socio con check-in por QR.
2. `02-importacion`: importación de CSV con vista previa y decisiones por fila.
3. `03-aislamiento-y-teclado`: el dueño B no ve nada del gimnasio A. Confirma que los `loading.tsx` nuevos no rompieron los "no encontrado" que espera este test.
4. `03-aislamiento-y-teclado`: el panel se usa con teclado.
5. `04-admin`: sin el token de Cloudflare Access la Admin no existe.
6. `04-admin`: el superadmin busca un gimnasio y lo suspende.
7. `05-archivos`: el apto físico se guarda cifrado y el dueño lo descarga igual.
8. `05-archivos`: la foto de perfil se sube recortada, en JPEG y sin metadatos.
9. `06-landing`: el menú del celular de la landing abre y cierra.

Los E2E **no cubren** de lo corregido: la pantalla Planes de la Admin, el segundo cobro parcial de una factura SaaS, cerrar sesión en la Admin, anular un pago desde la ficha, reanudar una pausa, recuperar la contraseña con MFA, el worker de avisos sin sesión (solo test unitario del proxy) y el kiosco sin red.

**Potencial** (observación nueva, sin investigar): durante la corrida, el servidor de la app imprimió varias veces el aviso de supabase-js sobre usar el objeto `user` que devuelve `getSession()`. `AGENTS.md` §2.4 prohíbe `getSession()` para decidir permisos. Los auditores verificaron que la autorización usa `getClaims()`, pero falta ubicar qué llamada dispara el aviso y confirmar que ese objeto no se usa para autorizar.

---

## 5. Cambios de comportamiento que el dueño tiene que conocer

### Base de datos

- **`set_plan_price` ya no acepta `valid_from` = hoy** ni fechas dentro de la ventana de emisión (responde `INVALID_INPUT` o `PRICE_IN_LEAD_WINDOW`). Antes la función fallaba siempre, y hoy nadie la llama desde la app. `docs/implementacion-v1/03_BASE_DE_DATOS_Y_RPC.md:141` sigue diciendo `valid_from >= hoy`.
- **Una política RLS nueva que use otro helper de `private`** va a fallar con "permission denied" hasta sumarlo a la lista de `apply_grants`.
- `audit_logs`, `saas_payments` y `gym_status_events` ya no se pueden vaciar con TRUNCATE, ni siquiera con la secret key. Si algún script de limpieza lo hacía, va a fallar (el revisor no encontró ninguno en `tools/`, seed ni tests).
- Una invitación de socio deja de servir si la ficha se archiva; si se desarchiva dentro de los 7 días, el link vuelve a servir.
- Se puede programar una pausa nueva aunque haya quedado una vieja ya terminada.

### App (gimnasios y socios)

- **El worker de avisos vuelve a funcionar.** Al desplegar en un entorno con cola acumulada, van a salir de golpe todos los avisos pendientes viejos. **Recomendación:** revisar y depurar la cola antes del deploy.
- Todo lo que se agregue bajo `/api/internal/` queda sin redirección al login y tiene que validar su propio secreto.
- **Fallas de `my_workspaces` ahora caen en la pantalla de error** ("Algo salió mal", con "Reintentar") en vez de mandar a `/onboarding` o a un 404. Afecta también al login, `auth/callback`, `auth/confirm` y onboarding.
- Mientras se muestra la pantalla de error de una página del panel, desaparece el menú lateral; "Reintentar" lo restaura.
- **`loading.tsx` puede cambiar el código HTTP de `notFound()`**: según la documentación de Next 16.4.5, los `notFound()` de páginas bajo `panel/[slug]` y `(athlete)` pasan a responder 200 con el "No encontramos esa página" transmitido; los de los layouts siguen dando 404. El E2E de aislamiento pasó, pero el código HTTP en sí no se midió. Si molesta, alcanza con borrar los dos `loading.tsx`.
- **Hosts de push permitidos:** solo se aceptan suscripciones de FCM (Google), Mozilla, `*.notify.windows.com` y `*.push.apple.com`. Un navegador con otro servicio de push no va a poder activar avisos; la lista hay que mantenerla.
- **Anular pago** queda visible para dueño y recepción (lo que autoriza la RPC). Restringirlo al dueño es una decisión de producto no escrita. El motivo pide 5 caracteres o más.
- **"Reanudar"** ahora se ve en la ficha. Al usarlo se nota que las cuotas anuladas por la pausa no se regeneran (P2-04, pendiente, decisión de producto).
- El CSV de reportes cambia la hora de "09:30 p. m." a "21:30", y todas las fechas y horas pasan a mostrarse en hora de Buenos Aires.
- El kiosco muestra **"Apto vencido"** también cuando el socio nunca cargó un apto. En un gimnasio que no pide apto aparecería en cada ingreso, en una pantalla que ve todo el que pasa. Decisión de producto pendiente.
- El kiosco muestra "Sin conexión. Reintentando…" ante cualquier fallo, incluso si la causa es un deploy nuevo; en ese caso no se recupera hasta recargar.
- El entrenador ya no ve "Check-in" en el menú (por URL directa sigue viendo el error de permiso).
- El staff con MFA que recupera la contraseña ahora pasa por la pantalla del código antes de poder cambiarla.
- El anillo de foco se ve más marcado en las dos apps.

### Admin

- **La Admin responde 404 a todo si falta `CF_ACCESS_TEAM_DOMAIN` o `CF_ACCESS_AUD`.** Es a propósito (falla cerrada). Hay que cargar las dos variables en Vercel antes del deploy. El bypass de desarrollo local se evalúa antes y no se rompe.
- Un cobro repetido ya no dice "Listo.": muestra "Ese pago ya estaba registrado. Recargá la página para cargar otro."
- Hay botón "Salir".

### Operación

- `pnpm rotate-keys -- --verify` es el paso nuevo del simulacro de restore. Sale con 2 si alguna fila no se descifra y con 1 si no verificó ninguna.
- El CI tiene timeouts (30 min en `database` y `e2e`, 15 en el resto) que no están medidos contra una corrida real, y hay PR de Dependabot pendientes que van a tocar las líneas con los SHA fijados.

---

## 6. Pendientes y motivo

### 6.1 Lo que quedó a medias en los hallazgos tocados

| Código | Qué falta | Motivo |
|---|---|---|
| P1-02 | E2E de recuperación de contraseña con un usuario con TOTP. El rechazo `insufficient_aal` de Auth se infirió, no se observó. | No se probó el flujo; los E2E estaban fuera de la zona del agente. |
| P1-03 | La deuda se sigue sumando en JavaScript y solo sobre las 24 cuotas que trae `get_gym_member`. `AGENTS.md` §3 pide que las cuentas de plata las haga Postgres. | Falta agregar `balance_due` a la RPC (migración). Marcado con comentario `atajo`. |
| P2-12 | Pasar a `failed` las filas `sending` vencidas en `svc_claim_deliveries`, con su test. Tampoco se revisa el error de `svc_complete_delivery`. | Requiere otra migración. Sin ella, los avisos zombis siguen siendo posibles. |
| P2-13 | Poner la lista de hosts también en la RPC `save_push_subscription` y borrar las suscripciones con host no listado. | Requiere otra migración. **Hasta entonces el SSRF ciego sigue abierto** llamando la RPC directo por PostgREST. |
| P2-16 | Correr `rotate-keys --verify` contra una base. Unificar la frecuencia del simulacro (un documento dice mensual y otro trimestral) y dónde se anota. | El agente no tuvo permiso para leer las variables de entorno; la frecuencia es decisión del dueño. |
| P2-19 | `global-error.tsx`. Sin él, una falla del layout raíz muestra la pantalla de Next en inglés. | Omitido a propósito (el layout raíz no consulta datos). |
| P2-20 | `getMyGyms` en `apps/app/src/server/athlete.ts` sigue mostrando "Sin cuotas pendientes" ante una falla. Una falla transitoria de `getClaims` sigue mandando a `/onboarding`. | Fuera de la zona del agente; el segundo caso no se pudo probar. |
| P2-22 | `panel/[slug]/page.tsx:52` sigue con `ring-brand` sobre blanco (1,32:1). `docs/accesibilidad/revision-pre-piloto.md:16` afirma algo que no es cierto. | Fuera de la zona del agente. |
| P2-25 | Tres líneas de la Admin (auditoría, operación) y `plan-gymbros/page.tsx:221` siguen sin zona horaria. | Fuera de la zona del agente. |
| P2-26 | `requirePlatformStaff` de la Admin y los casos opcionales. No se midió la mejora. | Fuera de zona; sin evidencia de impacto. |
| P3-14 | Pausar el sondeo con la pestaña oculta; validar `branchId` con Zod en `recentCheckinsAction` (`AGENTS.md` §2.10); agregar `medical_valid` al tipo `RecentCheckin` en `server/actions/checkin.ts` y borrar el tipo local de `kiosk.tsx`. | Fuera de la zona del agente. |
| P3-29 | Confirmaciones y estados de error de la Admin, salvo `error.tsx`. | No abordado. |
| P3-47 | Por URL directa, el entrenador sigue viendo el error de permiso en el kiosco. | El kiosco no se tocó. |
| P3-60 | Conteos viejos en `supabase/tests/00_guardias.test.sql`, `docs/operacion/00_LEEME.md` y `docs/seguridad/revision-pre-piloto.md`; rotación de las claves no criptográficas; `db:types` vs `db:types:local` en `AGENTS.md` §4. | Fuera de zona. |

### 6.2 Cosas que quedaron inconsistentes por los propios cambios

- **`docs/implementacion-v1/03_BASE_DE_DATOS_Y_RPC.md:141` está desactualizado**: dice `valid_from >= hoy` para `set_plan_price`. Hay que corregir la línea o que el dueño confirme la regla.
- **`README.md:144` y `docs/planes/estado.md` (líneas 11, 51 y 57) dicen 383 escenarios**; el número final es 384. `README.md:145-148` y `estado.md` además siguen diciendo 39 aserciones pgTAP, 8 E2E y 101 tests unitarios; hoy son 40, 9 y 111.
- El comentario de cabecera de `apply_grants` en `supabase/migrations/20261110000001_base.sql` sigue diciendo que `authenticated` tiene EXECUTE en todo `private`. No se corrige: no se editan migraciones aplicadas.
- En `set_plan_price` quedó un chequeo redundante de fecha (inofensivo).

### 6.3 Lo que no se verificó

| Qué | Estado |
|---|---|
| Carrera de último dueño (P3-05) | Sin test de concurrencia. Correcto por lectura. |
| `rotate-keys` y `rotate-keys --verify` (P2-15, P2-16) | No corridos contra ninguna base. |
| Recuperación de contraseña con MFA (P1-02) | Sin E2E ni prueba manual. |
| 401 real de `POST /api/internal/deliveries` sin secreto (P1-01) | No probado por HTTP. **Recomendación:** hacer el curl y ver 401, no 307. |
| `/planes` de la Admin, segundo cobro parcial, "Salir" (P1-05, P1-06, P2-10) | Solo typecheck, lint, test unitario y lectura. **Recomendación:** cobrar $40 y después $60 sobre una factura de $100 sin recargar; deben quedar 2 filas y la factura pagada. |
| Anular pago, reanudar pausa, links de `/perfil`, kiosco (P1-07, P1-04, P2-24, P2-23) | No probados en navegador. |
| Políticas de Storage con el revoke nuevo (P2-01) | **Probable** que sigan bien: los E2E `05-archivos` (apto y foto de perfil) pasaron con la migración aplicada, pero no hay un test específico de las políticas. Los buckets `gym_logos` y `landing` no tienen ninguna prueba. |
| `supabase db reset` desde cero en Postgres real | No corrido. |
| CI en GitHub con el `ci.yml` nuevo (P3-57) | No corrido. |
| Gitleaks | No instalado en este clon y el hook no está activo (P3-56). No se corrió sobre los cambios. |
| Staging, producción, Vercel, Cloudflare Access real, Resend, VAPID, protección de ramas | No se pudo verificar nada. |

### 6.4 Hallazgos que no se tocaron

Quedan **60 pendientes**: 10 P2 y 50 P3. El detalle de cada uno está en `AUDITORIA-INTEGRAL.md`.

P2 pendientes y motivo:

| Código | Tema | Motivo |
|---|---|---|
| P2-02 | Políticas de Storage y caminos de RLS sin tests | No abordado; solo se sumó la aserción de P2-01. |
| P2-04 | Cuotas anuladas por pausa o baja que no se recuperan | Decisión de producto. Ahora es más alcanzable porque "Reanudar" se ve. |
| P2-05 | Vista previa de importación lenta (2000 filas pasan el timeout) | No abordado. |
| P2-06 | Tope de 120 búsquedas de socios por hora | Decisión del dueño (cambia un control documentado). |
| P2-07 | Vista previa de importación como oráculo de teléfonos | No abordado. |
| P2-08 | Anular una factura SaaS bloquea el período | Una parte es decisión de producto. |
| P2-09 | Reautenticación TOTP parcial en la Admin | Decisión del dueño. |
| P2-11 | Rate limit de login por IP del servidor; sin captcha | Decisión de infraestructura. |
| P2-14 | Los archivos del apto físico nunca se borran | Falta definir el plazo de retención. |
| P2-18 | Sin tests de Server Actions, Route Handlers ni Admin | Se sumaron 10 tests unitarios y 16 escenarios de base, pero no los que pide el hallazgo. |

Los 50 P3 pendientes no fueron verificados por el verificador adversarial (salvo los bajados desde P2): su evidencia es la del auditor.

---

## 7. Cómo revertir

Nada está commiteado, así que revertir es descartar cambios del árbol de trabajo. **Ojo:** `git restore` y `git clean` no se pueden deshacer.

### 7.1 Código

Para revertir todo:

```bash
# 1. Archivos modificados: vuelven a la versión del último commit
git restore .github README.md apps packages supabase/tests tools docs/operacion docs/planes

# 2. Archivos nuevos: mirar primero qué se borraría (-n no borra nada)
git clean -n apps supabase/migrations

# 3. Si la lista es la de la sección 3, borrar de verdad
git clean -f apps supabase/migrations
```

- No correr `git clean` en la raíz: borraría `Logos/` y `docs/auditorias/`, que tampoco están commiteados.
- Para revertir un solo arreglo: `git restore <archivo>` con los archivos de su fila en la sección 2, y borrar a mano sus archivos nuevos. Ojo con los archivos compartidos por varios arreglos: `tools/db/check.mjs`, `apps/app/src/server/workspaces.ts`, `panel/[slug]/socios/[id]/page.tsx`, `kiosk.tsx` y `tools/keys/rotate.mts`.
- Si se revierte la migración, hay que revertir también `tools/db/check.mjs` y `supabase/tests/01_aislamiento.test.sql`: sus tests nuevos fallan sin ella.
- Si se revierte la UI de "Reanudar" pero no la migración (o al revés), no se rompe nada: son independientes.

### 7.2 Base de datos local

La migración solo está aplicada en el Supabase local. Es aditiva: no borra ni modifica datos ni columnas. Lo que hace es:

- **Redefinir 10 rutinas** con `create or replace`: `private.apply_grants`, `public.set_plan_price`, `public.reveal_member_contact`, `public.set_my_phone`, `public.preview_price_increase`, `public.schedule_price_increase`, `public.accept_member_invite`, `public.pause_membership`, `public.change_staff_role` y `public.revoke_staff`.
- **Crear 3 triggers**: `audit_logs_no_truncate`, `saas_payments_no_truncate` y `gym_status_events_no_truncate`.
- **Cambiar permisos**: revoca a `authenticated` el EXECUTE sobre las funciones de `private` que no están en la lista de 7 helpers.

Dos formas de volver atrás:

1. **La simple (borra los datos de demo locales):** borrar el archivo de la migración y correr `supabase db reset`. Reconstruye la base local desde cero con las migraciones que queden.
2. **Sin perder datos locales (a mano, no probada):** borrar los 3 triggers con `drop trigger`, volver a ejecutar la definición anterior de cada una de las 10 rutinas (está en la última migración previa que define cada una; por ejemplo `apply_grants` en `20261110000001_base.sql` y `pause_membership` en `20261114000001`), ejecutar `call private.apply_grants();` y marcar la migración como no aplicada en el historial local.

Advertencias:

- El CLI de Supabase está enlazado a `gymbros-staging`. Cualquier comando de historial de migraciones (`supabase migration repair`, `supabase db push`) apunta por defecto al proyecto enlazado. Para la base local hay que indicarlo explícitamente (`--local`) y revisar el comando antes de ejecutarlo.
- Volver a la definición anterior de `set_plan_price` devuelve una función que falla siempre.
- En staging y producción no hay nada que revertir: la migración nunca se aplicó ahí. Cuando se aplique, una migración ya aplicada no se edita: se corrige con otra nueva (`AGENTS.md` §3).
