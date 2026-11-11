# Cambios realizados en la auditoría integral

Fecha: 11/11/2026. Rama: `feat/landing`. Los códigos (`P1-01`, `P2-03`, etc.) son los de `AUDITORIA-INTEGRAL.md`.

Etiquetas usadas: **Confirmado** / **Probable** / **Potencial** (riesgo) / **Recomendación** / **Corregido** / **Corregido en parte** / **Pendiente**.

"Corregido" quiere decir: el cambio está en el árbol de trabajo y pasaron lint, typecheck, tests y build. **No** quiere decir probado a mano en el navegador. Donde algo no se corrió, se dice.

> **Actualizado tras la segunda ronda (ejecución del plan), 11/11/2026.**
> Las secciones 1 a 7 describen la **primera ronda** y se conservan como historia. Esa ronda ya está commiteada y subida (commits `2e064c2` a `17ea7e5`), así que donde dicen "nada está commiteado" vale solo para el momento en que se escribieron. Lo que la segunda ronda cambió está marcado en cada lugar como "reemplazado" y explicado en la **sección 8**. Los números vigentes (hallazgos, estados y pruebas) son los de la sección 8.

---

## 1. Resumen

*(Primera ronda. Conteos vigentes: sección 8.1.)*

De 95 hallazgos únicos (7 P1, 26 P2, 62 P3; 0 P0; 1 descartado):

| Estado | Total | P1 | P2 | P3 |
|---|---|---|---|---|
| **Corregido** | 21 | 5 | 8 | 8 |
| **Corregido en parte** | 14 | 2 | 8 | 4 |
| **Pendiente** | 60 | 0 | 10 | 50 |

- **Nada está commiteado** (reemplazado: la primera ronda se commiteó después, en los commits `2e064c2` a `17ea7e5`; lo que hoy está sin commitear es la segunda ronda). Todo quedó como cambios sin confirmar en el árbol de trabajo: 37 archivos modificados (381 líneas agregadas, 148 quitadas) y 19 archivos nuevos (código, configuración, tests y la migración), más esta carpeta de documentos.
- **La migración nueva se aplicó solo a la base local** (`supabase migration up` contra el Supabase de Docker). No se tocó staging ni producción. El CLI está enlazado al proyecto `gymbros-staging`, pero ningún comando se corrió contra el remoto.
- No se actualizó ninguna dependencia ni cambió el lockfile.
- De los 62 P3, 53 no pasaron por el verificador adversarial; los otros nueve son hallazgos que el verificador bajó desde P2 y sí están verificados. Los arreglos de P3 se apoyan en la evidencia del auditor y en el revisor de cada zona.
- Nada se probó a mano en navegador (375 px, 1280 px, teclado, consola). Lo único corrido en navegador son los 9 E2E de la sección 4, y no cubren la mayoría de los flujos corregidos.

---

## 2. Cambios por grupo

*(Primera ronda. La columna "Estado" de estas tablas es la de ese momento; varios códigos cambiaron después. El estado vigente de cada código está en la sección 8.1 y en `AUDITORIA-INTEGRAL.md`.)*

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
| P1-03 | **Corregido en parte** | "Deuda total" y el monto sugerido sumaban cuotas anuladas. Ahora solo suman las de estado `open` o `partial`, igual que `balance_due` en `search_gym_members`. | `panel/[slug]/cobros/registrar/page.tsx`, `.../registrar/debt.ts` (nuevo), `.../registrar/debt.test.ts` (nuevo) | `debt.test.ts`: abierta 30000 + anulada 30000 + parcial 1500,50 = 31500,50; solo anulada = 0,00. **Reemplazado en la segunda ronda:** `debt.ts` y `debt.test.ts` se borraron; la deuda la suma Postgres (`balance_due`) y el hallazgo quedó **Corregido** (sección 8.2 y 8.4). |
| P1-04 | **Corregido** | La pausa no se podía reanudar desde la ficha. La ficha calcula la pausa con `paused_from`/`paused_until` (`until` exclusivo), muestra el rango y el botón "Reanudar" para pausas en curso o programadas. La parte de base es el punto 6 de la migración. | `panel/[slug]/socios/[id]/page.tsx` | UI sin test (no hay tests de componentes). Base: `check.mjs`. |
| P1-07 | **Corregido** | No había pantalla para anular un pago. Nuevo `PaymentVoidForm`: desplegable "Anular" con motivo y confirmación, junto a cada pago no anulado. Usa `voidPaymentAction` sin modificarla. | `panel/[slug]/socios/[id]/membership-forms.tsx`, `panel/[slug]/socios/[id]/page.tsx` | Ninguno. |
| P2-21 | **Corregido** | `/c/[token]` mostraba siempre "el código venció". Ahora pasa el error por `toUserError` y agrega links "Ir a mi inicio" y "Ver mis cuotas". | `apps/app/src/app/(athlete)/c/[token]/page.tsx` | Ninguno (mapeo sobre un helper existente). |
| P2-24 | **Corregido** | `/perfil` y el resultado del check-in no tenían forma de volver. Links "← Inicio" y, para staff, "← Panel". | `apps/app/src/app/(athlete)/perfil/page.tsx`, `apps/app/src/app/(athlete)/c/[token]/page.tsx` | Ninguno. |
| P2-25 | **Corregido en parte** | Fechas y horas renderizadas sin zona horaria (+3 h en producción). Nuevo `formatDateTime` (Buenos Aires, 24 h) en ingresos de la ficha, `/avisos` y el exportador; las fechas sin hora usan `formatDate(gymToday(...))`. | `apps/app/src/lib/date-time.ts` (nuevo), `apps/app/src/lib/date-time.test.ts` (nuevo), `panel/[slug]/socios/[id]/page.tsx`, `panel/[slug]/socios/page.tsx`, `panel/[slug]/en-riesgo/page.tsx`, `apps/app/src/app/(athlete)/avisos/page.tsx`, `panel/[slug]/reportes/exportar/route.ts` | `date-time.test.ts`: `2026-11-12T00:30:00Z` muestra 11/11/2026 y 21:30. **Reemplazado en la segunda ronda:** `date-time.ts` y su test se borraron; `formatDateTime` vive en `packages/core/src/format.ts` y lo usa también la Admin. Hallazgo **Corregido** (sección 8.3). |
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

Tomado de `git status --short` (sin `Logos/`, que no es de esta auditoría). Es la lista de la primera ronda. **Reemplazado en la segunda ronda:** cuatro de los archivos nuevos de abajo ya no existen (`cobros/registrar/debt.ts`, `debt.test.ts`, `lib/date-time.ts` y `date-time.test.ts`). La lista de archivos de la segunda ronda está en la sección 8.9.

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

*(Primera ronda. Los resultados de la segunda ronda, con las tres columnas, están en la sección 8.10.)*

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

**Reemplazado en la segunda ronda:** el origen del aviso que sigue quedó ubicado y no decide ningún permiso (sección 8.3, "Aviso de `getSession()`"). Texto original: **Potencial** (observación nueva, sin investigar): durante la corrida, el servidor de la app imprimió varias veces el aviso de supabase-js sobre usar el objeto `user` que devuelve `getSession()`. `AGENTS.md` §2.4 prohíbe `getSession()` para decidir permisos. Los auditores verificaron que la autorización usa `getClaims()`, pero falta ubicar qué llamada dispara el aviso y confirmar que ese objeto no se usa para autorizar.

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

*(Primera ronda.)* **Reemplazado en la segunda ronda**, con el detalle en la sección 8:

- De la tabla 6.1 quedaron resueltas las filas P1-02, P1-03, P2-12, P2-13, P2-19, P2-20, P2-22, P2-25 y P2-26. Siguen vigentes P2-16, P3-14, P3-29, P3-47 y P3-60.
- De la tabla 6.3 quedaron verificados: la recuperación con MFA, el 401 del worker por HTTP (sin cabecera), `/planes`, segundo cobro parcial y "Salir", anular pago y reanudar pausa (E2E), y las políticas de Storage de `medical` y `avatars`. Siguen sin verificar el resto de las filas.
- De la tabla 6.4 (P2 pendientes): P2-02, P2-05 y P2-07 pasaron a **Corregido**; P2-08, P2-14 y P2-18 a **Corregido en parte**. Siguen **Pendiente** P2-04, P2-06, P2-09 y P2-11.
- Los pendientes vigentes están en la sección 8.12.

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

*(Primera ronda.)* **Reemplazado:** esta sección se escribió cuando la primera ronda estaba sin commitear. Hoy esos cambios están en los commits `2e064c2` a `17ea7e5`, ya subidos: `git restore` y `git clean` no los deshacen. Para revertir algo de la primera ronda hay que usar `git revert <commit>` (crea un commit nuevo que deshace el anterior), y con cuidado, porque la segunda ronda se apoya en ellos. Lo de la base local (7.2) sigue valiendo. Para revertir la segunda ronda, ver la sección 8.13.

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

---

## 8. Segunda ronda: ejecución del plan de mejoras

Fecha: 11/11/2026. Rama: `feat/landing`. Es la ejecución de `PLAN-DE-MEJORAS.md` después de commitear la primera ronda.

Cómo se trabajó: seis grupos de corrección en zonas de archivos separadas (base, importación, tests de base, servidor de la app, pantalla de cobro, Admin) más un grupo de E2E. Cada grupo tuvo un revisor adversarial que volvió a correr los comandos y, donde se pudo, hizo pruebas por mutación (cambiar el arreglo y comprobar que el test falla). La migración `20261117000003`, las páginas legales y el cambio de dominio se hicieron por fuera de esos grupos y **no tienen informe de revisor**.

### 8.1 Resumen

La segunda ronda sumó 2 hallazgos que encontraron los tests nuevos (P2-27 y P3-63). Total: **97 hallazgos únicos (7 P1, 27 P2, 63 P3)**.

| Estado | Total | P1 | P2 | P3 |
|---|---|---|---|---|
| **Corregido** | 35 | 7 | 19 | 9 |
| **Corregido en parte** | 9 | 0 | 4 | 5 |
| **Pendiente** | 53 | 0 | 4 | 49 |

Cambios de estado en esta ronda:

| Código | Antes | Ahora |
|---|---|---|
| P1-02, P1-03 | Corregido en parte | **Corregido** |
| P2-02, P2-05, P2-07 | Pendiente | **Corregido** |
| P2-12, P2-13, P2-19, P2-20, P2-22, P2-25, P2-26 | Corregido en parte | **Corregido** |
| P2-08, P2-14, P2-18 | Pendiente | **Corregido en parte** |
| P3-16 | Pendiente | **Corregido en parte** |
| P2-27 (nuevo) | — | **Corregido** |
| P3-63 (nuevo) | — | **Corregido** |

P1-01, P1-04, P1-05, P1-06, P1-07 y P2-10 ya estaban **Corregido**; esta ronda les sumó la prueba que faltaba (HTTP o E2E).

- **La segunda ronda está sin commitear.** Son 31 archivos modificados, 4 borrados y 12 nuevos (sin contar `Logos/`, los cuatro documentos de `docs/auditorias/` ni los otros seis archivos de documentación que actualizó la misma ronda: `README.md`, `docs/planes/estado.md`, `docs/implementacion-v1/03_BASE_DE_DATOS_Y_RPC.md`, `docs/operacion/facturacion-saas.md` y los dos `.env.example`, estos últimos solo en comentarios).
- **Las tres migraciones nuevas están aplicadas solo en la base local.** Staging y producción no se tocaron.
- No se actualizó ninguna dependencia.

### 8.2 Base de datos: las tres migraciones nuevas

Las tres terminan con `call private.apply_grants();`. Ninguna cambia la firma de una función: `packages/db/src/database.types.ts` quedó igual después de regenerar los tipos.

#### `20261117000001_plan_de_mejoras_rpc.sql`

| # | Qué hace | Código | Problema que corrige | Test que lo cubre |
|---|---|---|---|---|
| 1 | Redefine `public.get_gym_member`: agrega la clave `balance_due`, un texto `numeric(12,2)` con la suma de `invoice_balances` del socio en estado `open` o `partial`, sin el tope de 24 cuotas. Solo la reciben dueño y recepción; el entrenador no. No quita ni renombra ninguna clave. | P1-03 | La deuda se sumaba en JavaScript, contaba cuotas anuladas (primera ronda: paliativo) y solo veía 24 cuotas. | `check.mjs`: abierta + anulada da solo la abierta; con 30 cuotas extra las suma todas; coincide con `search_gym_members`; el entrenador no la recibe. Mutaciones: sin el filtro de estado fallan 3 tests; con tope de 24 fallan 2. |
| 2 | Redefine `public.save_push_subscription`: el endpoint tiene que empezar con `https://` seguido de `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `notify.windows.com` o `push.apple.com` (o un subdominio de ellos) y una `/`. Es la misma expresión del Zod de `profile.ts`. | P2-13 | Llamando la RPC directo se podía guardar cualquier URL https; el servidor le hace un POST en cada aviso (SSRF ciego). | `check.mjs`: `ejemplo.com`, `fcm.googleapis.com.evil.com` y `evil.com/@fcm.googleapis.com` dan `INVALID_INPUT`; FCM, Mozilla, Windows y Apple se aceptan. Mutación: con el chequeo viejo fallan 3 tests. |
| 3 | `delete from public.push_subscriptions` de todas las filas cuyo endpoint no cumple esa misma expresión. | P2-13 | Suscripciones viejas con host fuera de la lista. | **Sin escenario automático** (PGlite arranca vacío). |
| 4 | Redefine `public.svc_claim_deliveries`: antes de reclamar, pasa a `failed` las filas `sending` con 5 intentos o más y el lock vencido, les limpia el lock y les pone un `last_error` fijo, sin datos personales, si no tenían uno. Después reclama igual que antes. | P2-12 parte 1 | Un aviso que quedaba en `sending` con los 5 intentos gastados no se entregaba nunca ni figuraba como fallido. | `check.mjs`: con lock vencido pasa a `failed`; con lock vigente sigue en `sending`. Mutaciones: sin el paso, o sin mirar el lock, falla 1 test cada una. |
| 5 | En `public.saas_invoices`: borra la restricción única `saas_invoices_gym_id_period_start_key` y crea el índice único parcial `saas_invoices_one_live_per_period` sobre `(gym_id, period_start) where voided_at is null`. | P2-08 parte 1 | Una factura SaaS anulada bloqueaba para siempre volver a emitir ese período. | `check.mjs`: un insert directo duplicado choca con el índice. Mutaciones: índice no parcial, o sin índice, hacen fallar el bloque. |
| 6 | Redefine `public.admin_issue_saas_invoice`: el chequeo de "ya existe" agrega `and voided_at is null`. | P2-08 parte 1 | Ídem. | `check.mjs`: emitir, repetir (`ALREADY_EXISTS`), anular, volver a emitir funciona, repetir (`ALREADY_EXISTS`). Mutación: sin la condición, corta. |
| 7 | Redefine `public.admin_gym_detail`: a las 18 claves que ya devolvía le suma 16: `city`, `currency`, `listed`, `join_from_search`, `has_logo`, `member_records_active`, `member_records_archived`, `members_linked`, `members_new_30d`, `checkins_7d`, `checkins_30d`, `last_checkin_at`, `join_requests_pending`, `active_plans`, `staff_by_role` (`owner`, `reception`, `trainer`) y `last_activity_at`. Lee `gyms`, `gym_members`, `checkins`, `gym_join_requests`, `gym_plans` (solo cuenta filas), `gym_staff` y `audit_logs`. | Pedido del dueño (DEC-20, opción A) | La ficha del gimnasio en la Admin mostraba poca información. | `check.mjs`: la lista de claves es cerrada (cualquier otra hace fallar), los conteos se comparan contra SQL directo, `staff_by_role` suma `staff_count` y el JSON no contiene ningún nombre de socio. Las guardias "ninguna `admin_*` lee el dinero de los socios" (`check.mjs` y pgTAP) pasan **sin tocarse**. **Sin prueba por mutación.** |

Lo que `admin_gym_detail` no trae, a propósito: no lee `payments`, `invoices`, `invoice_balances`, `member_credits` ni `gym_plan_prices`; no devuelve nombres ni contactos; no incluye `payment_instructions` (es cómo el gimnasio le cobra a sus socios) ni la ruta del logo (solo `has_logo`). Los únicos montos son los de la suscripción a GymBrOS, que ya se mostraban. `AGENTS.md` §2.7 queda igual.

#### `20261117000002_import_preview_rapida.sql`

| # | Qué hace | Código | Problema que corrige | Test que lo cubre |
|---|---|---|---|---|
| 1 | Redefine `public.import_members_preview` con la misma firma, la misma salida y el mismo orden. Los repetidos dentro del archivo (teléfono, email, número) se buscan en tres mapas armados una sola vez antes del bucle, y la salida se acumula en un arreglo en vez de concatenar fila por fila. Las búsquedas contra `gym_members` quedaron igual (ya usan índices). | P2-05 | Costo cuadrático: con 2000 filas se acercaba o pasaba el timeout de 8 s. | `check.mjs`, bloque "P2-05" (son tests de equivalencia: también pasan con la función vieja). El revisor comparó las dos versiones sobre 300 lotes aleatorios: 300 de 300 iguales. Mutaciones: sin normalizar el número, sin el mapa de email o sin excluir la fila propia, falla. |
| 2 | En la misma función, después de autorizar y validar el lote: `private.rate_limit('import_preview:' || auth.uid(), 20, 86400)`. | P2-07 | La vista previa servía para probar teléfonos de a miles, sin tope. | `check.mjs`, bloque "P2-07": 20 llamadas pasan y la 21 da `RATE_LIMITED`. Mutación: sin el tope fallan 2 tests. |
| 3 | En la misma función: `private.audit('import.preview', …)` con solo `{rows: N}`. | P2-07 | No quedaba rastro. | `check.mjs`: quedan exactamente 20 filas de auditoría con una sola clave (`rows`) y el actor correcto. Mutación: sin la auditoría falla 1 test. |

Medición en la base local con 2000 filas (`clock_timestamp`): antes 2962,6 / 2977,8 / 3199,7 ms; después 84,2 / 79,5 / 71,2 ms. El revisor midió 4839,9 ms antes y 84,0 ms después. La salida es idéntica por md5. **Aclaración:** la auditoría había medido 10.583 ms para la versión anterior; en esta ronda el "antes" dio unos 3000 ms y los informes no explican la diferencia. No hay test de tiempo.

#### `20261117000003_ultimo_superadmin.sql`

| # | Qué hace | Código | Problema que corrige | Test que lo cubre |
|---|---|---|---|---|
| 1 | Redefine `public.admin_set_platform_staff` con la misma firma. Mantiene la autorización (superadmin con aal2), las validaciones y el bloqueo del auto-descenso. Agrega `pg_advisory_xact_lock(hashtext('platform_staff'))` antes de escribir: un cambio de equipo por vez, el segundo espera y ve lo que dejó el primero. | P2-27 | Dos superadmins que se desactivaban entre sí a la vez pasaban los dos y dejaban la plataforma sin superadmin activo. | `tools/db/concurrencia.mjs`, escenario 3: **falla sin esta migración** y pasa con ella. |
| 2 | Después de escribir, si no queda ningún superadmin activo falla con `INVALID_INPUT` (`last_superadmin`) y la transacción se deshace. | P2-27 | Ídem. | Las dos aserciones del escenario: "entra uno solo" y "siempre queda un superadmin activo". En secuencia: escenarios de `check.mjs` (no se desactiva ni se baja de rol a sí mismo; el conteo de superadmins activos nunca baja de 1). |

Esta migración no tiene informe de revisor ni prueba por mutación. No agrega protección a nivel de tabla (un `update` directo con la secret key todavía puede dejar cero superadmins) ni valida que el usuario exista (un id inexistente sigue dando el error crudo de la clave foránea, P3-23).

### 8.3 Servidor de la app

| Código | Estado | Qué se hizo | Archivos | Test |
|---|---|---|---|---|
| P1-01 | **Corregido** (ya lo estaba) | Prueba por HTTP: `POST /api/internal/deliveries` sin cabecera devolvió 401, sin redirección. Con el secreto real no se probó. | — | `route.test.ts` (ver P2-18) y `curl` contra el servidor de desarrollo. |
| P2-12 parte 2 | **Corregido** | El worker mira el error de `svc_complete_delivery` en las dos llamadas (éxito y fallo). Si no pudo marcar, registra solo el id del aviso y el código, y no lo cuenta como enviado. No relanza: un envío ya hecho no se marca como fallido. | `apps/app/src/app/api/internal/deliveries/route.ts` | Sin test propio para esa rama. |
| P2-20 | **Corregido** | `getMyGyms` lanza `getMyGyms failed: <código>` si falla la consulta de gimnasios o la de `invoice_balances`. Antes seguía con listas vacías y el socio veía "sin cuotas". | `apps/app/src/server/athlete.ts` | `apps/app/src/server/athlete.test.ts` (3 casos). Mutación: sin el `throw` fallan 2. |
| P2-14 parte 1 | **Corregido en parte** | Si `record_medical_clearance` falla con una respuesta de la base, la acción borra el archivo recién subido. Ante un corte de red **no borra** (la base pudo haber guardado el apto; arreglo del revisor). Si el borrado falla, registra la ruta (solo UUIDs) y el usuario ve igual el error de la RPC. | `apps/app/src/server/actions/medical.ts`, `apps/app/src/server/privileged/medical-storage.ts` (nuevo), `apps/app/eslint.config.mjs` | `apps/app/src/server/actions/medical.test.ts`: con RPC fallida borra la ruta subida; sin archivo, con RPC bien o con corte de red no borra. Mutaciones: sin el borrado, o sin la condición del código, falla 1 cada una. No probado contra el Storage local real. |
| P2-22 | **Corregido** | Links de "Primeros pasos": `ring-brand` → `ring-ring`. Corregida la fila "Foco visible" del documento de accesibilidad. | `apps/app/src/app/(business)/panel/[slug]/page.tsx`, `docs/accesibilidad/revision-pre-piloto.md` | Sin test. No visto en navegador. |
| P2-25 (parte app) | **Corregido** | `formatDateTime` pasó a `packages/core/src/format.ts`; se borraron `apps/app/src/lib/date-time.ts` y su test. Tres importadores actualizados, y `plan-gymbros` ahora muestra la fecha del pago con `formatDateTime` (antes cortaba la fecha en UTC). | `packages/core/src/format.ts`, `packages/core/src/format.test.ts`, `apps/app/src/app/(athlete)/avisos/page.tsx`, `panel/[slug]/reportes/exportar/route.ts`, `panel/[slug]/socios/[id]/page.tsx`, `panel/[slug]/plan-gymbros/page.tsx` | El test movido pasa en `packages/core` (78 tests). |
| P2-19 (parte app) | **Corregido** | `global-error.tsx` con su propio `<html lang="es-AR">`, texto fijo en español y botón "Reintentar". No muestra ni registra el error. | `apps/app/src/app/global-error.tsx` (nuevo) | Sin test. No se forzó un error del layout raíz. |
| P2-18 (parte app) | **Corregido en parte** | Tests de `toUserError` y del handler del worker. | `apps/app/src/lib/errors.test.ts` (nuevo, 8 casos), `apps/app/src/app/api/internal/deliveries/route.test.ts` (nuevo, 7 casos) | Los propios. Límite: la guarda de `CRON_SECRET` sin configurar no tiene un caso que falle si se la quita. |
| P3-63 (nuevo) | **Corregido** | `toUserError` buscaba el código con `in`: un `P0001` con mensaje "toString" o "constructor" devolvía una función como mensaje. Ahora usa `Object.hasOwn`. | `apps/app/src/lib/errors.ts` | `errors.test.ts`: el caso "toString" fallaba antes. Mutación: con `in` falla 1 test. |

**Aviso de `getSession()` (sin cambios de código).** Lo dispara `supabase.auth.mfa.getAuthenticatorAssuranceLevel()` llamado sin JWT en `apps/app/src/app/seguridad/mfa/page.tsx:14` y `apps/app/src/app/auth/reset/page.tsx:11`: en `auth-js` 2.119.0 lee `session.user.factors` de la cookie, y ese acceso emite el aviso en el servidor. No decide ningún permiso: en `/seguridad/mfa` solo elige qué formulario mostrar y en `/auth/reset` solo decide una redirección de comodidad. El aal2 lo exigen la base y Supabase Auth. Quien falsifique su cookie solo cambia su propia pantalla. Sale de leer el código de la librería; el aviso no se reprodujo aislando esas llamadas. El aviso sigue apareciendo en el log.

**Excepción de ESLint.** `apps/app/eslint.config.mjs` apaga `no-restricted-imports` para `src/server/actions/medical.ts`, para que pueda importar de `privileged`. Es el mismo patrón que la Admin usa con `emergency.ts`. Efecto lateral: en ese archivo tampoco rigen las otras prohibiciones de la regla (Drizzle, `pg`). Afinarlo exige tocar `packages/config`; no se hizo.

### 8.4 Panel del gimnasio

| Código | Estado | Qué se hizo | Archivos | Test |
|---|---|---|---|---|
| P1-03 (pantalla) | **Corregido** | Registrar cobro toma "Deuda total" y el monto sugerido del texto `balance_due` que devuelve `get_gym_member`. En `page.tsx` no queda `Number()` ni sumas ni el comentario `atajo`. Se borraron `debt.ts` y `debt.test.ts`. | `panel/[slug]/cobros/registrar/page.tsx`; borrados `.../registrar/debt.ts` y `.../registrar/debt.test.ts` | Sin test en JS: ya no hay lógica en JS. La suma la cubre `check.mjs` (punto 1 de la migración `…0001`). |

Lo que queda: `payment-form.tsx:36` conserva `Number(debt) > 0` solo para decidir si hay deuda (comparación, no cuenta). No se probó la pantalla con un socio de más de 24 cuotas abiertas.

Ya subido antes de esta ronda (commit `17ea7e5`): la ficha del socio no muestra un "0" suelto cuando no hay saldo a favor.

### 8.5 GymBrOS Admin

| Código | Estado | Qué se hizo | Archivos | Test |
|---|---|---|---|---|
| Ficha del gimnasio (pedido del dueño) | Hecho | La ficha muestra cinco tarjetas: **Suscripción a GymBrOS**, **Socios**, **Actividad**, **Equipo y estructura** y **Perfil público**, con las claves de `admin_gym_detail` (8.2). Una columna en 375 px, dos desde 640 px, tres desde 1280 px; la tabla de facturas SaaS se desliza en el celular. Solo conteos y datos del gimnasio; el único monto es lo que GymBrOS le cobra al gimnasio. | `apps/admin/src/app/(admin)/gimnasios/[id]/page.tsx` | E2E `04-admin`: "Fichas activas" = 2 y la ficha no muestra nombres de socios. El resto de las tarjetas no tiene test. **No vista a mano en navegador.** |
| Lista de gimnasios | Hecho | La columna "Socios activos" muestra también el tope del plan ("12 de 50"), con un dato que `admin_list_gyms` ya devolvía. | `apps/admin/src/app/(admin)/gimnasios/page.tsx` | Ninguno. |
| P2-25 (parte Admin) | **Corregido** | Auditoría y Operación (último intento e inicio de cada tarea) usan `formatDateTime` de `@gymbros/core`, con zona de Buenos Aires. | `apps/admin/src/app/(admin)/auditoria/page.tsx`, `apps/admin/src/app/(admin)/operacion/page.tsx` | El test de `formatDateTime` en `packages/core`. |
| P2-26 | **Corregido** | `requirePlatformStaff` en `cache()`: layout y página comparten una sola llamada a `my_workspaces` por pedido. | `apps/admin/src/server/guard.ts` | Typecheck (14 archivos la llaman sin argumentos). La cantidad de llamadas no se midió. |
| P2-19 (parte Admin) | **Corregido** | `global-error.tsx` igual al de la app. | `apps/admin/src/app/global-error.tsx` (nuevo) | Ninguno. |

El menú no cambió: "Gimnasios" y "Landing" ya estaban a un clic.

### 8.6 Tests de base y E2E

**pgTAP (P2-02, Corregido).** Solo tests, ninguna migración.

| Archivo | Plan | Qué suma |
|---|---|---|
| `supabase/tests/00_guardias.test.sql` | 16 → 18 | `anon` sin ningún privilegio en tablas, vistas y matviews de `public`; `anon` sin EXECUTE en funciones de `public` y `private`. |
| `supabase/tests/01_aislamiento.test.sql` | 14 → 32 | Tablas por `user_id` (`profiles`, `user_contacts`, `notifications`, `push_subscriptions`, `notification_preferences`), con caso positivo y negativo; un entrenador y un recepcionista sembrados (el entrenador no ve cuotas, pagos, imputaciones, membresías ni aptos; recepción ve plata pero no aptos; el dueño sí ve aptos); el dueño no ve avisos, contacto ni push de su socio (caso del revisor); `issue_checkin_token`, `recent_checkins`, `update_branch` y `checkin_manual` con la sucursal de otro gimnasio. |
| `supabase/tests/03_storage.test.sql` (nuevo) | 27 | Buckets `medical` y `avatars`: lectura, subida, renombrado y borrado por dueño, dueño sin MFA, otro dueño, recepción, entrenador, socio dueño del archivo, otro socio y `anon`. |

Total: 87 tests en 4 archivos (con `02_pagos`, 10, que no cambió). Verificado por mutación: 40 de 40 mutaciones del implementador y 9 de 9 del revisor hacen fallar al menos un caso. Límites: no cubre `gym-logos` ni `landing`; prueba las políticas por SQL, no la API HTTP de Storage ni las URLs firmadas; los casos de RPC por sucursal no se probaron por mutación.

**`tools/db/check.mjs` (P2-18 parte base, y los escenarios de 8.2).** De 384 a 462 OK. Además de los escenarios de las migraciones, un bloque nuevo al final cubre: `checkin_manual`, `my_workspaces`, `admin_set_platform_staff`, la regla del último superadmin en secuencia, `admin_list_platform_staff` y `admin_list_access_grants`. Los escenarios viejos de push usaban `push.example.com` y pasaron a un endpoint de FCM.

**`tools/db/concurrencia.mjs` (P2-27, P3-16).** De 4 a 6 OK: escenario nuevo de dos superadmins que se desactivan a la vez (borra sus dos usuarios de prueba al terminar).

**E2E.** De 9 a 13 tests. Ningún test existente se debilitó y no quedó ningún `test.fixme`.

| Spec | Test nuevo | Hallazgos que cubre |
|---|---|---|
| `e2e/01-dueno-y-socio.spec.ts` | El dueño pausa y reanuda el plan y anula un pago desde la ficha | P1-04, P1-07 |
| `e2e/04-admin.spec.ts` | Superadmin: `/planes`, ficha con "Fichas activas" = 2 y sin nombres de socios, dos cobros parciales (saldo 6.000 y después 3.000), 404 en español y "Salir" | P1-05, P1-06, P2-10, P2-19, ficha del gimnasio |
| `e2e/06-landing.spec.ts` | Una página que no existe muestra el 404 en español (con sesión: sin sesión el proxy redirige a `/login`) | P2-19 |
| `e2e/07-recuperar-contrasena.spec.ts` (nuevo) | Recuperar la contraseña con el segundo factor activo | P1-02 |

Infraestructura de los E2E: `playwright.config.ts` y `e2e/ayuda.ts` aceptan `E2E_APP_PORT` y `E2E_ADMIN_PORT` (por defecto 3000 y 3001; sin definirlas no cambia nada). Se agregaron porque el dueño tenía servidores de desarrollo abiertos en 3000 y 3001 y no se cerraron; la corrida fue contra `next start` en 3100 y 3101.

Límites: los E2E nuevos no se verificaron por mutación (no consta que fallen sin su arreglo). La pantalla de error (`error.tsx` y `global-error.tsx`) no tiene E2E.

### 8.7 Páginas legales con los textos del dueño

- `/legal/terminos` y `/legal/privacidad` publican los textos definitivos que entregó el dueño: **Términos y condiciones v1.0** y **Política de privacidad v1.0**, con "Vigencia Noviembre de 2026" y contacto `info@gymbros.ar`.
- A la Política se le agregó una frase, tras comparar con la política de un competidor: "GymBrOS no procesa pagos con tarjeta ni guarda datos bancarios de los socios. Solo conserva el registro del pago que carga el gimnasio: monto, medio y fecha." El archivo fuente del dueño no se tocó.
- Archivos: `apps/app/src/app/(public)/legal/terminos/page.tsx`, `apps/app/src/app/(public)/legal/privacidad/page.tsx`.
- Tests: ninguno propio. Según el resumen de la ronda se miraron a mano a 375 px, sin errores de consola. Este cambio no tiene informe de revisor.
- **Pendiente del dueño para la Política:** lista de proveedores con su país, plazo de conservación en meses y días de preaviso de cambios.
- **`TERMS_VERSION` y `PRIVACY_VERSION` tienen que valer "1.0" en staging y producción.** Hoy local y CI usan "1", y el código cae en `2026-11-01` si la variable no está.

### 8.8 Dominio

- El dueño eligió **`gymbros.ar`** (en proceso de compra): la app en `app.gymbros.ar` y la Admin en `admin.gymbros.ar`.
- El valor por defecto de `SUPPORT_EMAIL` pasó a `info@gymbros.ar` (`apps/app/src/lib/support.ts`); se puede cambiar con `NEXT_PUBLIC_SUPPORT_EMAIL`. No quedan apariciones de `gymbros.app` en `apps/` ni en `packages/`.
- Nada de DNS, Vercel ni Cloudflare se configuró: eso lo hace el dueño cuando tenga el dominio.

### 8.9 Archivos de la segunda ronda

Tomado de `git status --short` (sin `Logos/` ni `docs/auditorias/`).

Modificados (31):

```
apps/admin/src/app/(admin)/auditoria/page.tsx
apps/admin/src/app/(admin)/gimnasios/[id]/page.tsx
apps/admin/src/app/(admin)/gimnasios/page.tsx
apps/admin/src/app/(admin)/operacion/page.tsx
apps/admin/src/server/guard.ts
apps/app/eslint.config.mjs
apps/app/src/app/(athlete)/avisos/page.tsx
apps/app/src/app/(business)/panel/[slug]/cobros/registrar/page.tsx
apps/app/src/app/(business)/panel/[slug]/page.tsx
apps/app/src/app/(business)/panel/[slug]/plan-gymbros/page.tsx
apps/app/src/app/(business)/panel/[slug]/reportes/exportar/route.ts
apps/app/src/app/(business)/panel/[slug]/socios/[id]/page.tsx
apps/app/src/app/(public)/legal/privacidad/page.tsx
apps/app/src/app/(public)/legal/terminos/page.tsx
apps/app/src/app/api/internal/deliveries/route.ts
apps/app/src/lib/errors.ts
apps/app/src/lib/support.ts
apps/app/src/server/actions/medical.ts
apps/app/src/server/athlete.ts
docs/accesibilidad/revision-pre-piloto.md
e2e/01-dueno-y-socio.spec.ts
e2e/04-admin.spec.ts
e2e/06-landing.spec.ts
e2e/ayuda.ts
packages/core/src/format.test.ts
packages/core/src/format.ts
playwright.config.ts
supabase/tests/00_guardias.test.sql
supabase/tests/01_aislamiento.test.sql
tools/db/check.mjs
tools/db/concurrencia.mjs
```

Borrados (4):

```
apps/app/src/app/(business)/panel/[slug]/cobros/registrar/debt.test.ts
apps/app/src/app/(business)/panel/[slug]/cobros/registrar/debt.ts
apps/app/src/lib/date-time.test.ts
apps/app/src/lib/date-time.ts
```

Nuevos (12):

```
apps/admin/src/app/global-error.tsx
apps/app/src/app/api/internal/deliveries/route.test.ts
apps/app/src/app/global-error.tsx
apps/app/src/lib/errors.test.ts
apps/app/src/server/actions/medical.test.ts
apps/app/src/server/athlete.test.ts
apps/app/src/server/privileged/medical-storage.ts
e2e/07-recuperar-contrasena.spec.ts
supabase/migrations/20261117000001_plan_de_mejoras_rpc.sql
supabase/migrations/20261117000002_import_preview_rapida.sql
supabase/migrations/20261117000003_ultimo_superadmin.sql
supabase/tests/03_storage.test.sql
```

Además quedaron modificados, por esta actualización, `docs/auditorias/AUDITORIA-INTEGRAL.md` y `docs/auditorias/CAMBIOS-REALIZADOS.md`. Otros pasos de la misma ronda dejaron modificados, en paralelo, `README.md`, `docs/planes/estado.md`, `docs/auditorias/PLAN-DE-MEJORAS.md`, `docs/auditorias/DEPENDENCIAS-Y-SEGURIDAD.md`, `docs/implementacion-v1/03_BASE_DE_DATOS_Y_RPC.md` y `docs/operacion/facturacion-saas.md`: no están en la lista de arriba ni se revisaron acá. `packages/db/src/database.types.ts` no cambió.

### 8.10 Pruebas: primera ronda contra segunda ronda

Corrida final sin caché, con todo aplicado en la base local.

| Verificación | Primera ronda | Segunda ronda |
|---|---|---|
| `pnpm lint` / `pnpm typecheck` | pasa | pasa |
| `pnpm test` | 111: core 77, crypto 11, app 21, admin 2 | 131: core 78, crypto 12, app 39 (9 archivos), admin 2 |
| `pnpm db:check` (PGlite) | 384 OK | 462 OK, 0 fallas |
| `pnpm db:types:local` | sin cambios | sin cambios |
| `supabase test db` (pgTAP) | 40 en 3 archivos | 87 en 4 archivos, PASS |
| `node tools/db/concurrencia.mjs` | 4 OK | 6 OK |
| `pnpm build` | pasa | pasa |
| E2E (Playwright + axe) | 9 de 9 (3,4 min) | 13 de 13 (4,9 min), contra `next start` en los puertos 3100 y 3101 |

Notas:

- Los informes de la ronda no dicen de dónde sale el test 12 de `crypto`; la segunda ronda no tocó ese paquete.
- La base local no se reseteó entre agentes. La migración `…0003` se escribió después de los informes de E2E que constan por grupo; los 13 de 13 son los del resumen final de la ronda, "con todo aplicado".

**No verificado en esta ronda:**

- `supabase db reset` desde cero en Postgres real (PGlite sí aplica todas las migraciones desde cero).
- Las pantallas nuevas de la Admin vistas a mano en navegador (la ficha del gimnasio está cubierta por E2E solo en su conteo).
- `rotate-keys --verify`.
- Nada en staging.
- El CI de GitHub: no se pudo consultar (`gh` sin sesión).
- A mano en navegador, según el resumen de la ronda y sin informe detallado, se miraron: ficha del socio (anular, pausar), registrar cobro, vista a 375 px y páginas legales (375 px, sin errores de consola).

### 8.11 Cambios de comportamiento que el dueño tiene que conocer

**Orden de despliegue (importante).** Las migraciones `20261117000001` a `…0003` tienen que estar aplicadas **antes** de desplegar el código nuevo:

- Pantalla de cobro contra una base sin `balance_due`: no rompe, pero muestra "sin deuda" y no sugiere monto. Informa mal.
- Ficha del gimnasio en la Admin contra una base sin la migración `…0001`: falla al leer `staff_by_role` y cae en la pantalla de error.

**Base de datos**

- **Tope de 20 vistas previas de importación por usuario por día.** La ventana es fija, de 24 h en UTC: se reinicia a las 21:00 de Argentina. Un recepcionista que corrige y vuelve a subir la planilla muchas veces el mismo día lo puede tocar; le corresponde el mensaje "Demasiados intentos. Esperá un momento y probá de nuevo." (no se vio en la pantalla de importación), aunque en este caso la espera es hasta el reinicio de la ventana. Una llamada rechazada por el tope no deja fila de auditoría.
- Cada vista previa escribe una fila en `audit_logs` (`import.preview`, solo con la cantidad de filas). Esa acción no tiene etiqueta propia en las pantallas de auditoría: se ve el código crudo.
- **Al aplicar la migración `…0001` se borran las suscripciones de push con host fuera de la lista.** Ese navegador deja de recibir push hasta que se vuelva a suscribir, y si su servicio no está en la lista (FCM, Mozilla, Windows, Apple) no va a poder. No se puede deshacer.
- **Un período SaaS anulado se puede volver a emitir.** Dos facturas vigentes para el mismo período siguen sin poder existir. Si dos personas emiten el mismo período a la vez, la segunda ve un error genérico (índice único) en vez de "ya existe".
- **No se puede dejar la plataforma sin superadmin.** Un cambio de equipo que dejaría cero superadmins activos ahora devuelve error, también si dos superadmins se desactivan entre sí a la vez. No protege contra un cambio directo en la base con la secret key.
- Los avisos que quedaban trabados en `sending` con los 5 intentos gastados pasan a `failed` en la siguiente corrida del worker: van a aparecer en el contador de fallidos de la Admin.

**App**

- **Las fallas de lectura del socio ahora muestran la pantalla de error.** Si falla la consulta de gimnasios o de cuotas, `/inicio`, `/cuotas`, `/buscar` y `/g/[slug]` (las cuatro páginas del deportista que usan `getMyGyms`) muestran "Algo salió mal" con "Reintentar", en vez de "sin cuotas". Es lo buscado.
- Si falla el guardado del apto en la base, el archivo recién subido se borra. Tras un corte de red puede quedar un archivo huérfano (se prefirió eso a borrar un apto que quizá sí se guardó).
- `plan-gymbros` muestra fecha **y hora** del pago (antes solo la fecha). Auditoría y Operación de la Admin pasan a hora de Buenos Aires.
- "Deuda total" en registrar cobro ahora cuenta todas las cuotas abiertas, no solo las primeras 24.
- Un fallo del layout raíz muestra una pantalla en español con "Reintentar" en las dos apps.
- El contacto de soporte por defecto es `info@gymbros.ar`.

**Admin**

- La ficha de cada gimnasio muestra mucha más información (cinco tarjetas), siempre conteos y datos del gimnasio: nunca precios del gimnasio, plata de los socios ni datos personales.
- "Última acción del equipo" sale de la auditoría con actor "usuario": no cuenta tareas programadas. **No verificado:** si un acceso de emergencia de la plataforma dentro de un gimnasio se cuenta como actividad de ese gimnasio.
- La lista de gimnasios muestra "socios activos de tope" (por ejemplo "12 de 50").

**Operación**

- Con servidores de desarrollo abiertos en 3000 y 3001, `npx playwright test` a secas los reutiliza y el spec de la Admin no prueba el Access real. Usar `E2E_APP_PORT` y `E2E_ADMIN_PORT`, o cerrar esos servidores.
- Variables a cargar en staging y producción: `TERMS_VERSION=1.0` y `PRIVACY_VERSION=1.0`.

### 8.12 Pendientes después de la segunda ronda

**Esperan una decisión del dueño**

| Código | Qué falta |
|---|---|
| P2-04 | Qué se cobra al reanudar una pausa o mover una baja. |
| P2-06 | Tope de 120 búsquedas de socios por hora. |
| P2-08 parte 2 | Qué pasa al anular una factura SaaS que ya tiene pagos (DEC-06). |
| P2-09 | Qué acciones de la Admin piden código TOTP de nuevo. |
| P2-11 | Límite propio o captcha en el login; SMTP propio. |
| P2-14 parte 2 | Plazo de retención de los archivos del apto (DEC-09). |
| P2-16 | Frecuencia del simulacro de restore y dónde se anota. |
| Política de privacidad | Lista de proveedores con país, plazo de conservación en meses, días de preaviso. |

**Se pueden hacer sin consultar**

| Código | Qué falta |
|---|---|
| P2-16 | Correr `rotate-keys --verify` contra la base local. |
| P2-18 | Tests de la mayoría de las Server Actions y de los demás Route Handlers; E2E de la pantalla de error; guardia que cruce `pg_proc` contra `check.mjs`. |
| P2-02 (límite) | Tests de Storage para `gym-logos` y `landing`. |
| P2-22 (resto) | Medir los tres `ring-brand` que quedan: `panel/[slug]/layout.tsx:63`, `panel-nav.tsx:22` y `checkin/kiosk.tsx:103`. |
| P2-26 | Medir la cantidad de llamadas a `my_workspaces`. |
| P2-05 | Medir `import_members_commit` con 2000 filas. |
| P2-08 | Devolver `ALREADY_EXISTS` en vez del error crudo cuando dos emisiones del mismo período chocan. |
| P2-27 (resto) | Protección a nivel de tabla y validar que el usuario exista (P3-23). Revisar si `docs/operacion/alta-de-equipo.md` necesita ajuste (no se revisó). |
| P3-16 | Las tres carreras que faltan; que `concurrencia.mjs` borre el usuario `conc-<id>@tap.test` que deja en cada corrida. |
| P3-60 | Revisar que `README.md` y `docs/planes/estado.md` hayan quedado con los conteos de esta ronda (462, 87, 13 y 131): al cierre de esta sección ya figuran así en el árbol de trabajo, por otro paso de la misma ronda. Siguen sin revisar el 58 de `supabase/tests/00_guardias.test.sql:2`, los 278 de `docs/operacion/00_LEEME.md` y `docs/seguridad/revision-pre-piloto.md`, y la rotación de las claves no criptográficas. |
| Auditoría | Etiqueta legible para `import.preview` en las pantallas de auditoría. |
| P1-03 (resto) | Opcional: quitar el `Number(debt) > 0` de `payment-form.tsx`. |
| Documentos | `PLAN-DE-MEJORAS.md` y `DEPENDENCIAS-Y-SEGURIDAD.md` los actualiza otro paso de esta misma ronda (ya figuran modificados en el árbol de trabajo). Un control cruzado posterior comparó los 97 códigos entre los cuatro documentos: los estados y el código P2-27 coinciden. |

Los 49 P3 pendientes no se tocaron.

### 8.13 Cómo revertir la segunda ronda

La segunda ronda está sin commitear: revertir es descartar cambios del árbol de trabajo. **`git restore` y `git clean` no se pueden deshacer.**

**Código**

```bash
# 1. Archivos modificados y borrados: vuelven a la versión del último commit
#    (esto también recupera debt.ts, debt.test.ts, date-time.ts y date-time.test.ts)
git restore apps packages e2e playwright.config.ts supabase/tests tools docs/accesibilidad

# 2. Archivos nuevos: mirar primero qué se borraría (-n no borra nada)
git clean -n apps e2e supabase/migrations supabase/tests

# 3. Si la lista es la de "Nuevos" de la sección 8.9, borrar de verdad
git clean -f apps e2e supabase/migrations supabase/tests
```

- No correr `git clean` en la raíz: borraría `Logos/`.
- No incluir `docs/auditorias` en el `git restore` si se quieren conservar estos documentos actualizados.
- Para revertir un solo arreglo: `git restore <archivo>` con los archivos de su fila y borrar a mano sus archivos nuevos. Archivos compartidos por varios arreglos: `tools/db/check.mjs`, `supabase/migrations/20261117000001_plan_de_mejoras_rpc.sql`, `apps/app/src/app/api/internal/deliveries/route.ts` y `e2e/04-admin.spec.ts`.
- Dependencias entre cambios:
  - Si se revierte la migración `…0001`, hay que revertir también la pantalla de cobro (necesita `balance_due`), la ficha del gimnasio de la Admin (necesita las claves nuevas), `tools/db/check.mjs` y el test nuevo de `e2e/04`.
  - Si se revierte la migración `…0002`, hay que revertir los bloques "P2-05" y "P2-07" de `check.mjs`.
  - Si se revierte la migración `…0003`, el escenario 3 de `tools/db/concurrencia.mjs` vuelve a fallar.
  - `formatDateTime`: revertir `packages/core/src/format.ts` obliga a revertir sus siete importadores (cuatro en la app y tres en la Admin, incluida la ficha del gimnasio).

**Base de datos local**

Las tres migraciones están aplicadas solo en el Supabase local. Lo que cambiaron:

- Redefinieron 7 funciones: `get_gym_member`, `save_push_subscription`, `svc_claim_deliveries`, `admin_issue_saas_invoice`, `admin_gym_detail`, `import_members_preview` y `admin_set_platform_staff`.
- Cambiaron una restricción: en `saas_invoices`, la restricción única por el índice único parcial.
- **Borraron datos:** las suscripciones de push con host fuera de la lista. Eso no se recupera (en local son datos de demo).

Dos formas de volver atrás:

1. **La simple (borra los datos de demo locales):** borrar los tres archivos de migración y correr `supabase db reset`.
2. **Sin perder datos locales (a mano, no probada):** volver a ejecutar la definición anterior de cada una de las 7 funciones (está en la última migración previa que define cada una), borrar el índice `saas_invoices_one_live_per_period` y volver a crear la restricción única sobre `(gym_id, period_start)` (va a fallar si ya se reemitió un período anulado: hay dos filas con el mismo período), ejecutar `call private.apply_grants();` y marcar las tres migraciones como no aplicadas en el historial **local**.

Advertencias:

- El CLI de Supabase está enlazado a `gymbros-staging`. Los comandos de historial (`supabase migration repair`, `supabase db push`) apuntan por defecto al proyecto enlazado: para la base local hay que indicar `--local` y revisar el comando antes de ejecutarlo.
- Volver a la versión anterior de `admin_set_platform_staff` reabre P2-27; la de `save_push_subscription` reabre el SSRF ciego de P2-13; la de `import_members_preview` reabre P2-05 y P2-07.
- En staging y producción no hay nada que revertir: ninguna de las tres se aplicó ahí. Una vez aplicadas, no se editan: se corrigen con una migración nueva (`AGENTS.md` §3).
