# Auditoría integral de GymBrOS

Fecha: 11/11/2026 · Rama auditada: `feat/landing` · Nada tocado en staging ni en producción.

> **Actualizado tras la segunda ronda (ejecución del plan), 11/11/2026.**
> La primera ronda (auditoría y correcciones) ya está commiteada y subida (commits `2e064c2` a `17ea7e5`). La segunda ronda está **sin commitear** y sus tres migraciones (`20261117000001`, `20261117000002`, `20261117000003`) están aplicadas **solo en la base local**.
> Donde una ficha cambió de estado figura "Estado (segunda ronda)" y, debajo, el estado anterior marcado como reemplazado. Hay dos hallazgos nuevos: **P2-27** (último superadmin bajo concurrencia) y **P3-63** (`toUserError`). El detalle de los cambios está en `CAMBIOS-REALIZADOS.md` §8.

Etiquetas que usa este documento:

- **Confirmado**: el verificador lo comprobó en el código vivo o en la base local.
- **Probable**: sale de leer el código; no se reprodujo en ejecución.
- **Potencial**: riesgo que depende de una condición que no se pudo comprobar.
- **Recomendación**: mejora sugerida, no un defecto.
- **Corregido** / **Corregido en parte** / **Pendiente**: estado del arreglo en el árbol de trabajo. "Corregido" quiere decir que el cambio está escrito y pasó lint, typecheck, tests y build. No quiere decir que se probó a mano en un navegador: salvo lo poco que se aclara en §6, eso no se hizo.

---

## 1. Estado general

GymBrOS está bien parado en lo que más importa para un sistema con datos de varios gimnasios: no se encontró ninguna fuga de datos entre gimnasios ni entre socios, ni forma de que un rol menor escale a dueño, ni secretos en el repositorio. **No hay ningún hallazgo P0.**

Lo sólido (comprobado contra la base local y el código): el aislamiento por gimnasio en la base (RLS en las 42 tablas, los clientes solo leen, toda escritura pasa por una RPC que valida rol y MFA), el núcleo de dinero (pagos idempotentes, imputación FIFO, anulaciones, registros inmutables, emisión de cuotas sin duplicados), el cifrado por campo de teléfonos, emails y aptos, y la regla de que la Admin no lee el dinero de los socios.

Lo que no estaba bien: siete funciones visibles estaban rotas o a medio hacer (P1). Las más serias: en producción no habría salido ningún aviso por email ni push; la pantalla de cobro sugería cobrar cuotas ya anuladas; no había forma de anular un pago mal cargado ni de reanudar una pausa; el staff no podía recuperar una contraseña olvidada; y dos pantallas de la Admin fallaban (Planes y el segundo cobro parcial de una factura).

Tras deduplicar los 113 hallazgos brutos quedaron 95 hallazgos únicos (7 P1, 26 P2 y 62 P3), más 1 descartado por el verificador. La segunda ronda sumó 2 que encontraron los tests nuevos: hoy son **97 hallazgos únicos: 7 P1, 27 P2 y 63 P3**.

**Estado tras la segunda ronda:**

| Estado | Total | P1 | P2 | P3 |
|---|---|---|---|---|
| **Corregido** | 35 | 7 | 19 | 9 |
| **Corregido en parte** | 9 | 0 | 4 | 5 |
| **Pendiente** | 53 | 0 | 4 | 49 |

- Los 7 P1 quedaron **Corregido**, y los cinco que no tenían prueba de punta a punta ahora tienen un E2E que pasa.
- Los 4 P2 **Pendiente** esperan una decisión del dueño: qué se cobra al reanudar una pausa (P2-04), tope de búsquedas (P2-06), qué acciones de la Admin piden código (P2-09) y captcha o límite propio en el login (P2-11).
- Los 4 P2 **Corregido en parte**: P2-08 (falta la regla de anulación de facturas con pagos, DEC-06), P2-14 (falta el plazo de retención de aptos, DEC-09), P2-16 (falta correr `--verify` y definir la frecuencia del simulacro) y P2-18 (la mayoría de las Server Actions sigue sin test).
- Estado tras la primera ronda (reemplazado): 21 Corregido (5 P1, 8 P2, 8 P3), 14 Corregido en parte (2 P1, 8 P2, 4 P3) y 60 Pendiente (10 P2 y 50 P3), sobre 95.

Lo que **no se pudo verificar** y por lo tanto no se declara seguro: la configuración real de staging (Auth, esquemas expuestos por la API, Vault, cron), todo lo de producción (no existe todavía), Vercel, Cloudflare Access real, envíos reales por Resend y push, la protección de ramas en GitHub y el CI con estos cambios. El E2E automático pasó 13 de 13 en la segunda ronda y ahora sí recorre los P1 corregidos, pero las pantallas nuevas de la segunda ronda (ficha del gimnasio en la Admin, `global-error.tsx`, anillo de foco) no se miraron a mano en un navegador. Tampoco se corrió `supabase db reset` desde cero en Postgres real. Los P3 originales no pasaron por el verificador.

---

## 2. Alcance, método y límites

**Alcance.** Todo el monorepo: `apps/app` (socios y panel del gimnasio), `apps/admin` (equipo de GymBrOS), `packages/*`, `supabase/` (migraciones, tests, configuración local), `tools/`, `e2e/`, CI y documentación operativa.

**Método.**

1. Diez auditores en solo lectura, uno por área: RLS, RPC del gimnasio, RPC de la Admin, integridad y concurrencia, autenticación de la app, datos sensibles e integraciones, Admin, UX y accesibilidad, arquitectura y rendimiento, infraestructura y pruebas.
2. Un verificador adversarial por cada hallazgo P0–P2: intentó refutarlo, corrigió evidencia, prioridad y solución. Cuando el verificador corrigió algo, este documento usa la versión del verificador.
3. Seis agentes de corrección en zonas de archivos disjuntas, y un revisor adversarial por zona.
4. Corrida completa de las suites antes y después (resultados en §5.8).
5. Segunda ronda (ejecución del plan de mejoras): seis grupos de corrección (base, importación, tests de base, servidor de la app, pantalla de cobro, Admin) más un grupo de E2E, cada uno con su revisor adversarial y, donde se pudo, prueba por mutación (cambiar el arreglo y ver que el test falla). La migración `20261117000003` (último superadmin) se escribió después y **no tiene informe de revisor**: su evidencia es el escenario de `tools/db/concurrencia.mjs`.

**Límites.**

- Los **P3 originales no fueron verificados** (53 de los 62; los otros 9 son hallazgos que el verificador bajó desde P2 y sí están verificados). Tomarlos como reporte de un solo auditor.
- La fase de auditoría fue de solo lectura: muchos hallazgos salen de leer el código y las definiciones vivas de la base local, no de reproducirlos. Cada ficha lo aclara con **Confirmado** o **Probable**.
- Parte de la verificación se hizo con Docker apagado; en esos casos la evidencia son las migraciones y no `pg_get_functiondef`.
- La base local tiene muy pocos datos (14 socios, 13 cuotas): los `EXPLAIN` no son representativos y no se usan como evidencia de rendimiento.
- No se aplicó ninguna actualización de dependencias.
- El entorno fue Windows 11, Node v26.13.0 (el repo pide >= 24), pnpm 10.34.9 vía `npx`, Supabase CLI 3.0.0 y Supabase local en Docker. El CLI está enlazado al proyecto remoto `gymbros-staging`, pero todos los comandos corrieron contra el stack local.

---

## 3. Mapa del sistema

### 3.1 Módulos

| Módulo | Qué es | Notas comprobadas |
|---|---|---|
| `apps/app` | PWA del socio y panel del gimnasio (Next.js 16.4.5, `proxy.ts`) | Server Components por defecto; 46 archivos `'use client'`, todos con interactividad real. Única ruta de API: `api/internal/deliveries` |
| `apps/admin` | Panel del equipo de GymBrOS | Detrás de Cloudflare Access + sesión + aal2. No usa la secret key. 27 a 30 RPC `admin_*` según el conteo de cada auditor, todas con `assert_platform_role` |
| `packages/core` | Esquemas Zod, formato, landing, plantillas de avisos | 78 tests (77 en la primera ronda; se sumó el de `formatDateTime`) |
| `packages/crypto` | AES-256-GCM por campo + índice ciego HMAC | `import 'server-only'`; 12 tests en la corrida de la segunda ronda (11 en la primera; los informes no dicen de dónde sale el test 12 y la segunda ronda no tocó este paquete) |
| `packages/db` | Tipos generados | 100 funciones en `public`; 76 devuelven `Json` |
| `packages/ui` | Componentes shadcn/ui y tokens | Compartido por las dos apps |
| `supabase/` | Migraciones, pgTAP, `config.toml` (solo local) | 42 tablas con RLS, 3 vistas `security_invoker`, 8 jobs de pg_cron |
| `tools/` | `db/check.mjs` (PGlite), `db/concurrencia.mjs`, `keys/rotate.mts`, scripts de demo | |
| `e2e/` | 7 specs de Playwright + axe | 13 tests (6 specs y 9 tests en la primera ronda) |

### 3.2 Integraciones reales

| Integración | Para qué se usa | Estado comprobado |
|---|---|---|
| Supabase Auth (GoTrue) | Login con email y contraseña, MFA TOTP, recuperación, confirmación | Local v2.197.0. Configuración de producción no versionada (P3-62) |
| Supabase Postgres + PostgREST | Datos y RPC | Local, PostgreSQL 17.11. Expone `public` y `graphql_public` |
| Supabase Storage | Buckets `medical` y `avatars` (privados), `gym-logos` y `landing` (públicos por diseño) | Políticas leídas. Desde la segunda ronda, `medical` y `avatars` tienen test de acceso cruzado (`supabase/tests/03_storage.test.sql`, P2-02); `gym-logos` y `landing` no |
| pg_cron + pg_net + Vault | 8 jobs; el de avisos llama por HTTP al worker de la app | En local Vault está vacío: el job no llega a ningún lado |
| Google OAuth | Botón "Entrar con Google" | **No configurado** en local ni probado (P3-35, tarea humana H-05) |
| Cloudflare Access | Primera capa de la Admin (JWT verificado con `jose`) | Solo probado con un emisor falso en E2E; el real no se pudo ver |
| Resend | Emails de avisos e invitaciones | Sin clave en local: los avisos quedan `skipped`. Envío real no probado |
| web-push (VAPID) | Push "Tenés un aviso nuevo" | Sin claves en local. Envío real no probado |
| PWA (manifest + service worker) | Instalación y push | El service worker no cachea nada. Instalación en dispositivo no probada |
| GitHub Actions, Dependabot, gitleaks | CI | Workflow leído; no se corrió el CI ni se vio la configuración del repo en GitHub |
| Vercel | Hosting previsto | No hay `vercel.json` ni workflow de deploy (T55 no existe en el repo) |
| Sentry | Monitoreo previsto | **No existe** (P3-41) |

### 3.3 Flujos críticos

1. **Alta e ingreso**: signup, confirmación por email, onboarding, MFA obligatorio para staff.
2. **Vínculo socio–ficha**: solo por invitación con token o por aprobación del staff a un pedido de ingreso. No hay vínculo automático por teléfono.
3. **Membresía y cuotas**: `create_membership`, emisión diaria por cron, pausa, baja, recargo por mora.
4. **Cobro**: `register_payment` (idempotente, FIFO, saldo a favor), anulación de pago y de cuota.
5. **Check-in**: QR del kiosco (token de 45 s) + `checkin_by_qr`, o check-in manual.
6. **Avisos**: las RPC encolan en `notification_deliveries`; pg_cron llama cada minuto al worker, que envía por Resend o web-push.
7. **Importación de socios** por CSV con vista previa.
8. **Apto físico**: subida cifrada, descarga solo del dueño y auditada.
9. **Admin**: gimnasios, planes SaaS, facturación SaaS, acceso de emergencia, landing.

### 3.4 Zonas de regresión

Son los lugares donde un cambio chico puede romper algo que hoy anda, y por eso conviene correr toda la suite al tocarlos:

- `private.apply_grants` (cambió en esta auditoría): una política RLS nueva que use un helper de `private` fuera de la lista de 7 falla con "permission denied".
- `apps/app/src/proxy.ts`: todo lo que se agregue bajo `/api/internal/` queda sin redirección al login y tiene que validar su propio secreto.
- `apps/app/src/server/workspaces.ts` (cambió): ahora lanza error si falla `my_workspaces`. Afecta login, `auth/callback`, `auth/confirm` y onboarding.
- Los dos `loading.tsx` nuevos: cambian de 404 a 200 la respuesta de los `notFound()` de las páginas (no los de los layouts). El test de aislamiento `e2e/03` depende del texto de `not-found.tsx` (pasó en la corrida posterior).
- Modelo de períodos de cuotas (`periods_emitted`, `unique (membership_id, period_index)`): cualquier arreglo de P2-04 toca dinero.
- `tools/keys/rotate.mts` y los dos runbooks de `docs/operacion`: procedimientos manuales que todavía no corrieron contra un proyecto real.
- (Segunda ronda) `get_gym_member.balance_due` y las 16 claves nuevas de `admin_gym_detail`: la pantalla de cobro y la ficha del gimnasio de la Admin dependen de la migración `20261117000001`. Si el código sale antes que la migración, el cobro muestra "sin deuda" y la ficha de la Admin cae en la pantalla de error.
- (Segunda ronda) `apps/app/src/server/athlete.ts`: `getMyGyms` ahora lanza si falla una consulta; la usan cuatro páginas de `(athlete)`.
- (Segunda ronda) `apps/admin/src/server/guard.ts`: `requirePlatformStaff` va en `cache()`; la llaman 14 archivos sin argumentos.
- (Segunda ronda) `tools/db/check.mjs`: el bloque final (`cov*`) asume que al llegar ahí hay dos superadmins activos; un bloque nuevo que cambie eso tiene que ir antes o reordenarse.

---

## 4. Hallazgos por prioridad

Cada ficha de P1 y P2 trae: módulo, descripción, evidencia, impacto, riesgo y confianza, solución, complejidad, dependencias, criterio de aceptación y estado. Los ids entre paréntesis son los del reporte bruto.

### 4.1 P1 (7)

#### P1-01 · El worker de avisos era inalcanzable: no salía ningún email ni push

- **Ids originales:** app-auth#0, app-datos#0
- **Módulo:** `apps/app/src/proxy.ts` · `api/internal/deliveries`
- **Descripción:** pg_cron llama por HTTP a `POST /api/internal/deliveries` con un `Authorization: Bearer` y sin cookies. La ruta no estaba entre los prefijos públicos del proxy, así que el proxy respondía con una redirección a `/login` antes de que el handler pudiera validar el secreto. El worker nunca corría.
- **Evidencia:** `apps/app/src/proxy.ts:9` (lista `PUBLIC_PREFIXES` sin `/api/internal/`), `:75-84` (redirección sin sesión), `:91-94` (el matcher no excluye `/api`). `apps/app/src/app/api/internal/deliveries/route.ts:29-33` y `:137-138` (única autenticación: `CRON_SECRET` con `timingSafeEqual`). `supabase/migrations/20261110000009_cron_storage.sql:25-36` (el job solo manda `Content-Type` y `Authorization`). Un auditor obtuvo un 307 con `curl` en local; el verificador no pudo repetirlo porque el servidor estaba apagado. Ningún E2E cubre la ruta.
- **Impacto técnico:** los avisos quedaban en `pending` para siempre; como nadie los reclamaba, tampoco pasaban a `failed` ni aparecían en el contador de fallidos de la Admin.
- **Impacto funcional:** en staging o producción los socios no habrían recibido avisos de vencimiento ni los dueños el resumen semanal. Falla silenciosa. Las invitaciones de staff no se veían afectadas (salen por otro camino).
- **Riesgo y confianza:** alto para el producto, sin fuga ni pérdida de datos. **Confirmado** por lectura de código; el 307 no se reprodujo en la verificación.
- **Solución aplicada:** se agregó `'/api/internal/'` a `PUBLIC_PREFIXES` con un comentario, y se exportó `isPublic` para el test.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** al desplegar en un entorno con cola acumulada salen de golpe todos los avisos viejos: conviene depurar la cola antes. Todo lo que se agregue bajo `/api/internal/` queda fuera de la redirección.
- **Criterio de aceptación:** `POST /api/internal/deliveries` sin cabecera devuelve 401 (no 307); con el secreto correcto devuelve 200 con `{claimed, ok}`; las rutas privadas siguen redirigiendo al login.
- **Estado (segunda ronda):** **Corregido** en `apps/app/src/proxy.ts`, con `apps/app/src/proxy.test.ts` y, desde la segunda ronda, `apps/app/src/app/api/internal/deliveries/route.test.ts` (7 casos: sin cabecera, secreto incorrecto, sin "Bearer", `CRON_SECRET` sin configurar, `isPublic` y secreto correcto con lote vacío). Probado por HTTP contra el servidor de desarrollo: `POST /api/internal/deliveries` sin cabecera devuelve **401, sin redirección**. **No verificado:** la llamada con el secreto real, ni el envío real por Resend o push. Límite del test anotado por el revisor: la guarda `!!process.env.CRON_SECRET` no tiene un caso que falle si se la quita.
- **Estado tras la primera ronda (reemplazado):** Corregido, sin el 401 real por HTTP verificado.

#### P1-02 · El staff con MFA no puede recuperar una contraseña olvidada

- **Ids originales:** app-auth#1
- **Módulo:** `apps/app/src/server/actions/auth.ts` · `apps/app/src/app/auth/reset`
- **Descripción:** el link de recuperación crea una sesión aal1 y lleva a `/auth/reset`, que llama a `updateUser({ password })`. GoTrue rechaza el cambio de contraseña si el usuario tiene un factor verificado y la sesión no es aal2. Como el MFA es obligatorio para todo el staff, cualquier dueño, recepcionista o entrenador quedaba trabado, y además veía el mensaje equivocado "El link venció".
- **Evidencia:** `apps/app/src/server/actions/auth.ts:96-103` (cualquier error se traduce igual) y `:84-86`. `apps/app/src/app/auth/confirm/route.ts:18-24`. `apps/app/src/app/auth/reset/page.tsx:6-13`. `apps/app/src/proxy.ts:9` y `:75`. El binario de GoTrue local (v2.197.0) contiene el texto "AAL2 session is required to update email or password when MFA is enabled" y el código `insufficient_aal`. No hay E2E de recuperación.
- **Impacto técnico:** un flujo de Auth incompleto para usuarios con factor verificado.
- **Impacto funcional:** todo el staff depende de soporte manual para recuperar la contraseña; pedir otro link no lo arregla.
- **Riesgo y confianza:** medio-alto, sin fuga ni pérdida de datos. **Probable**: no se reprodujo de punta a punta (habría sido escribir en Auth); el rechazo de GoTrue se infiere del binario.
- **Solución aplicada:** `/auth/reset` ahora consulta el nivel de MFA y, si la sesión está en aal1 y hay un factor verificado, redirige a `/seguridad/mfa?next=/auth/reset`. `resetPassword` redirige al mismo lugar cuando Auth responde `insufficient_aal`.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** quien perdió también el autenticador sigue necesitando el procedimiento de soporte. Sin MFA el flujo queda igual.
- **Criterio de aceptación:** E2E con un usuario con TOTP verificado: pide recuperación, abre el link, ingresa el código, guarda la contraseña nueva y entra con ella.
- **Estado (segunda ronda):** **Corregido** en `apps/app/src/app/auth/reset/page.tsx` y `apps/app/src/server/actions/auth.ts` (primera ronda, sin cambios). La segunda ronda sumó el E2E `e2e/07-recuperar-contrasena.spec.ts`: una cuenta con TOTP verificado pide la recuperación, abre el link del mail, pasa por `/seguridad/mfa?next=/auth/reset`, guarda la contraseña nueva, la vieja deja de servir y con la nueva entra. Pasa contra GoTrue local: el flujo real **funciona** de punta a punta. Sigue pendiente solo lo que ya era un límite: quien perdió también el autenticador necesita soporte. No verificado en staging.
- **Estado tras la primera ronda (reemplazado):** Corregido en parte; faltaba el E2E y el flujo no se había probado en ejecución.

#### P1-03 · La pantalla de cobro sumaba cuotas anuladas en "Deuda total" y en el monto sugerido

- **Ids originales:** integridad#0, ux#13, arquitectura#14 (parte a)
- **Módulo:** `apps/app` · `panel/[slug]/cobros/registrar`
- **Descripción:** la página calculaba la deuda en JavaScript sumando el `balance` de todas las cuotas que devuelve `get_gym_member`, sin mirar el estado. La vista `invoice_balances` no pone el saldo en cero para las anuladas. Un socio con cuotas anuladas (por pausa, baja o anulación manual) aparecía con deuda inflada y el formulario precargaba ese monto. Además es una cuenta de plata en JS (lo prohíbe AGENTS §3) y `get_gym_member` corta en 24 cuotas.
- **Evidencia:** `apps/app/src/app/(business)/panel/[slug]/cobros/registrar/page.tsx:59` (el `reduce` sin filtro). `payment-form.tsx:69` y `:78`. Vista viva `invoice_balances`: el `balance` no depende de `voided_at`. En la base local había 3 cuotas con estado `void` y saldo 30000.00 cada una. `search_gym_members` sí filtra `status in ('open','partial')`, así que el listado y el cobro daban números distintos para el mismo socio.
- **Impacto técnico:** dos fuentes de verdad para la deuda; suma incompleta con más de 24 cuotas.
- **Impacto funcional:** la recepción veía una deuda mayor a la real y, si confirmaba el monto sugerido, registraba un cobro de más (queda como saldo a favor).
- **Riesgo y confianza:** alto: error de dinero visible. **Confirmado.**
- **Solución recomendada (completa):** migración nueva que agregue `balance_due` a `get_gym_member` con la misma expresión de `search_gym_members` (sin el límite de 24) y usar ese string en la página; regenerar tipos; test de base.
- **Solución aplicada (paliativa):** la suma ahora solo cuenta cuotas `open` y `partial`, en un módulo aparte con test.
- **Complejidad:** baja (paliativo) / media (completa: migración + tipos).
- **Dependencias y efectos secundarios:** ninguno con el paliativo. El arreglo completo toca una RPC.
- **Criterio de aceptación:** un socio con una cuota abierta de 30000 y una anulada de 30000 muestra "Deuda total: $ 30.000" y ese monto sugerido; no queda `Number()` sobre montos en la página.
- **Estado (segunda ronda):** **Corregido** con la solución completa. `get_gym_member` devuelve `balance_due` (texto `numeric(12,2)`, sumado en Postgres sobre `invoice_balances` con estado `open` o `partial`, sin el tope de 24; solo lo reciben dueño y recepción) en `supabase/migrations/20261117000001_plan_de_mejoras_rpc.sql`. La pantalla lo usa tal cual en `apps/app/src/app/(business)/panel/[slug]/cobros/registrar/page.tsx`, donde ya no queda `Number()` ni sumas. `debt.ts` y `debt.test.ts` **se borraron** (ya no hay lógica en JS). Tests: escenarios en `tools/db/check.mjs` (abierta + anulada da solo la abierta; con 30 cuotas extra las suma todas; coincide con `search_gym_members`; el entrenador no recibe la clave); dos mutaciones de la migración (sin el filtro de estado, con tope de 24) hacen fallar esos tests. **Lo que queda:** `payment-form.tsx:36` conserva `Number(debt) > 0` solo como comparación para saber si hay deuda (no es una cuenta de plata). **Orden de despliegue:** la migración tiene que estar aplicada antes que el código; contra una base sin `balance_due` la pantalla no rompe pero muestra "sin deuda" y no sugiere monto. No verificado: la pantalla con un socio de más de 24 cuotas abiertas; staging.
- **Estado tras la primera ronda (reemplazado):** Corregido en parte, con el paliativo en `debt.ts` y `debt.test.ts` (archivos que ya no existen); la suma seguía en JS y limitada a 24 cuotas.

#### P1-04 · La pausa no se podía reanudar y una pausa terminada bloqueaba la siguiente

- **Ids originales:** integridad#1, ux#4, rpc-gym#2
- **Módulo:** `apps/app` · ficha del socio · RPC `pause_membership`
- **Descripción:** la ficha pasaba `paused={false}` fijo, así que nunca mostraba que el plan estaba pausado ni el botón "Reanudar". Del lado de la base, `pause_membership` rechazaba con `ALREADY_EXISTS` si `paused_from <= hoy`, sin mirar si la pausa ya había terminado, y ningún job limpia pausas vencidas. Después de la primera pausa que llegó a empezar, la membresía no admitía otra nunca más desde la app.
- **Evidencia:** `apps/app/src/app/(business)/panel/[slug]/socios/[id]/page.tsx:247` y `:45`. `membership-forms.tsx:107-114`. `supabase/migrations/20261114000001_arreglos_auditoria.sql:101`. `supabase/migrations/20261111000003_rpc_socios.sql:119` (la RPC sí devuelve `paused_from` y `paused_until`). `supabase/migrations/20261110000007_rpc_referencia.sql:43` (la pausa rige mientras hoy < `paused_until`).
- **Impacto técnico:** `clearPauseAction` era código sin punto de entrada.
- **Impacto funcional:** una pausa cargada por error (hasta 180 días) no se podía deshacer; la única salida era dar de baja y reasignar el plan.
- **Riesgo y confianza:** medio-alto, sin pérdida de datos. **Confirmado.**
- **Solución aplicada:** en la ficha, la pausa se calcula con `paused_until > hoy` (el fin es exclusivo), se muestra "Pausado del dd/mm/aaaa al dd/mm/aaaa" y aparece "Reanudar" para pausa en curso o programada. En la base, la condición ahora exige pausa vigente.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** al quedar visible "Reanudar", se nota que las cuotas anuladas por la pausa no se regeneran (P2-04).
- **Criterio de aceptación:** con una pausa en curso la ficha muestra "Reanudar" y funciona; con una pausa ya terminada se puede programar otra; el día `until` no figura como pausado.
- **Estado:** **Corregido** en `socios/[id]/page.tsx` y en `supabase/migrations/20261116000001_arreglos_auditoria_integral.sql` (sección 6), con dos escenarios en `tools/db/check.mjs`. Segunda ronda: cubierto por el E2E nuevo de `e2e/01-dueno-y-socio.spec.ts` (el dueño pausa el plan, ve "Pausado del … al …" y lo reanuda con "Reanudar (quitar la pausa)"). La pausa del test se hace con la cuota ya paga, para no cruzarse con P2-04.

#### P1-05 · `/planes` de la Admin estaba roto para el superadmin

- **Ids originales:** admin#0, arquitectura#0
- **Módulo:** `apps/admin` · planes
- **Descripción:** `plans.ts` es un archivo `'use server'` y exportaba la constante `FEATURES` (un array). En un archivo así, Next convierte todo export en una referencia de Server Action: en el cliente y en el SSR `FEATURES` era una función sin `.map`, y el módulo de acciones lanzaba al cargarse porque un export no era función. La página fallaba ya en el render del servidor y las dos acciones de planes tampoco funcionaban.
- **Evidencia:** `apps/admin/src/server/actions/plans.ts:1`, `:11`, `:82`. `apps/admin/src/app/(admin)/planes/plan-forms.tsx:4` y `:63`. `planes/page.tsx:28` y `:46-52`. En el build compilado, los chunks de cliente y de SSR definían `FEATURES` como `createServerReference(...)`, y el chunk de acciones contenía `ensureServerEntryExports` con el array. Ningún E2E visita `/planes` de la Admin.
- **Impacto técnico:** fallo determinista en render y en carga del módulo de acciones.
- **Impacto funcional:** el superadmin no podía ver ni editar límites, precios ni funciones de los planes SaaS (T43 figuraba como terminado). Los otros roles de plataforma ven la pantalla en solo lectura y no lo notaban.
- **Riesgo y confianza:** medio-alto. **Confirmado** en el bundle compilado; no se ejecutó en navegador.
- **Solución aplicada:** `FEATURES` pasó a un módulo sin `'use server'`.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** ninguno; los únicos consumidores son `plans.ts` y `plan-forms.tsx`.
- **Criterio de aceptación:** con un superadmin, `/planes` carga, muestra los 10 checkboxes y guardar funciona; el bundle no contiene `createServerReference(…,"FEATURES")`; el E2E de la Admin abre `/planes`.
- **Estado:** **Corregido** en `apps/admin/src/lib/plan-features.ts`, `apps/admin/src/server/actions/plans.ts` y `planes/plan-forms.tsx`. El build posterior pasa. Segunda ronda: el paso de E2E ya está en `e2e/04-admin.spec.ts` (el superadmin abre `/planes`, ve el título y "Guardar plan", axe sin violaciones serias). No se verificó por mutación (habría que revertir el arreglo y recompilar).

#### P1-06 · El segundo cobro parcial de una factura SaaS no se guardaba y la pantalla decía "Listo."

- **Ids originales:** admin#1 (verificado P1), rpc-admin#0 (verificado P2). Se toma la prioridad más alta.
- **Módulo:** `apps/admin` · facturación · `admin_register_saas_payment`
- **Descripción:** la clave de idempotencia del cobro se generaba una sola vez al montar la fila y no se renovaba después de un cobro exitoso. Un segundo pago parcial sobre la misma factura sin recargar llegaba con la clave ya usada: la RPC devolvía `{duplicate: true}` sin error, la Server Action no miraba `data` y respondía "Listo.".
- **Evidencia:** `apps/admin/src/app/(admin)/facturacion/billing-forms.tsx:56` y `:64`. `facturacion/page.tsx:125` y `:142`. `apps/admin/src/server/actions/billing.ts:88-95` y `:110-111`. Definición viva de la RPC: la rama `duplicate` está antes de los chequeos de anulada y de saldo.
- **Impacto técnico:** confirmación falsa sobre una escritura que no ocurrió.
- **Impacto funcional:** cobros de GymBrOS que el equipo cree registrados y no lo están; el gimnasio puede figurar como moroso sin serlo.
- **Riesgo y confianza:** medio (herramienta interna, recuperable recargando; las columnas "Pagado" y "Saldo" no cambian). **Confirmado** por lectura; no se reprodujo en navegador. Un verificador lo dejó en P1 "en el borde inferior" y el otro lo bajó a P2.
- **Solución aplicada:** la acción lee `data` y, si viene `duplicate`, devuelve un error en vez de "Listo."; la clave se renueva solo cuando el cobro se confirmó, así el doble clic y el reintento siguen creando un solo pago.
- **Complejidad:** baja. Sin migración.
- **Dependencias y efectos secundarios:** ninguno en la base.
- **Criterio de aceptación:** en una factura de $100, registrar $40 y, sin recargar, $60: quedan dos filas en `saas_payments` y la factura pasa a "Pagada". Un doble clic sigue creando un solo pago.
- **Estado:** **Corregido** en `apps/admin/src/lib/payment-result.ts`, `apps/admin/src/server/actions/billing.ts` y `facturacion/billing-forms.tsx`, con `payment-result.test.ts` (2 casos). Segunda ronda: la rotación de la clave quedó cubierta por el E2E nuevo de `e2e/04-admin.spec.ts`: dos cobros parciales seguidos (4000 y 3000) sobre la misma factura SaaS de $10.000 dejan el saldo en 6.000 y después en 3.000, estado "Parcial". No se verificó por mutación.

#### P1-07 · No había pantalla para anular un pago

- **Ids originales:** ux#0, arquitectura#1
- **Módulo:** `apps/app` · ficha del socio
- **Descripción:** `voidPaymentAction` y la RPC `void_payment` existían, con tests, pero ningún componente las usaba. La ficha solo mostraba la palabra "anulado". El plan (T33) pide "Anular un pago pide el motivo" y el mensaje `INVOICE_HAS_PAYMENTS` le decía al usuario "Anulá los pagos primero", algo que no podía hacer.
- **Evidencia:** `apps/app/src/server/actions/payments.ts:65-93`. `socios/[id]/page.tsx:303-319` (`:314`). `apps/app/src/lib/errors.ts:30` y `:16`. `supabase/migrations/20261110000007_rpc_referencia.sql:444-468` (roles en `:449`: dueño y recepción). `docs/implementacion-v1/04_PLAN_DE_TAREAS.md:214`.
- **Impacto técnico:** un flujo de dinero sin interfaz.
- **Impacto funcional:** un cobro cargado con monto o socio equivocado no se podía corregir desde la app, y anular una cuota con pagos quedaba bloqueado.
- **Riesgo y confianza:** alto para la operación diaria, sin fuga ni pérdida. **Confirmado.**
- **Solución aplicada:** junto a cada pago no anulado hay un desplegable "Anular" con el motivo (5 a 300 caracteres, lo que exigen la acción y la RPC), confirmación previa y el botón "Anular pago". Visible para dueño y recepción.
- **Complejidad:** baja. Sin migración.
- **Dependencias y efectos secundarios:** recepción también puede anular, porque así lo autoriza la RPC y el contrato (`03_BASE_DE_DATOS_Y_RPC.md:84`). Restringirlo al dueño sería una decisión de producto que hoy no está escrita y exigiría cambiar la RPC.
- **Criterio de aceptación:** desde la ficha se anula un pago con motivo, la fila pasa a "anulado", vuelve el saldo de la cuota y un segundo intento muestra "Ese pago ya estaba anulado."; probado en 375 px, 1280 px y con teclado.
- **Estado:** **Corregido** en `socios/[id]/membership-forms.tsx` (`PaymentVoidForm`) y `socios/[id]/page.tsx`. Segunda ronda: cubierto por el E2E nuevo de `e2e/01-dueno-y-socio.spec.ts` (el dueño anula el pago desde la ficha con confirmación y motivo: el pago queda "anulado" y la cuota vuelve a "abierta"). Sigue sin probar a mano el criterio de 375 px, 1280 px y teclado para este formulario en particular.

### 4.2 P2 (27)

#### P2-01 · Funciones `private.*` que escriben eran ejecutables por `authenticated`

- **Ids originales:** rls#0, rpc-gym#8
- **Módulo:** `supabase/migrations/20261110000001_base.sql` (`private.apply_grants`)
- **Descripción:** `apply_grants` le daba EXECUTE a `authenticated` sobre toda función de `private` que no empezara con `job_`. Eso incluía helpers que escriben y no validan quién llama (`audit`, `notify_user`, `notify_member`, `void_unpaid_invoices`, `apply_member_credit`, `emit_invoices_for_membership`, `rate_limit`, `create_join_request`), pensados para ser llamados solo desde otras RPC. No eran alcanzables por la API porque PostgREST expone solo `public` y `graphql_public`; esa configuración era la única barrera.
- **Evidencia:** `base.sql:14`, `:176`, `:186-190`; `:92-104` (`private.audit` acepta `p_actor_kind` del llamador) y `:117-130`. `supabase/config.toml:13`. Base local: `has_function_privilege('authenticated', …)` = true para 13 funciones `security definer` volátiles. Las políticas RLS (de `public` y de Storage) usan solo 7 helpers.
- **Impacto técnico:** defensa en profundidad dependiente de un solo ajuste del dashboard, que en producción no se puede verificar desde el repo.
- **Impacto funcional:** ninguno hoy. Si alguien agregara `private` a los esquemas expuestos, cualquier usuario logueado podría anular cuotas impagas de cualquier gimnasio, mandar avisos arbitrarios o falsificar auditoría.
- **Riesgo y confianza:** **Potencial** (pasa a crítico con un cambio de configuración). Evidencia **Confirmada**.
- **Solución aplicada:** `apply_grants` redefinida: en `private`, `authenticated` conserva EXECUTE solo sobre `has_gym_role`, `is_gym_staff`, `is_linked_member`, `owns_gym_member`, `can_view_avatar`, `is_platform_superadmin` y `try_uuid`. También se revocó a PUBLIC el procedimiento `apply_grants`.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** una política futura que use otro helper de `private` falla con "permission denied" hasta sumarlo a la lista. `tools/db/check.mjs` consultaba `private.member_access_status` como `authenticated` en 3 lugares y pasó a hacerlo como superusuario.
- **Criterio de aceptación:** ninguna función de `private` fuera de la lista de 7 es ejecutable por `authenticated`; pgTAP, PGlite y E2E siguen pasando, incluidas las lecturas por RLS y las políticas de Storage.
- **Estado:** **Corregido** en `supabase/migrations/20261116000001_arreglos_auditoria_integral.sql` (sección 1), con aserción nueva en `supabase/tests/01_aislamiento.test.sql` (pgTAP pasó de 39 a 40) y dos escenarios en `tools/db/check.mjs`. La migración se aplicó en la base local y el E2E posterior pasó 9 de 9 (incluido el de archivos, que usa Storage). No verificado: staging. Segunda ronda: el acceso cruzado en Storage (`medical` y `avatars`) quedó probado con el `revoke` aplicado en `supabase/tests/03_storage.test.sql` (ver P2-02).

#### P2-02 · Las políticas de Storage y varios caminos de RLS no tienen ningún test

- **Ids originales:** rls#1
- **Módulo:** `supabase/tests`
- **Descripción:** pgTAP cubre lo genérico (RLS activa, sin escrituras directas, B no ve tablas con `gym_id` de A, RPC con `p_gym_id` primero). No cubre: las 11 políticas de `storage.objects`; las tablas sin `gym_id` (`profiles`, `user_contacts`, `notifications`, `push_subscriptions`, `notification_preferences`); las diferencias por rol (que el entrenador no lea pagos, que recepción no lea aptos); las RPC cuyo primer argumento no es `p_gym_id`; ni una guardia genérica de `anon`.
- **Evidencia:** `supabase/tests/01_aislamiento.test.sql:23`, `:42`, `:112-123`, `:127-139`. `supabase/tests/00_guardias.test.sql:69-74`. `e2e/05-archivos.spec.ts:27-38` y `:62-66` (usa service role: no prueba acceso cruzado). `pg_default_acl` local: los privilegios por defecto le dan a `anon` todo en tablas y EXECUTE en funciones nuevas de `public`; todo depende de que cada migración termine con `call private.apply_grants()`.
- **Impacto técnico:** una migración futura puede abrir una fuga sin que el CI lo note.
- **Impacto funcional:** ninguno hoy: el estado real de la base es correcto (ver §5.1).
- **Riesgo y confianza:** **Potencial**. Evidencia **Confirmada**.
- **Solución recomendada:** solo tests. (1) En `00_guardias`: `anon` sin ningún privilegio en tablas ni vistas de `public` y sin EXECUTE en funciones (`prokind = 'f'`) de `public` y `private`. (2) En `01_aislamiento`: casos puntuales de tablas por `user_id`, un entrenador y un recepcionista sembrados, y `issue_checkin_token`, `recent_checkins` y `update_branch` con la sucursal de otro gimnasio. (3) Un `03_storage.test.sql` que inserte filas en `storage.objects` y compruebe acceso cruzado en `medical` y `avatars`.
- **Complejidad:** media.
- **Dependencias y efectos secundarios:** ninguno en producción. Límite conocido: omitir `apply_grants` en una migración intermedia no se detecta, porque la siguiente lo tapa.
- **Criterio de aceptación:** `supabase test db` pasa con los casos nuevos y falla si se elimina una política de Storage o de rol, o si la última migración que crea un objeto en `public` omite `apply_grants`.
- **Estado (segunda ronda):** **Corregido**, solo con tests (ninguna migración). `supabase/tests/00_guardias.test.sql` (plan 16 → 18): `anon` sin ningún privilegio en tablas, vistas y matviews de `public` y sin EXECUTE en funciones de `public` y `private`. `supabase/tests/01_aislamiento.test.sql` (plan 14 → 32): tablas por `user_id` con caso positivo y negativo, un entrenador y un recepcionista sembrados (el entrenador no ve cuotas, pagos ni aptos; recepción ve plata pero no aptos; el dueño sí ve aptos), el dueño no ve avisos, contacto ni push de su socio (caso que agregó el revisor), y `issue_checkin_token`, `recent_checkins`, `update_branch` y `checkin_manual` con la sucursal de otro gimnasio. `supabase/tests/03_storage.test.sql` (nuevo, 27 casos): `medical` y `avatars`, lectura, subida, renombrado y borrado por dueño, dueño sin MFA, otro dueño, recepción, entrenador, socio dueño del archivo, otro socio y `anon`. Verificado por mutación: las 40 mutaciones del implementador y las 9 del revisor hacen fallar al menos un caso. `supabase test db`: 87 tests en 4 archivos, pasa. **Límites:** no cubre los buckets `gym-logos` y `landing`; prueba las políticas por SQL, no la API HTTP de Storage ni las URLs firmadas; los casos de RPC por sucursal no se probaron por mutación; omitir `apply_grants` en una migración intermedia sigue sin detectarse.
- **Estado tras la primera ronda (reemplazado):** Pendiente.

#### P2-03 · `set_plan_price` estaba rota: sin RETURN ni auditoría

- **Ids originales:** rpc-gym#0, integridad#7
- **Módulo:** `supabase/migrations/20261111000008_rpc_planes.sql`
- **Descripción:** la función declaraba `returns uuid` y terminaba sin `return`, así que toda llamada válida fallaba y revertía. Tampoco auditaba, no respetaba la ventana de emisión ni acotaba el monto por arriba. Ninguna app la llama; `check.mjs` solo la probaba en caminos de rechazo, por eso no se notaba.
- **Evidencia:** `20261111000008_rpc_planes.sql:57-79` (`:59`, `:66`, `:67`, `:74-76`). `tools/db/check.mjs:1019` y `:1027`. Contrato: `docs/implementacion-v1/03_BASE_DE_DATOS_Y_RPC.md:141`. El agente de corrección reprodujo el fallo en PGlite antes de arreglarlo.
- **Impacto técnico:** una RPC del contrato que nunca funcionó.
- **Impacto funcional:** ninguno hoy (los precios se cambian con `schedule_price_increase`).
- **Riesgo y confianza:** bajo. El verificador lo dejó **Probable** porque no pudo consultar la base; después quedó reproducido al corregir.
- **Solución aplicada:** misma firma, con tope de monto, `private.assert_price_date`, auditoría `plan.price_set` sin montos y `return`.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** ya no acepta `valid_from` = hoy ni fechas dentro de la ventana de emisión. **`03_BASE_DE_DATOS_Y_RPC.md:141` sigue diciendo "`valid_from >= hoy`" y quedó desactualizado.**
- **Criterio de aceptación:** el dueño llama con fecha válida y recibe un uuid, queda fila en `audit_logs`, y una fecha dentro de la ventana devuelve `PRICE_IN_LEAD_WINDOW`.
- **Estado:** **Corregido** en la migración `20261116000001` (sección 2), con 4 escenarios en `tools/db/check.mjs`. **Pendiente:** actualizar la línea 141 del doc 03 o que el dueño confirme la regla.

#### P2-04 · Las cuotas anuladas por una pausa o una baja no se recuperan

- **Ids originales:** rpc-gym#1, integridad#2
- **Módulo:** Postgres · membresías y emisión de cuotas
- **Descripción:** `pause_membership` y `cancel_membership` anulan las cuotas impagas del rango. Si después la pausa se quita, se reprograma, o la baja se mueve a más adelante, esas cuotas quedan anuladas para siempre: una cuota anulada es inmutable, ocupa su `(membership_id, period_index)` y la emisión avanza con `periods_emitted`. Tampoco hay RPC para crear una cuota a mano. Lo mismo pasa con un período salteado mientras había una pausa futura cargada.
- **Evidencia:** `supabase/migrations/20261114000001_arreglos_auditoria.sql:79-108`, `:113-146`, `:63-77`, `:35`, `:47`, `:51`. `20261111000010_rpc_membresias.sql:32-44`. `20261110000003_socios_planes_cuotas.sql:179` y `:190-207`. `tools/db/check.mjs:1033-1038` (solo mira `paused_from`). `03_BASE_DE_DATOS_Y_RPC.md:59` y `:147-149` no dicen qué pasa al reanudar.
- **Impacto técnico:** el modelo de períodos no tiene camino de vuelta.
- **Impacto funcional:** el socio entrena un período sin cuota y el gimnasio pierde ese cobro sin enterarse. Afecta, en la práctica, un período por evento (los que ya estaban emitidos o salteados al pausar). Hay un paliativo manual: cargar el monto como ajuste en otra cuota.
- **Riesgo y confianza:** medio: pérdida de facturación disparada por staff autorizado y auditada. **Confirmado** por lectura de las definiciones vivas; no se ejecutó el escenario. Que el semáforo quede en verde durante ese período es **Probable**.
- **Solución recomendada:** primero, **decisión del dueño**: ¿se cobran al reanudar los períodos que todavía no terminaron? Si la respuesta es sí: migración que cambie la restricción única por un índice único parcial `where voided_at is null`, ajuste el `on conflict` de la emisión, y haga que `clear_membership_pause`, `pause_membership` y `cancel_membership` retrocedan `periods_emitted` y reemitan, sin tocar las cuotas que el dueño anuló a mano. Si la respuesta es no: documentarlo y avisarlo en el formulario.
- **Complejidad:** media.
- **Dependencias y efectos secundarios:** toca dinero y una restricción única de `invoices`; riesgo de duplicar cuotas si se hace mal.
- **Criterio de aceptación:** cuota futura emitida e impaga, pausa que la cubre, reanudar el mismo día: existe exactamente una cuota vigente para ese período (o la regla elegida queda documentada y probada).
- **Estado:** **Pendiente.** Ojo: desde P1-04 el botón "Reanudar" es visible, así que este caso ahora se alcanza desde la interfaz.

#### P2-05 · La vista previa de importación es cuadrática: 2000 filas pasan el timeout de 8 s

- **Ids originales:** integridad#4
- **Módulo:** Postgres · `import_members_preview`
- **Descripción:** por cada fila, la función vuelve a expandir todo el arreglo JSON dos veces y además concatena el resultado fila por fila.
- **Evidencia (medición real del verificador):** función ejecutada como `authenticated` con aal2, en transacción de solo lectura, PostgreSQL 17.11 local: 2000 filas con número + teléfono + email, **10.583 ms**; 1000 filas, 1.897 ms; 2000 filas solo con teléfono, 1.904 ms. El chequeo de contactos reescrito en una sola pasada tardó 15,7 ms. `pg_roles`: `authenticated` tiene `statement_timeout=8s`. `supabase/migrations/20261112000002_numero_de_socio.sql:190`, `:192`, `:209`, `:220`, `:232`. `apps/app/src/server/actions/imports.ts:42` (`MAX_ROWS = 2000`).
- **Impacto técnico:** el caso máximo permitido por la app falla ya en local.
- **Impacto funcional:** un gimnasio con más de unas 1000 filas y las tres columnas mapeadas no puede ver la vista previa; partir el archivo lo resuelve.
- **Riesgo y confianza:** medio, sin pérdida de datos (la vista previa no escribe). **Confirmado.** El tiempo de `import_members_commit` **no se midió** (escribe).
- **Solución recomendada:** migración con `create or replace` de la misma firma: armar antes del bucle tres mapas (número → cantidad, `phone_hmac` → ordinales, `email_hmac` → ordinales), reemplazar los dos subselects por búsquedas en esos mapas y juntar la salida con un arreglo. Conservar el orden de los errores y el formato.
- **Complejidad:** media.
- **Dependencias y efectos secundarios:** hay que conservar exactamente el formato que consume el asistente; lo cubren `tools/db/check.mjs:945-952` y `:1424-1426`.
- **Criterio de aceptación:** vista previa de 2000 filas con las tres columnas por debajo de 1 s en local; commit de 2000 filas medido en staging por debajo de 8 s.
- **Estado (segunda ronda):** **Corregido** en `supabase/migrations/20261117000002_import_preview_rapida.sql` (misma firma, misma salida y mismo orden; los repetidos se buscan en tres mapas armados antes del bucle y la salida se acumula en un arreglo). Medido en la base local con 2000 filas: unos 3000 ms antes (2962,6 / 2977,8 / 3199,7) y 71 a 84 ms después; el revisor midió 4839,9 ms antes y 84,0 ms después. Salida idéntica por md5, y el revisor comparó las dos versiones sobre 300 lotes aleatorios: 300 de 300 iguales. Tests: bloque "P2-05" de `tools/db/check.mjs` (son de equivalencia: también pasan con la función vieja; la mejora la respalda la medición, no un test de tiempo). **Aclaración sobre la medición:** el "antes" de esta ronda dio unos 3000 ms y no los 10.583 ms que midió el verificador en la auditoría; los informes no explican la diferencia. **No verificado:** el tiempo de `import_members_commit` con 2000 filas (parte del criterio de aceptación) ni nada en staging.
- **Estado tras la primera ronda (reemplazado):** Pendiente.

#### P2-06 · El tope de 120 búsquedas de socios por hora puede dejar a la recepción sin listado

- **Ids originales:** integridad#5
- **Módulo:** Postgres · `search_gym_members`
- **Descripción:** cada carga del listado cuenta contra un límite de 120 por hora por usuario, con ventana fija alineada al reloj. El buscador dispara una llamada por cada pausa al tipear (debounce de 300 ms), así que el tope efectivo es de unas 30 a 50 búsquedas reales por hora. Al superarlo, el usuario queda sin listado hasta el cambio de hora.
- **Evidencia:** `supabase/migrations/20261112000002_numero_de_socio.sql:96`. `supabase/migrations/20261110000001_base.sql:128`. `apps/app/src/app/(business)/panel/[slug]/socios/member-search.tsx:20-27`. `socios/page.tsx:66` y `:148-153` (con error muestra "No pudimos buscar" y además "Todavía no cargaste socios."). `docs/seguridad/revision-pre-piloto.md:23`. No se reprodujo con 121 llamadas.
- **Impacto técnico:** el control casi no frena la extracción (`p_limit` acepta hasta 100: 120 llamadas leen 12.000 socios).
- **Impacto funcional:** recepción bloqueada para buscar socios (y por lo tanto cobrar desde el buscador) en un día de mucho movimiento. La ficha, morosos y el check-in por QR no pasan por esta RPC.
- **Riesgo y confianza:** medio (disponibilidad). **Confirmado** por lectura.
- **Solución recomendada:** con el visto bueno del dueño (cambia un control documentado): pasar a 60 por minuto, test del tope, actualizar el doc de seguridad, y en la página mostrar `toUserError(error)` sin el mensaje de lista vacía.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** ninguno en tipos (la firma no cambia).
- **Criterio de aceptación:** 200 búsquedas en una hora sin `RATE_LIMITED`; un script que pide 100 páginas en un minuto se corta.
- **Estado:** **Pendiente** (decisión del dueño). La parte de interfaz está en P3-44.

#### P2-07 · La vista previa de importación es un oráculo masivo de teléfonos, sin auditoría ni tope

- **Ids originales:** app-datos#4
- **Módulo:** `apps/app` · `previewImportAction` · `import_members_preview`
- **Descripción:** la vista previa acepta hasta 2000 teléfonos o emails por llamada, calcula su índice ciego en el servidor y devuelve qué filas coinciden con un socio. Dueño o recepción pueden así confirmar el teléfono completo de cada socio sin pasar por "Ver teléfono completo", que es lo único auditado y limitado a 60 por hora. Además la acción devuelve al navegador los HMAC de cada valor enviado.
- **Evidencia:** `apps/app/src/server/actions/imports.ts:41-42`, `:117`, `:122`, `:131`, `:134`, `:143-147`, `:151`. `supabase/migrations/20261112000002_numero_de_socio.sql:168` en adelante (sin `private.rate_limit` ni `private.audit`). Contraste: `20261110000007_rpc_referencia.sql:275`.
- **Impacto técnico:** se pierde el rastro de auditoría y el tope sobre un dato cifrado.
- **Impacto funcional:** un empleado con rol de recepción puede reconstruir la agenda de teléfonos del gimnasio sin dejar rastro. No cruza gimnasios. El entrenador no puede usarlo (recibe `FORBIDDEN`).
- **Riesgo y confianza:** medio, acotado al propio gimnasio y a roles que ya pueden revelar de a uno. **Confirmado**; no se ejecutó el ataque.
- **Solución recomendada:** migración que agregue a `import_members_preview` un `private.rate_limit('import_preview:' || auth.uid(), 20, 86400)` y un `private.audit('import.preview', …)` con la cantidad de filas. `RATE_LIMITED` ya está traducido. Queda fuera: dejar de devolver los HMAC al navegador y auditar la búsqueda por teléfono de `search_gym_members`.
- **Complejidad:** baja. Conviene hacerlo en la misma migración que P2-05.
- **Dependencias y efectos secundarios:** un dueño que reintenta muchas veces una importación grande puede chocar con el tope.
- **Criterio de aceptación:** la llamada 21 del día devuelve `RATE_LIMITED` y cada vista previa deja una fila de auditoría con el conteo.
- **Estado (segunda ronda):** **Corregido** en `supabase/migrations/20261117000002_import_preview_rapida.sql`: después de autorizar y validar el lote, `private.rate_limit('import_preview:' || auth.uid(), 20, 86400)` y `private.audit('import.preview', …)` con solo la cantidad de filas (`{rows: N}`), sin datos personales. Tests: bloque "P2-07" de `tools/db/check.mjs` (20 llamadas pasan, la 21 da `RATE_LIMITED`, quedan 20 filas de auditoría con una sola clave); sin el tope o sin la auditoría esos tests fallan (mutación del revisor). **Efectos a conocer:** tope de 20 vistas previas por usuario por día, con ventana fija de 24 h UTC (se reinicia a las 21:00 de Argentina); una llamada rechazada por el tope no deja fila de auditoría; `import.preview` no tiene etiqueta propia en las pantallas de auditoría (se ve el código crudo). **Sigue pendiente** lo que la ficha dejaba afuera: los HMAC se siguen devolviendo al navegador y la búsqueda por teléfono de `search_gym_members` no se audita. No se vio el mensaje de tope en la pantalla de importación.
- **Estado tras la primera ronda (reemplazado):** Pendiente.

#### P2-08 · Anular una factura SaaS bloquea ese período para siempre y permite anular facturas ya cobradas

- **Ids originales:** rpc-admin#1
- **Módulo:** facturación SaaS · `admin_void_saas_invoice` / `admin_issue_saas_invoice`
- **Descripción:** (1) la unicidad `(gym_id, period_start)` y el chequeo de emisión no excluyen las facturas anuladas: después de anular una factura mal emitida no se puede emitir la correcta para el mismo período. (2) La anulación no mira si la factura tiene pagos; los pagos quedan colgados de una factura `void`. Agravante: los pagos SaaS no tienen anulación.
- **Evidencia:** `supabase/migrations/20261110000005_saas_admin.sql:55`. `20261111000018_rpc_admin_facturacion.sql:91-93`, `:143-165`, `:16-21`. `apps/admin/src/app/(admin)/facturacion/billing-forms.tsx:101-103`. `20261114000001_arreglos_auditoria.sql:300`. Verificado por lectura de migraciones (Docker apagado).
- **Impacto técnico:** período mal registrado si se usa el rodeo de emitir con otra fecha.
- **Impacto funcional:** Finanzas no puede corregir una factura con error de monto; y puede anular por error una factura cobrada.
- **Riesgo y confianza:** medio-bajo (usuario interno con MFA, con motivo y auditado). **Confirmado.**
- **Solución recomendada:** separar en dos. Parte 1 (se puede hacer ya): índice único parcial `where voided_at is null` y `and voided_at is null` en el chequeo de emisión. Parte 2 (**decisión del dueño**): bloquear la anulación con pagos, bloquear y sumar una anulación de pago SaaS, o dejar anular con aviso.
- **Complejidad:** baja (parte 1).
- **Dependencias y efectos secundarios:** cambia una restricción; revisar que `tools/db/check.mjs:1269` no anule una factura con pagos si se bloquea.
- **Criterio de aceptación:** emitir, anular y volver a emitir el mismo período funciona; dos vigentes para el mismo período siguen fallando; la regla de anulación con pagos queda escrita y probada.
- **Estado (segunda ronda):** **Corregido en parte.** Parte 1 hecha en `supabase/migrations/20261117000001_plan_de_mejoras_rpc.sql`: se reemplazó la restricción única `saas_invoices_gym_id_period_start_key` por el índice único parcial `saas_invoices_one_live_per_period` (`where voided_at is null`) y `admin_issue_saas_invoice` chequea `and voided_at is null`. Un período anulado se puede volver a emitir; dos vigentes para el mismo período siguen fallando. Tests en `tools/db/check.mjs` (emitir, repetir, anular, reemitir, repetir, e insert directo duplicado); tres mutaciones los hacen fallar. **Pendiente:** la parte 2 (qué pasa al anular una factura que ya tiene pagos) espera la decisión DEC-06 del dueño. **Riesgo anotado, sin cambiar:** dos emisiones simultáneas del mismo período: la segunda recibe el error crudo de índice único (23505) en vez de `ALREADY_EXISTS`.
- **Estado tras la primera ronda (reemplazado):** Pendiente.

#### P2-09 · La reautenticación con TOTP de la Admin cubre solo las acciones de gimnasio y solo en la Server Action

- **Ids originales:** rpc-admin#2, admin#3
- **Módulo:** `apps/admin/src/server/actions`
- **Descripción:** solo `gymAction` (plan, prueba, precio, estado) pide un código nuevo, que es lo que exige T41. Nombrar un superadmin, abrir un acceso de emergencia, revelar un teléfono y anular facturas no lo piden en ninguna capa. Y donde sí se pide, se valida en la Server Action: las RPC `admin_*` solo exigen rol + aal2 y se pueden llamar directo por PostgREST con el JWT de la sesión.
- **Evidencia:** `apps/admin/src/server/actions/gyms.ts:17-27` y `:46`. `team.ts:23-28`, `emergency.ts:35-41` y `:71-74`, `billing.ts:88-105`, `plans.ts:53`. `apps/admin/src/lib/supabase/server.ts:14-16`. `04_PLAN_DE_TAREAS.md:269` (solo T41). `admin_set_platform_staff` no recibe motivo.
- **Impacto técnico:** el segundo código no protege contra una sesión robada.
- **Impacto funcional:** con una sesión aal2 de superadmin tomada se puede crear otro superadmin o abrir un acceso de emergencia sin volver a probar el segundo factor. Queda auditado, pero no se impide.
- **Riesgo y confianza:** **Potencial**: requiere una sesión privilegiada ya tomada; Cloudflare Access sigue delante (no verificado en real). Evidencia **Confirmada**. No es un incumplimiento del plan: es endurecimiento.
- **Solución recomendada:** **decisión del dueño** sobre qué acciones llevan código. Mínimo razonable: mover `reauthenticate()` a un helper y pedirlo en `setPlatformStaffAction` y `openGrantAction`. Para que valga también en la base haría falta un helper que exija un segundo factor reciente (leer el timestamp del factor en `amr`), que es un cambio mayor y va aparte.
- **Complejidad:** media.
- **Dependencias y efectos secundarios:** cambia los formularios de `/equipo` y `/emergencia` y sus E2E.
- **Criterio de aceptación:** nombrar staff de plataforma y abrir un acceso de emergencia sin código TOTP válido devuelve error y no deja fila.
- **Estado:** **Corregido (13/12/2026, DEC-08).** La Admin ya pedía el código en las acciones de gimnasio, en nombrar staff de plataforma y en abrir un acceso de emergencia. Ahora la base lo exige también: esas 8 RPC llaman `private.assert_recent_totp()` (TOTP de hace menos de 5 minutos en el claim `amr`, si no `REAUTH_REQUIRED`), en `supabase/migrations/20261213050003_admin_codigo_reciente_en_la_base.sql`, con `supabase/tests/76_admin_codigo_reciente.test.sql` y escenarios en `tools/db/check.mjs`. Revelar un teléfono y anular facturas siguen sin pedir código (no lo piden en pantalla).

#### P2-10 · La Admin no tenía forma de cerrar sesión

- **Ids originales:** admin#2
- **Módulo:** `apps/admin` · sesión
- **Descripción:** no existía botón, ruta ni acción de logout. La sesión aal2 quedaba viva en las cookies hasta vencer.
- **Evidencia:** grep de `signOut|logout|Salir` en `apps/admin` sin resultados; `apps/admin/src/app/(admin)/layout.tsx:15-50`; `apps/admin/src/app/auth/` solo tenía `login` y `mfa`. Corrección del verificador: cambiar de cuenta sí era posible tipeando `/login`.
- **Impacto técnico:** higiene de sesión de la cuenta más privilegiada.
- **Impacto funcional:** en una máquina compartida la sesión de superadmin seguía disponible.
- **Riesgo y confianza:** medio-bajo (requiere acceso físico al navegador). **Confirmado.**
- **Solución aplicada:** ruta `POST /auth/logout` (cierra la sesión y redirige con 303 a `/login`) y botón "Salir" en el encabezado.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** ninguno. El revisor anotó que no se mira el error de `signOut` (riesgo bajo).
- **Criterio de aceptación:** al tocar "Salir" se borran las cookies `sb-*` y cualquier ruta de la Admin redirige a `/login`.
- **Estado:** **Corregido** en `apps/admin/src/app/auth/logout/route.ts` y `apps/admin/src/app/(admin)/layout.tsx`. Segunda ronda: cubierto por el E2E nuevo de `e2e/04-admin.spec.ts` ("Salir" lleva a `/login` y después `/gimnasios` ya no muestra el menú). El revisor anotó que esa última comprobación es débil pero suficiente.

#### P2-11 · El rate limit de login, alta y recuperación es por IP del servidor; no hay captcha

- **Ids originales:** app-auth#2
- **Módulo:** `apps/app/src/server/actions/auth.ts` (y el login de la Admin)
- **Descripción:** `signIn`, `signUp` y `forgotPassword` llaman a Supabase Auth desde el servidor sin reenviar la IP del visitante. El límite de Supabase cuenta por IP de origen, que es la del hosting: el cupo es compartido por todos.
- **Evidencia:** `auth.ts:34-35`, `:53-59`, `:83-86`. `apps/admin/src/app/auth/login/route.ts:13`. `apps/app/src/lib/supabase/server.ts:8-31`. `supabase/config.toml:201` (`email_sent = 2` por hora, global), `:208-209` (30 cada 5 minutos por IP), `:216-219` (captcha comentado), `:184-187`.
- **Impacto técnico y funcional (corregido por el verificador):** el riesgo real es de **disponibilidad**, no de fuerza bruta: cualquiera puede agotar el cupo y dejar a todos sin login, y dos pedidos anónimos de recuperación agotan los emails de confirmación de todos durante una hora con el SMTP por defecto.
- **Riesgo y confianza:** medio. **Probable**: se apoya en el comportamiento documentado; no se probó contra un hosting real ni se vio la configuración de producción.
- **Solución recomendada:** **decisión del dueño.** Una RPC pública previa al login que llame a `private.rate_limit` con dos cubos (IP del visitante y HMAC del email, nunca el email en claro), mensaje "Demasiados intentos", y en el dashboard subir el límite por IP de GoTrue y configurar SMTP propio. Turnstile queda como complemento: por sí solo puede no evitar que se agote el cupo (orden no verificado) y suma un dominio a la CSP.
- **Complejidad:** media.
- **Dependencias y efectos secundarios:** toca el ingreso de todos los usuarios; un límite por email permite bloquearle el login a una cuenta puntual (usar ventana corta).
- **Criterio de aceptación:** más de N intentos sobre un mismo email devuelven "Demasiados intentos" sin afectar a otra cuenta; una prueba contra staging confirma que un cliente no agota el cupo global.
- **Estado:** **Pendiente.**

#### P2-12 · Avisos zombis en `sending` y llamadas externas sin timeout en el worker

- **Ids originales:** app-datos#1
- **Módulo:** `api/internal/deliveries` · `svc_claim_deliveries`
- **Descripción:** el reclamo suma un intento al tomar la fila (no al fallar) y solo toma filas con menos de 5 intentos. Si el worker muere en el quinto reclamo, o falla la RPC de cierre (cuyo error no se revisa), la fila queda en `sending` con 5 intentos para siempre, y el cron sigue llamando cada minuto. Además, ni Resend ni web-push tenían corte por tiempo.
- **Evidencia:** `supabase/migrations/20261110000007_rpc_referencia.sql:643-651` y hasta `:670`. `20261110000009_cron_storage.sql:25-35`. `20261110000008_tareas_programadas.sql:195`. `apps/app/src/app/api/internal/deliveries/route.ts:15`, `:74-83`, `:109-123`, `:141-165` (líneas del código anterior al arreglo).
- **Impacto técnico:** avisos que nunca se entregan ni pasan a `failed`; un destino lento degrada la entrega de los demás.
- **Impacto funcional:** avisos perdidos sin que aparezcan como fallidos (sí aparecen bajo `sending` en las estadísticas de la Admin).
- **Riesgo y confianza:** medio-bajo. **Probable**: el defecto de código está confirmado; el zombi no se reprodujo y necesita una condición poco frecuente.
- **Solución recomendada:** (1) migración: en `svc_claim_deliveries`, pasar a `failed` las filas `sending` vencidas con 5 intentos antes de reclamar; (2) en el worker: timeout de 10 s en web-push, corte de 10 s sobre Resend y corte del lote a los 45 s; (3) test pgTAP.
- **Complejidad:** media.
- **Dependencias y efectos secundarios:** el corte del lote gasta un intento de las filas no procesadas (límite conocido; se puede bajar el lote a 25).
- **Criterio de aceptación:** una fila `sending` con 5 intentos y lock vencido queda `failed` tras la corrida siguiente y el cron deja de disparar; con un endpoint que no responde, el resto del lote se procesa.
- **Estado (segunda ronda):** **Corregido.** Base: `svc_claim_deliveries`, antes de reclamar, pasa a `failed` las filas `sending` con 5 intentos o más y el lock vencido (`supabase/migrations/20261117000001_plan_de_mejoras_rpc.sql`); tests en `tools/db/check.mjs` (con lock vencido pasa a `failed`; con lock vigente sigue en `sending`) y dos mutaciones que los hacen fallar. Worker: `apps/app/src/app/api/internal/deliveries/route.ts` ahora mira el error de `svc_complete_delivery` en las dos llamadas; si no pudo marcar, registra solo el id del aviso y el código y no lo cuenta como enviado (esta rama no tiene test propio). **Riesgo residual:** un aviso con muchas suscripciones lentas puede pasar los 60 s. No se confirmó leyendo `svc_claim_deliveries` que un aviso enviado y sin marcar se reintente al vencer el lock, como dice el comentario nuevo del worker. El criterio "el cron deja de disparar" no se observó en ejecución.
- **Estado tras la primera ronda (reemplazado):** Corregido en parte en `apps/app/src/app/api/internal/deliveries/route.ts` (los tres cambios del worker). **Pendiente:** la migración de `svc_claim_deliveries` y su test, y revisar el error de `svc_complete_delivery`. Sin la migración el zombi sigue siendo posible. Riesgo residual anotado por el revisor: un aviso con muchas suscripciones lentas puede pasar los 60 s.

#### P2-13 · El endpoint de push aceptaba cualquier URL https

- **Ids originales:** app-datos#2
- **Módulo:** `savePushSubscriptionAction` · `save_push_subscription` · worker
- **Descripción:** cualquier usuario autenticado podía guardar como suscripción de push una URL https arbitraria; el servidor le hace un POST cada vez que ese usuario tiene un aviso. Combinado con la falta de timeout, un servidor que no responde colgaba el lote entero.
- **Evidencia:** `apps/app/src/server/actions/profile.ts:150`. `supabase/migrations/20261111000006_rpc_perfil.sql:26` (única validación: `https://` y largo). `authenticated` tiene EXECUTE sobre la RPC. `route.ts:109-123`.
- **Impacto técnico:** SSRF ciego de impacto bajo (solo https, sin redirecciones, cuerpo cifrado, sin lectura de respuesta).
- **Impacto funcional:** un usuario autenticado podía demorar o dejar sin entregar los avisos de otros usuarios del mismo lote.
- **Riesgo y confianza:** medio-bajo. **Probable**: no se ejecutó de punta a punta.
- **Solución recomendada:** las dos cosas: el timeout (corta el bloqueo de la cola) y la lista de hosts permitidos (corta el SSRF) tanto en Zod como en la RPC, borrando en la misma migración las suscripciones con host no listado; test pgTAP.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** un navegador con un servicio de push fuera de la lista no puede activar avisos; hay que mantener la lista.
- **Criterio de aceptación:** `https://ejemplo.com/x` y `https://fcm.googleapis.com.evil.com/x` devuelven `INVALID_INPUT`; un endpoint de cada servicio real (FCM, Mozilla, Windows, Apple) se acepta.
- **Estado (segunda ronda):** **Corregido.** `save_push_subscription` valida el host con la misma expresión que el Zod (FCM, Mozilla, `notify.windows.com`, `push.apple.com` y subdominios, con `/` obligatoria después del host) en `supabase/migrations/20261117000001_plan_de_mejoras_rpc.sql`; el SSRF ciego por PostgREST quedó cerrado. La misma migración **borra las suscripciones existentes con host fuera de la lista**. Tests en `tools/db/check.mjs` (`ejemplo.com`, `fcm.googleapis.com.evil.com` y `evil.com/@fcm.googleapis.com` dan `INVALID_INPUT`; los cuatro servicios reales se aceptan); con el chequeo viejo fallan 3 tests. **No verificado:** el borrado de las suscripciones viejas no tiene escenario automático (PGlite arranca vacío).
- **Estado tras la primera ronda (reemplazado):** Corregido en parte: lista de hosts en el Zod de `apps/app/src/server/actions/profile.ts` y timeout en el worker. **Pendiente:** la misma regla en la RPC. Hasta entonces, quien llame la RPC directo por PostgREST saltea el Zod y **el SSRF ciego sigue abierto por esa vía**.

#### P2-14 · Los archivos del apto físico nunca se borran de Storage

- **Ids originales:** app-datos#5
- **Módulo:** bucket `medical` · `medicalAction`
- **Descripción:** el bucket no tiene política de borrado ni hay job o RPC que borre objetos. Cada apto nuevo agrega un archivo y deja el anterior. Si la RPC falla después de subir, el archivo queda huérfano (atajo comentado en el código). Matiz del verificador: `medical_clearances` es inmutable, así que los archivos reemplazados no son huérfanos, siguen referenciados como historial.
- **Evidencia:** `supabase/migrations/20261110000009_cron_storage.sql:43-54`. `apps/app/src/server/actions/medical.ts:46-49` y `:60`. `supabase/migrations/20261110000004_checkin_apto_avisos.sql:58`. Ningún `.remove()` sobre `medical` en el repo.
- **Impacto técnico:** crecimiento del bucket.
- **Impacto funcional:** retención sin plazo de documentos de salud (tema de minimización de datos). No hay exposición: están cifrados y la descarga es solo del dueño y auditada.
- **Riesgo y confianza:** medio-bajo. **Confirmado** en la base local; staging no visto.
- **Solución recomendada:** dos partes. (1) Sin decisión: si la RPC falla después de subir, borrar el objeto recién subido con el cliente privilegiado desde `src/server/privileged`. (2) **Decisión del dueño**: plazo de retención de aptos reemplazados o vencidos; el diseño tiene que contemplar que la tabla es inmutable.
- **Complejidad:** media.
- **Dependencias y efectos secundarios:** borrar es irreversible; cuidar las claves de cifrado retiradas.
- **Criterio de aceptación:** un archivo huérfano desaparece; tras cargar dos aptos y correr la limpieza acordada queda lo que diga la regla.
- **Estado (segunda ronda):** **Corregido en parte.** Parte 1 hecha: si `record_medical_clearance` falla con una respuesta de la base, `apps/app/src/server/actions/medical.ts` borra el archivo recién subido con `removeOrphanMedicalFile` (`apps/app/src/server/privileged/medical-storage.ts`, nuevo, con la secret key). Ante un **corte de red no borra**: la base pudo haber guardado el apto y borrar es irreversible (defecto que encontró y corrigió el revisor); en ese caso puede quedar un huérfano. Tests: `apps/app/src/server/actions/medical.test.ts`. Para poder importar desde `privileged`, `apps/app/eslint.config.mjs` apaga `no-restricted-imports` para `medical.ts` (mismo patrón que la Admin con `emergency.ts`): en ese archivo tampoco rigen las otras prohibiciones de esa regla. **Pendiente:** la parte 2 (plazo de retención) espera la decisión DEC-09. **No verificado:** el borrado contra el Storage local real (probado con mocks).
- **Estado tras la primera ronda (reemplazado):** Pendiente.

#### P2-15 · La rotación de claves no recifraba `gym_join_requests.phone_encrypted`

- **Ids originales:** app-datos#3, infra#1
- **Módulo:** `tools/keys/rotate.mts` · `docs/operacion/rotacion-claves.md`
- **Descripción:** el script rotaba cuatro columnas y la base tiene una quinta con el mismo esquema. El runbook indica retirar la clave vieja cuando el dry-run dice "Recifrados: 0", y ese conteo no miraba esta tabla. Un pedido de ingreso creado antes de la rotación y aprobado después de retirar la clave deja en la ficha un teléfono ilegible; la exportación lo oculta devolviendo la celda vacía.
- **Evidencia:** `tools/keys/rotate.mts:13-18` y `:84`. `supabase/migrations/20261110000003_socios_planes_cuotas.sql:73`. `20261112000001_arreglos_revision_externa.sql:208`. `20261111000004_rpc_invitaciones.sql:135-137`. `docs/operacion/rotacion-claves.md:36` y `:46`. `reportes/exportar/route.ts:52-59`. Base local: 5 columnas `*_encrypted`; la tabla tiene 0 filas.
- **Impacto técnico y funcional:** pérdida acotada y recuperable a mano (el original sigue en `user_contacts`, que sí se rota). La ventana es angosta.
- **Riesgo y confianza:** medio-bajo: riesgo de un procedimiento manual poco frecuente. **Confirmado.**
- **Solución aplicada:** se agregó la tabla a `TARGETS` y al runbook.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** ninguno (la tabla no tiene triggers y el rol de servicio puede actualizarla).
- **Criterio de aceptación:** el dry-run cuenta también las filas de `gym_join_requests`; después de rotar no queda ninguna con la clave vieja.
- **Estado:** **Corregido** en `tools/keys/rotate.mts` y `docs/operacion/rotacion-claves.md`. No verificado: el script no se corrió contra la base. No se agregó la guardia opcional que compara `TARGETS` con las columnas cifradas.

#### P2-16 · El simulacro de restore no probaba lo que decía

- **Ids originales:** infra#2
- **Módulo:** `docs/operacion/backup-y-restore.md` · `tools/keys/rotate.mts`
- **Descripción:** el doc afirmaba que "Recifrados: 0" prueba que las claves descifran los datos restaurados. El script saltea toda fila cuyo id de clave coincide con el activo sin intentar descifrarla: con el id correcto y bytes equivocados, o con las tablas vacías, da 0 igual. Además el paso manual pedía "mirar" una ficha (valor enmascarado, no descifra).
- **Evidencia:** `tools/keys/rotate.mts:57` y `:84`. `packages/crypto/src/index.ts:92-94`. `docs/operacion/backup-y-restore.md:24`, `:27`, `:29`, `:30`. `docs/operacion/00_LEEME.md:9` ("mensual") contra `backup-y-restore.md:16` ("trimestral"). `rotacion-claves.md:14` (id de ejemplo repetible entre entornos).
- **Impacto técnico y funcional:** un restore con claves incorrectas pasa el simulacro y se descubre recién en producción.
- **Riesgo y confianza:** medio: falsa garantía operativa en un procedimiento que todavía no corrió contra un proyecto real. **Confirmado** por lectura; el script no se ejecutó.
- **Solución aplicada:** modo `--verify` que descifra todas las filas sin escribir, imprime "Verificados: N", sale con 2 si alguna falla y con 1 si N es 0. El runbook usa `--verify` con las tres claves, y el paso 5 pide "Ver completo", buscar por teléfono y descargar un apto.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** `--verify` no prueba el índice ciego ni los archivos del apto; por eso el paso manual.
- **Criterio de aceptación:** con claves de id correcto y bytes distintos, `--verify` sale con código 2 y lista `tabla:id`; con las correctas imprime "Verificados: N" y sale con 0; con tablas vacías sale distinto de 0.
- **Estado:** **Corregido en parte** en `tools/keys/rotate.mts` y `docs/operacion/backup-y-restore.md`. **Pendiente:** correr `--verify` contra Supabase local (no se corrió ni con claves correctas ni equivocadas), unificar la frecuencia del simulacro y definir dónde se anota (decisión del dueño).

#### P2-17 · No existía ningún `.env.example`

- **Ids originales:** infra#3
- **Módulo:** configuración de entornos
- **Descripción:** el README manda a copiar `apps/app/.env.example` y `apps/admin/.env.example`, que no existían; y aunque se crearan, el `.gitignore` de cada app los ignoraba. Es además un criterio de aceptación del plan.
- **Evidencia:** `README.md:119-120`. `apps/app/.gitignore:34` y `apps/admin/.gitignore:34`. `docs/implementacion-v1/04_PLAN_DE_TAREAS.md:38`. `.gitleaks.toml:36`.
- **Impacto técnico y funcional:** puesta en marcha manual rota y ninguna lista canónica de variables al armar staging o producción.
- **Riesgo y confianza:** bajo-medio. **Confirmado.**
- **Solución aplicada:** `!.env.example` en los dos `.gitignore` y los dos archivos con las variables que cada app lee de verdad, sin valores reales. El de la Admin no incluye `SUPABASE_SECRET_KEY` porque su código no la usa.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** ninguno.
- **Criterio de aceptación:** `git check-ignore` no matchea los ejemplos; los pasos del README funcionan en un clon limpio; gitleaks no los marca.
- **Estado:** **Corregido** en `apps/app/.env.example`, `apps/admin/.env.example` y los dos `.gitignore`. No verificado: clon limpio ni gitleaks local.

#### P2-18 · Cobertura: cero tests de Server Actions, Route Handlers y de la Admin

- **Ids originales:** infra#7
- **Módulo:** pruebas
- **Descripción:** al inicio había 9 archivos de tests unitarios, todos de librerías puras. Ninguna de las 15 Server Actions de la app ni de las 8 de la Admin tenía test, ni los 8 Route Handlers, ni `toUserError`. La Admin corría con `--passWithNoTests` y cero archivos. En base, 7 RPC no aparecían por nombre en ninguna suite; corrección del verificador: 3 de ellas sí entran en el barrido genérico de autorización, así que sin ningún test quedaban 4 (`admin_set_platform_staff`, `admin_list_platform_staff`, `admin_list_access_grants`, `my_workspaces`). La regla "último superadmin" que `docs/operacion/alta-de-equipo.md:27,34` da por garantizada no existe como chequeo propio.
- **Evidencia:** `apps/admin/package.json:11`. `supabase/tests/01_aislamiento.test.sql:34-52`. `tools/db/check.mjs:724`, `:1219`, `:1333`. `e2e/04-admin.spec.ts:17`.
- **Impacto técnico y funcional:** regresiones del lado TypeScript en código de dinero o seguridad, y en la administración de roles de plataforma, no las detecta ninguna suite.
- **Riesgo y confianza:** medio. **Confirmado.**
- **Solución recomendada:** solo agregar tests, en este orden: escenarios en `check.mjs` para `admin_set_platform_staff`, los dos listados, `checkin_manual` y `my_workspaces`; test de `toUserError`; test del handler del worker sin cabecera (espera 401); opcional, una guardia que cruce `pg_proc` contra el texto de `check.mjs`. Dejar al dueño la decisión de eliminar `set_gym_member_email` y `update_gym_plan` (sin uso).
- **Complejidad:** media.
- **Dependencias y efectos secundarios:** ninguno.
- **Criterio de aceptación:** cada RPC de `public` aparece al menos en un escenario; la Admin tiene tests.
- **Estado (segunda ronda):** **Corregido en parte.** Lo que se sumó: (1) escenarios en `tools/db/check.mjs` para las RPC que no tenían ninguno: `admin_set_platform_staff`, `admin_list_platform_staff`, `admin_list_access_grants`, `checkin_manual` y `my_workspaces`, más la regla del último superadmin en secuencia; (2) `apps/app/src/lib/errors.test.ts` (8 casos de `toUserError`; encontró el bug P3-63); (3) `apps/app/src/app/api/internal/deliveries/route.test.ts` (7 casos del worker); (4) `apps/app/src/server/athlete.test.ts` y `apps/app/src/server/actions/medical.test.ts`; (5) E2E nuevos: pausar, reanudar y anular un pago (`e2e/01`), `/planes`, ficha del gimnasio con conteo de socios, dos cobros parciales y "Salir" (`e2e/04`), 404 en español (`e2e/06` y `e2e/04`) y recuperar la contraseña con MFA (`e2e/07`). Esos tests encontraron además el hallazgo P2-27. **Pendiente:** la mayoría de las Server Actions de las dos apps y los demás Route Handlers siguen sin test; la pantalla de error no tiene E2E; la Admin sigue con un solo archivo de tests unitarios (2 tests); no se hizo la guardia opcional que cruza `pg_proc` contra `check.mjs`, así que el criterio "cada RPC de `public` aparece al menos en un escenario" no está comprobado de forma automática; la decisión sobre `set_gym_member_email` y `update_gym_plan` sigue abierta. Los E2E nuevos no se verificaron por mutación.
- **Estado tras la primera ronda (reemplazado):** Pendiente. Durante las correcciones se sumaron 10 tests unitarios (5 archivos nuevos: `proxy`, `workspaces`, `debt`, `date-time` y `payment-result`), 16 escenarios de base y 1 aserción pgTAP, pero ninguno de los que pide este hallazgo.

#### P2-19 · No existía ningún `loading.tsx`, `error.tsx` ni `not-found.tsx`

- **Ids originales:** ux#1, arquitectura#6
- **Módulo:** `apps/app` y `apps/admin` · App Router
- **Descripción:** ninguna de las dos apps definía estados de carga, de error ni de "no encontrado". Todas las páginas son dinámicas: con mala señal el socio no veía ningún feedback, y los 26 `notFound()` y cualquier excepción de render caían en las pantallas por defecto de Next, en inglés.
- **Evidencia:** `git ls-files` sin ningún archivo de ese tipo. `apps/app/src/app/layout.tsx:33` y `apps/admin/src/app/layout.tsx:23`. Tests que condicionan el arreglo: `e2e/04-admin.spec.ts:8` y `:12` (exigen 404) y `e2e/03-aislamiento-y-teclado.spec.ts:44`.
- **Impacto técnico:** sin límites de error.
- **Impacto funcional:** la app parece colgada en el celular; errores y 404 en inglés, sin forma de reintentar. No es un problema de seguridad.
- **Riesgo y confianza:** medio (usabilidad e idioma). **Confirmado.**
- **Solución aplicada:** en `apps/app`: `not-found.tsx`, `error.tsx` (texto fijo, botón "Reintentar", no muestra ni registra el error) y `loading.tsx` en la zona del deportista y en el panel. En `apps/admin`: solo `not-found.tsx` y `error.tsx`.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** con `loading.tsx`, los `notFound()` de las páginas (no los de los layouts) responden 200 con el texto "No encontramos esa página" transmitido. La Admin no lleva `loading.tsx` justamente para conservar su 404. Un error en una página del panel reemplaza también el menú lateral hasta reintentar.
- **Criterio de aceptación:** una URL inexistente y un error forzado muestran pantallas en español con vuelta; con red lenta aparece "Cargando…"; `e2e/03` y `e2e/04` pasan.
- **Estado (segunda ronda):** **Corregido.** Se agregó `global-error.tsx` en las dos apps (`apps/app/src/app/global-error.tsx` y `apps/admin/src/app/global-error.tsx`): trae su propio `<html lang="es-AR">`, texto fijo en español y botón "Reintentar"; no muestra ni registra el error. El 404 en español quedó cubierto por E2E en la app (`e2e/06-landing.spec.ts`, con sesión: sin sesión el proxy redirige a `/login` por diseño) y en la Admin (`e2e/04-admin.spec.ts`). **No verificado:** la pantalla de error (`error.tsx` y `global-error.tsx`) no tiene E2E ni se forzó un error en el navegador; no se confirmó que haya un `error.tsx` que cubra las rutas de `(athlete)`.
- **Estado tras la primera ronda (reemplazado):** Corregido en parte en `apps/app/src/app/{not-found,error}.tsx`, `apps/app/src/app/(athlete)/loading.tsx`, `apps/app/src/app/(business)/panel/[slug]/loading.tsx` y `apps/admin/src/app/{not-found,error}.tsx`. Omitido a propósito: `global-error.tsx` (un fallo del layout raíz seguiría saliendo en inglés). El E2E posterior pasó, incluido el test de aislamiento que dependía de estos archivos. No visto a mano en navegador.

#### P2-20 · Los errores de lectura se tragaban

- **Ids originales:** ux#2
- **Módulo:** `apps/app/src/server/athlete.ts` · `server/workspaces.ts` · layouts
- **Descripción:** `getMyGyms` descarta el error de las consultas y sigue con listas vacías: con la consulta de cuotas fallida, `/inicio` muestra en verde "Sin cuotas pendientes". `getWorkspaces` devolvía `null` ante cualquier error y los layouts lo leían como "sin perfil": una falla transitoria mandaba a `/onboarding` (o a un 404 en el panel).
- **Evidencia:** `apps/app/src/server/athlete.ts:28-29`, `:32`, `:58`. `apps/app/src/app/(athlete)/inicio/page.tsx:57`. `cuotas/page.tsx:25`. `server/workspaces.ts:10` (antes del arreglo). `(athlete)/layout.tsx:8`, `(business)/layout.tsx:7`. `packages/core/src/workspaces.ts:19`.
- **Impacto técnico:** el error se confunde con el estado vacío.
- **Impacto funcional:** un socio con deuda puede leer que está al día cuando en realidad falló la consulta.
- **Riesgo y confianza:** medio (información engañosa sobre deuda ante una falla transitoria). **Confirmado.**
- **Solución recomendada:** en `getWorkspaces`, separar "sin sesión" (devuelve `null`) de "falló" (lanza con solo el código); en `getMyGyms`, lanzar si falla cualquiera de las dos consultas; depende de que exista `error.tsx` (P2-19).
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** `getWorkspaces` ahora lanza también en login, `auth/callback`, `auth/confirm` y onboarding: ante una falla se ve la pantalla de error en vez de `/onboarding`. Suma una llamada a `getClaims` por render. Caso no cubierto (anotado por el revisor): si falla `getClaims` por un error transitorio, sigue devolviendo `null`.
- **Criterio de aceptación:** con `my_workspaces` o `invoice_balances` fallando, el socio ve la pantalla de error en español y no "Sin cuotas pendientes" ni el onboarding.
- **Estado (segunda ronda):** **Corregido.** `getMyGyms` (`apps/app/src/server/athlete.ts`) ahora lanza `getMyGyms failed: <código>` si falla la consulta de gimnasios o la de `invoice_balances`; el socio ve la pantalla de error en vez de "Sin cuotas pendientes". Test: `apps/app/src/server/athlete.test.ts` (3 casos; sin el `throw` fallan 2). **Lo que queda:** una falla transitoria de `getClaims` sigue devolviendo `null` en `getWorkspaces` (caso ya anotado). No visto en navegador.
- **Estado tras la primera ronda (reemplazado):** Corregido en parte en `apps/app/src/server/workspaces.ts`, con `workspaces.test.ts` (3 casos). **Pendiente:** `getMyGyms` en `apps/app/src/server/athlete.ts` sigue tragándose el error; el texto verde engañoso todavía puede aparecer.

#### P2-21 · `/c/[token]` mostraba siempre "el código venció"

- **Ids originales:** ux#3
- **Módulo:** `apps/app` · `(athlete)/c/[token]`
- **Descripción:** la pantalla de resultado del check-in no pasaba el error por `toUserError`. `checkin_by_qr` puede fallar por token inválido, por no ser socio, por demasiados intentos o por gimnasio suspendido, y al socio siempre se le decía que el código venció. Tampoco tenía ningún link de salida.
- **Evidencia:** `apps/app/src/app/(athlete)/c/[token]/page.tsx:26` y `:32-33`. `supabase/migrations/20261110000007_rpc_referencia.sql:503-513`. `apps/app/src/lib/errors.ts:18`, `:23`, `:24`, `:25`. Corrección del verificador: los intentos fallidos no cuentan para el rate limit (se revierten con la transacción).
- **Impacto funcional:** mensaje equivocado en la puerta del gimnasio; reintentos inútiles y consultas a recepción.
- **Riesgo y confianza:** bajo-medio. **Confirmado.**
- **Solución aplicada:** el error pasa por `toUserError`; token inválido o desconocido conservan el texto de los 45 segundos, el resto muestra su mensaje. Link "Ir a mi inicio" en todos los casos y "Ver mis cuotas" en el caso rojo.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** el texto de "gimnasio suspendido" está escrito para el staff y queda raro para un socio (anotado, no cambiado).
- **Criterio de aceptación:** quien no es socio ve "No figurás como socio de este gimnasio…"; hay link a `/inicio` siempre.
- **Estado:** **Corregido** en `apps/app/src/app/(athlete)/c/[token]/page.tsx`. Sin test nuevo.

#### P2-22 · Foco visible con contraste insuficiente

- **Ids originales:** ux#5
- **Módulo:** `packages/ui` (`button.tsx`, `input.tsx`, `styles.css`) · `apps/app` panel
- **Descripción:** Button e Input reemplazan el contorno del navegador por un anillo con `--ring` al 50 %. Con los valores reales daba 1,66:1 sobre el fondo y 1,72:1 sobre tarjeta (se busca 3:1). En "Primeros pasos" el foco es lima sobre tarjeta blanca: 1,32:1. El doc de accesibilidad afirma que no hay `outline: none` en el repo, lo que es falso.
- **Evidencia:** `packages/ui/src/components/button.tsx:7`, `input.tsx:10` y `:12`, `packages/ui/src/styles.css:36`, `:38`, `:54`, `:57` (valores anteriores). `apps/app/src/app/(business)/panel/[slug]/page.tsx:52`. `docs/accesibilidad/revision-pre-piloto.md:16`. Contrastes recalculados por el verificador con la fórmula WCAG. axe no mide el indicador de foco.
- **Impacto funcional:** quien navega con teclado casi no ve dónde está el foco.
- **Riesgo y confianza:** bajo-medio (accesibilidad AA). **Confirmado** por cálculo; no mirado en navegador.
- **Solución aplicada:** `--ring` claro pasó a `#6b880a` y el anillo es sólido: 3,70:1 sobre fondo, 4,08:1 sobre tarjeta, 3,53:1 sobre `muted`.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** el foco se ve más marcado en las dos apps.
- **Criterio de aceptación:** con Tab, el anillo de cualquier botón, input y de los links de Primeros pasos mide >= 3:1 contra su fondo.
- **Estado (segunda ronda):** **Corregido.** Los links de "Primeros pasos" pasaron de `ring-brand` a `ring-ring` en `apps/app/src/app/(business)/panel/[slug]/page.tsx`, y la fila "Foco visible" de `docs/accesibilidad/revision-pre-piloto.md` ya no afirma que no hay `outline: none`. Sin test (cambio de clase) y no visto en navegador. **Lo que queda, fuera del criterio de esta ficha:** tres `focus-visible:ring-brand` cuyo contraste contra su fondo no se midió: `panel/[slug]/layout.tsx:63`, `panel/[slug]/panel-nav.tsx:22` y `panel/[slug]/checkin/kiosk.tsx:103`.
- **Estado tras la primera ronda (reemplazado):** Corregido en parte en `packages/ui/src/styles.css`, `button.tsx` e `input.tsx`. **Pendiente:** `apps/app/src/app/(business)/panel/[slug]/page.tsx:52` sigue con `ring-brand` sobre blanco (1,32:1) y `docs/accesibilidad/revision-pre-piloto.md:16` sigue con la afirmación falsa.

#### P2-23 · Kiosco: sin aria-live, sin manejo de cortes de red, X roja de 2,99:1 y sin "Apto vencido"

- **Ids originales:** ux#6
- **Módulo:** `apps/app` · `panel/[slug]/checkin/kiosk.tsx`
- **Descripción:** cuatro cosas en la misma pantalla. (1) Faltaba `aria-live`, que el spec pide. (2) Las llamadas periódicas no atrapaban rechazos y, aun con un error controlado, el QR viejo seguía en pantalla tapando el aviso: sin red los socios escaneaban un código muerto. (3) El kiosco es negro y usaba los tokens del tema claro: el rojo daba 2,99:1. (4) El plan pide mostrar "Apto vencido" y no se mostraba.
- **Evidencia:** `kiosk.tsx:8`, `:18-25`, `:29`, `:34-35`, `:59`, `:72`, `:88` (código anterior). `packages/ui/src/styles.css:50`, `:55`, `:56`, `:62-83`. `apps/app/src/server/actions/checkin.ts:52`. `docs/implementacion-v1/05_PANTALLAS_Y_FLUJOS.md:138` y `04_PLAN_DE_TAREAS.md:229`.
- **Impacto funcional:** con wifi inestable, QR vencido sin aviso; el estado "cuota vencida" apagado a distancia. El estado no dependía solo del color (el texto va en blanco).
- **Riesgo y confianza:** bajo-medio. **Confirmado** por lectura y cálculo; no probado en navegador.
- **Solución aplicada:** los rechazos se atrapan y cualquier error limpia el QR ("Sin conexión. Reintentando…"); clase `dark` en el contenedor (rojo 7,06:1, verde 11,30:1, amarillo 11,79:1 sobre negro); región `aria-live="polite"` siempre montada; texto "Apto vencido" cuando `medical_valid` es falso.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** **"Apto vencido" también aparece si el socio nunca cargó un apto**; en un gimnasio que no lo pide saldría en cada ingreso, en una pantalla que ve todo el que pasa. Es decisión de producto. Tras un deploy nuevo el kiosco puede quedar en "Sin conexión" hasta recargar.
- **Criterio de aceptación:** cortando la red, a los 30 s el kiosco muestra el aviso en vez del QR y se recupera solo; el ícono rojo mide >= 3:1; un lector de pantalla anuncia el ingreso.
- **Estado:** **Corregido** en `kiosk.tsx`. Sin test (no hay infraestructura de tests de componentes). **Pendiente menor:** declarar `medical_valid` en el tipo de `server/actions/checkin.ts:52` (hoy el kiosco usa un tipo local). La prueba de 8 horas sigue pendiente según `docs/planes/estado.md`.

#### P2-24 · `/perfil` y el resultado del check-in no tenían forma visible de volver

- **Ids originales:** ux#7
- **Módulo:** `apps/app` · `(athlete)/perfil`, `(athlete)/c/[token]`
- **Descripción:** el deportista no tiene barra de navegación fija; `/perfil` y el resultado del check-in no tenían link de vuelta. Matiz del verificador: no era un callejón sin salida estricto (la campanita lleva a `/avisos`, que sí vuelve), pero el staff que llegaba desde "Mi perfil" del panel no tenía cómo volver al panel.
- **Evidencia:** `apps/app/src/app/(athlete)/perfil/page.tsx:35` y `:80`. `c/[token]/page.tsx:1-3`. `(athlete)/layout.tsx:12-14`. `manifest.ts:8` y `:10`. `(business)/panel/[slug]/layout.tsx:99`.
- **Impacto funcional:** navegación confusa dentro de la PWA instalada.
- **Riesgo y confianza:** bajo. **Confirmado.**
- **Solución aplicada:** "← Inicio" arriba del título de `/perfil` y, si la persona es staff, "← Panel"; link a `/inicio` en el resultado del check-in.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** ninguno. Fuera de alcance: un staff sin membresías que abre la PWA cae en `/inicio` sin link al panel.
- **Criterio de aceptación:** desde `/perfil` y desde el resultado del check-in se vuelve con un toque, a 375 px.
- **Estado:** **Corregido** en `apps/app/src/app/(athlete)/perfil/page.tsx` y `c/[token]/page.tsx`.

#### P2-25 · Fechas y horas renderizadas en el servidor sin zona horaria

- **Ids originales:** arquitectura#2
- **Módulo:** `apps/app` y `apps/admin` · formato de fechas
- **Descripción:** siete líneas de Server Components formateaban `timestamptz` sin `timeZone`. Usan la zona del servidor: en la PC local es Argentina y no se nota; en un hosting en UTC salen corridas 3 horas (un check-in de las 21:30 se vería como 00:30 del día siguiente).
- **Evidencia:** `socios/page.tsx:187`, `en-riesgo/page.tsx:68`, `socios/[id]/page.tsx:331`, `(athlete)/avisos/page.tsx:60`, `apps/admin/src/app/(admin)/auditoria/page.tsx:59`, `operacion/page.tsx:52` y `:78`. Uso correcto de contraste: `reportes/exportar/route.ts:43-50`. Que el hosting corra en UTC es conocimiento de la plataforma, no comprobado contra un deploy.
- **Impacto funcional:** último ingreso, historial, avisos y auditoría con hora (y a veces día) equivocados en producción. No hay datos corruptos.
- **Riesgo y confianza:** bajo-medio. **Confirmado** en el código; el efecto en producción es **Probable**.
- **Solución aplicada:** `formatDateTime` con zona de Buenos Aires y formato de 24 h, usado en los ingresos de la ficha, en `/avisos` y en el exportador; las fechas sin hora usan `formatDate(gymToday(...))`.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** el CSV de reportes pasa de "09:30 p. m." a "21:30".
- **Criterio de aceptación:** `2026-11-12T00:30:00Z` se muestra con `11/11/2026` y `21:30`; no quedan `toLocale*` sin zona sobre timestamps en Server Components.
- **Estado (segunda ronda):** **Corregido.** `formatDateTime` se movió a `packages/core/src/format.ts` (test en `packages/core/src/format.test.ts`); `apps/app/src/lib/date-time.ts` y `date-time.test.ts` **se borraron**. Lo usan ahora también la Admin (`apps/admin/src/app/(admin)/auditoria/page.tsx` y `operacion/page.tsx`, los tres `toLocaleString` reemplazados) y `apps/app/src/app/(business)/panel/[slug]/plan-gymbros/page.tsx`, que ahora muestra fecha **y hora** del pago (antes solo la fecha). No quedan imports de `@/lib/date-time`. No visto en navegador ni contra un hosting en UTC.
- **Estado tras la primera ronda (reemplazado):** Corregido en parte en `apps/app/src/lib/date-time.ts` (con `date-time.test.ts`, archivos que ya no existen) y las 5 páginas de la app. **Pendiente:** las 3 líneas de la Admin (`auditoria/page.tsx:59`, `operacion/page.tsx:52` y `:78`, comprobado que siguen igual) y `plan-gymbros/page.tsx:221`. El helper quedó en la app y no en `packages/core`.

#### P2-26 · `getWorkspaces()` sin memoizar: `my_workspaces` se pedía 3 veces por pantalla

- **Ids originales:** arquitectura#3
- **Módulo:** `apps/app` y `apps/admin` · carga de datos
- **Descripción:** no había ningún `cache()` de React. Los dos layouts del panel y cada página llamaban a `getWorkspaces()` por separado, y `my_gym_access` se repetía. Conteo por lectura de código: hasta 10 idas a Supabase en la lista de socios y 13 en la ficha (son techos, no valores fijos). En la Admin, `requirePlatformStaff()` corre en el layout y en cada página.
- **Evidencia:** `apps/app/src/server/workspaces.ts:7-12`. `(business)/layout.tsx:6`, `panel/[slug]/layout.tsx:34` y `:47`, `socios/page.tsx:50` y `:59`. `apps/admin/src/server/guard.ts:10-12`. **No se midieron tiempos ni se contó en el log de Supabase.**
- **Impacto técnico y funcional:** latencia y llamadas de más en cada navegación del panel. Sin impacto de seguridad.
- **Riesgo y confianza:** bajo. **Confirmado** el código; el efecto en milisegundos **no está medido**.
- **Solución aplicada:** `getWorkspaces` envuelta en `cache()` y un `getGymWritable(gymId)` cacheado, usado en el layout del panel, la lista de socios y registrar cobro.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** `cache()` solo deduplica dentro de un mismo render; el revisor comprobó que ninguna acción llama dos veces en el mismo pedido.
- **Criterio de aceptación:** con el log de Supabase local, abrir la lista de socios dispara 1 sola llamada a `my_workspaces` y 1 a `my_gym_access`.
- **Estado (segunda ronda):** **Corregido.** `requirePlatformStaff` (`apps/admin/src/server/guard.ts`) quedó envuelta en `cache()`: layout y página comparten una sola llamada a `my_workspaces` por pedido. Los 14 archivos que la llaman lo hacen sin argumentos, así que la firma no cambia. Sin test nuevo (lo cubre el typecheck). **No verificado:** el criterio de aceptación sigue sin medirse (no se contaron llamadas en el log de Supabase). Los opcionales (consultas en paralelo en la ficha, conteos exactos del inicio del panel, `/buscar`) no se hicieron.
- **Estado tras la primera ronda (reemplazado):** Corregido en parte en `apps/app/src/server/workspaces.ts` y sus tres llamadores; faltaba `requirePlatformStaff` de la Admin.

#### P2-27 · Dos superadmins que se desactivan a la vez dejaban la plataforma sin superadmin (hallazgo nuevo de la segunda ronda)

- **Ids originales:** ninguno. Lo encontró el agente de tests de base de la segunda ronda al escribir los escenarios de `admin_set_platform_staff` (P2-18), y lo confirmó su revisor leyendo la definición vigente.
- **Módulo:** Postgres · `public.admin_set_platform_staff` · `platform_staff`
- **Descripción:** la regla "siempre queda un superadmin activo" era solo el bloqueo del auto-descenso (nadie se desactiva ni se baja de rol a sí mismo). `private.assert_platform_role` lee `platform_staff` sin bloquear. Dos superadmins que se desactivan uno al otro al mismo tiempo pasan los dos la autorización (READ COMMITTED, filas distintas, no se esperan) y, si ambos confirman, quedan cero superadmins activos.
- **Evidencia:** definición anterior de `admin_set_platform_staff` (única guarda: `if p_user_id = auth.uid() and (not p_active or p_role <> 'superadmin')`). Reproducción manual en la base local: dos sesiones `psql` solapadas, cada una como un superadmin de prueba desactivando al otro; las dos terminaron sin error ni espera (ambas con ROLLBACK, usuarios de prueba borrados). Reproducción automática: el escenario 3 de `tools/db/concurrencia.mjs` **falla sin la migración `20261117000003`** y pasa con ella. `docs/operacion/alta-de-equipo.md` daba la regla por garantizada.
- **Impacto técnico:** una invariante de seguridad que se sostenía en secuencia pero no bajo concurrencia.
- **Impacto funcional:** sin ningún superadmin activo nadie puede nombrar equipo de plataforma ni hacer lo que solo ese rol puede desde la Admin; la salida es un cambio directo en la base con la secret key.
- **Riesgo y confianza:** medio-bajo en probabilidad (hacen falta dos superadmins actuando a la vez uno contra el otro), alto en consecuencia para la operación; sin fuga ni pérdida de datos. **Confirmado** (reproducido). Se le asignó P2 por esa combinación; es un criterio de este documento, no del verificador adversarial.
- **Solución aplicada:** `admin_set_platform_staff` toma un `pg_advisory_xact_lock` (un cambio de equipo por vez: el segundo espera y ve lo que dejó el primero) y, después de escribir, falla con `INVALID_INPUT` (`last_superadmin`) si no queda ningún superadmin activo. Misma firma.
- **Complejidad:** baja.
- **Dependencias y efectos secundarios:** un cambio de equipo que dejaría la plataforma sin superadmin ahora devuelve error (antes pasaba solo en el caso concurrente). No hay protección a nivel de tabla: un `update` directo como `postgres` o con la secret key todavía puede dejar cero superadmins. Un `p_user_id` inexistente sigue cayendo en el error crudo de la clave foránea (P3-23).
- **Criterio de aceptación:** con dos superadmins que se desactivan entre sí a la vez, entra uno solo y siempre queda uno activo.
- **Estado:** **Corregido** en `supabase/migrations/20261117000003_ultimo_superadmin.sql`, con el escenario 3 de `tools/db/concurrencia.mjs` (2 aserciones; la corrida pasó de 4 a 6 OK) y los escenarios en secuencia de `tools/db/check.mjs`. Aplicada solo en la base local. **No verificado:** esta migración no tiene informe de revisor adversarial ni prueba por mutación en los informes de la ronda; la evidencia es el escenario que falla sin ella. Nada en staging.

### 4.3 P3 (63)

**Segunda ronda:** cambiaron P3-16 (Corregido en parte) y se sumó P3-63 (Corregido). P3-23, P3-29 y P3-60 llevan una nota y siguen en el mismo estado. El resto no se tocó.

**Aviso:** los P3 no pasaron por el verificador adversarial, salvo los nueve marcados con (V), que son hallazgos que el verificador bajó desde P2. El resto es el reporte de un solo auditor: tomar la evidencia como punto de partida y confirmarla antes de corregir. Complejidad: B = baja, M = media. Para no alargar las tablas, las migraciones se citan solo por nombre de archivo (todas están en `supabase/migrations/`) y las páginas del panel sin el prefijo `apps/app/src/app/(business)/panel/[slug]/`.

#### Seguridad, RLS y RPC del gimnasio

| Código | Módulo | Problema | Evidencia | Solución | Compl. | Estado |
|---|---|---|---|---|---|---|
| P3-01 | RLS (`private.owns_gym_member`) | Un socio archivado sigue leyendo sus cuotas, pagos, check-ins y apto. Son sus propios datos; no está escrito si es lo buscado | `20261110000006_rls.sql:67-104`; `owns_gym_member` no mira `status` | Decisión de producto: documentarlo o sumar `status = 'active'` | B | **Pendiente** |
| P3-02 | RLS (`payments`, `invoices`) | El socio puede leer por select directo `payments.notes`, `void_reason` y motivos de ajuste. **Potencial**: no consta si esas notas son internas | `20261110000006_rls.sql:80-81`; `20261110000003_socios_planes_cuotas.sql:240-241`, `:177` | Grants por columna, o avisar en pantalla que la nota la ve el socio | M | **Pendiente** |
| P3-03 | RLS (`gym_members`, `gym_join_requests`) | Todo el staff, incluido el entrenador, lee columnas cifradas, HMAC y la ruta del apto por select directo, sin auditoría. Sin fuga mientras las claves estén a salvo | `20261110000006_rls.sql:47-48`, `:103-104`; `20261110000009_cron_storage.sql:52-58` | Más adelante: SELECT por columnas y leer esos campos solo desde RPC | M | **Pendiente** |
| P3-04 | Storage (`avatars`, `medical`) | Subidas sin tope de cantidad y sin atar la ruta a una ficha real. Abuso de almacenamiento, sin fuga | `20261112000004_avatars_storage.sql:7-11`; `20261110000009_cron_storage.sql:46-50` | Job de limpieza de objetos no referenciados, con test | M | **Pendiente** |
| P3-05 | RPC equipo | Carrera en `LAST_OWNER`: dos dueños que se revocan a la vez podían dejar el gimnasio sin dueño. **Probable** | `20261111000002_rpc_equipo.sql:123-176` | Serializar por gimnasio antes del conteo | B | **Corregido** en la migración `20261116000001` (sección 7). Sin test de concurrencia |
| P3-06 | `private.rate_limit` | Los rate limits no cuentan los intentos fallidos (se revierten con la transacción). La fuerza bruta de tokens no es viable por entropía (~244 bits) | `20261110000001_base.sql:117`; `20261110000007_rpc_referencia.sql:504`, `:610` | Documentar el comportamiento real en `docs/seguridad/revision-pre-piloto.md`, o limitar en el servidor | B | **Pendiente** |
| P3-07 | RPC socios / perfil / planes | Con NULL explícito, `not in` y `!~` dan NULL y la validación no cortaba (`reveal_member_contact`, `set_my_phone`, aumentos de precio) | `20261110000007_rpc_referencia.sql:269`, `:138`; `20261114000001_arreglos_auditoria.sql:185-237` | `is null or …` y `coalesce` antes de validar | B | **Corregido** en la migración `20261116000001` (sección 3), con 4 escenarios en `tools/db/check.mjs` |
| P3-08 | RPC `get_gym_member` | El entrenador recibe `phone_hint` y `email_hint` y sus aperturas de ficha no se auditan (difiere del contrato) | `20261111000003_rpc_socios.sql:66`, `:106`; `03_BASE_DE_DATOS_Y_RPC.md:127` | Quitar los hints en la rama del entrenador y auditar antes del `return` | B | **Pendiente** |
| P3-09 | RPC invitaciones | Una invitación de socio seguía siendo aceptable después de archivar la ficha | `20261110000007_rpc_referencia.sql:602-640` (`:632`) | `and status = 'active'` en el update | B | **Corregido** en la migración `20261116000001` (sección 5), con test. Si la ficha se desarchiva dentro de los 7 días el link vuelve a servir |
| P3-10 | RPC varias | Validaciones de borde que terminan en error crudo de Postgres (casts del import, monto del ajuste, plan repetido). El usuario ve el mensaje genérico, no el crudo | `20261114000001_arreglos_auditoria.sql:475`; `20261111000011_rpc_cuotas.sql:16` | `private.fail('INVALID_INPUT')` y `private.try_uuid` | B | **Pendiente** |
| P3-11 | RPC `verify_member_phone_in_person` | El staff de cualquier gimnasio puede marcar como verificado el teléfono global de un usuario. **Probable**; diseño documentado | `20261111000006_rpc_perfil.sql:43-66` | **Recomendación**: anotar que no es prueba fuerte de titularidad | B | **Pendiente** |

#### Integridad, concurrencia y jobs

| Código | Módulo | Problema | Evidencia | Solución | Compl. | Estado |
|---|---|---|---|---|---|---|
| P3-12 (V) | Importación | El `importId` se genera en cada clic. El verificador lo bajó de P2: el asistente se desmonta ante una respuesta perdida y rehacer el flujo no duplica. **Probable** | `apps/app/src/app/(business)/panel/[slug]/socios/importar/import-wizard.tsx:262`, `:60-67` | `useState` para el id y `try/catch` en `run()` | B | **Pendiente** |
| P3-13 | RPC de cuotas y membresías | Orden de bloqueo inconsistente: deadlocks posibles entre ajuste y cobro, y entre emisión y pausa. Postgres aborta una; sin corrupción. **Probable** | Definiciones vivas de `add_invoice_adjustment`, `register_payment`, `emit_invoices_for_membership`, `pause_membership` | Bloquear siempre primero la ficha | B | **Pendiente** |
| P3-14 (V) | Kiosco | Consulta cada 2 s por Server Action, sin pausa con la pestaña oculta y sin Zod en `branchId`. Son 43.200 llamadas por día por tablet (cálculo, no medición). Los 2 s son decisión documentada | `kiosk.tsx:33-46`; `apps/app/src/server/actions/checkin.ts:69-74`; `04_PLAN_DE_TAREAS.md:229` | `if (document.hidden) return`, `try/catch` y `z.uuid()`. No subir el intervalo sin el dueño | B | **Corregido en parte**: solo el `try/catch` (vino con P2-23). Falta la pausa y el Zod |
| P3-15 | `job_due_reminders` | Elige cuotas por igualdad exacta de fecha: si el cron no corre un día, esos avisos no salen nunca | Definición viva del job | Usar rangos apoyándose en el dedupe existente | B | **Pendiente** |
| P3-16 | `tools/db/concurrencia.mjs` | Cubre solo dos carreras (4 aserciones) | `concurrencia.mjs:78-107`; `supabase/tests/02_pagos.test.sql:27-30` | Sumar: misma clave de pago en paralelo, dos emisiones, dos altas | B | **Corregido en parte** (segunda ronda): se sumó una tercera carrera, la de dos superadmins que se desactivan a la vez (P2-27); la corrida pasó de 4 a 6 OK. Las tres que pide esta fila siguen sin hacerse. El revisor anotó que cada corrida deja un usuario `conc-<id>@tap.test` en `auth.users` de la base local (los dos del escenario nuevo sí se borran). Antes: Pendiente |
| P3-17 | Varios | Menores: violación de unicidad cruda en `resolve_join_request`; `paidAt` sin validar (una fecha inválida da 500, una futura se registra como "ahora"); check-in manual sin ventana de 2 minutos; paginación inestable con nombres iguales; `job_cleanup` no depura fallidos ni auditoría | `apps/app/src/server/actions/payments.ts:24`, `:54`; definiciones vivas | Ver cada punto; la retención de `audit_logs` es decisión del dueño | B | **Pendiente** |

#### RPC y pantallas de la Admin

| Código | Módulo | Problema | Evidencia | Solución | Compl. | Estado |
|---|---|---|---|---|---|---|
| P3-18 | Acceso de emergencia | El alcance `gym_detail` no habilita nada pero avisa a los dueños; `contact` por gimnasio no cubre al staff | `20261111000022_rpc_acceso_emergencia.sql:81-91`; `emergencia/emergency-forms.tsx:32` | Sacar `gym_detail` del selector | B | **Pendiente** |
| P3-19 | Acceso de emergencia | Se reabre sin límite ni enfriamiento y solo lo cierra quien lo abrió. El tope de 60 minutos sí está bien puesto | `20261111000022_rpc_acceso_emergencia.sql:19`, `:25-28`, `:63-65` | **Recomendación**: que cualquier superadmin pueda cerrar | B | **Pendiente** |
| P3-20 | `audit_logs`, `saas_payments`, `gym_status_events` | UPDATE y DELETE bloqueados, TRUNCATE no (alcanzable solo con la secret key) | `pg_trigger` y privilegios de la base local | Trigger `before truncate` | B | **Corregido** en la migración `20261116000001` (sección 4), con test |
| P3-21 | `admin_search_user` | Las búsquedas sin resultado no quedan auditadas ni tienen tope | `20261111000020_rpc_admin_usuarios.sql:24`, `:46-47` | **Recomendación**: devolver `null` y auditar `found: false` | B | **Pendiente** |
| P3-22 | Landing | Se publica escribiendo directo en Storage; si la auditoría falla solo queda un `console.error` | `apps/admin/src/server/landing.ts:42-47`, `:57-58` | Auditar primero y abortar si falla | B | **Pendiente** |
| P3-23 | RPC admin varias | Validaciones menores faltantes (estado NULL, tope de monto, usuario inexistente, plan inactivo, comodines en el buscador). **Probable** | `20261111000018_rpc_admin_facturacion.sql:86-89`; `20261111000007_rpc_admin.sql:105-118`; `20261111000017_rpc_admin_gimnasios.sql:16`, `:50` | Una migración aditiva, junto con otro cambio | B | **Pendiente**. Segunda ronda: el revisor de tests confirmó leyendo la definición que `admin_set_platform_staff` con un usuario inexistente cae en el error crudo de la clave foránea; la migración `20261117000003` no lo cambió |
| P3-24 | Admin · planes | Guardar las funciones de un plan son 10 llamadas sueltas, no una transacción | `apps/admin/src/server/actions/plans.ts:82-90` | Llamar solo para lo que cambió | B | **Pendiente** |
| P3-25 | Admin · gimnasios | La lista mostraba el estado de suscripción vacío (`subscription_status` contra `saas_status`) | `apps/admin/src/app/(admin)/gimnasios/page.tsx:13`, `:71` | Leer `saas_status` | B | **Corregido** en `gimnasios/page.tsx` |
| P3-26 | Admin · proxy | No se compara el email de Cloudflare Access con el de la sesión de Supabase | `apps/admin/src/proxy.ts:27`, `:86-100` | Comparar y responder 404 si difieren; confirmar antes con el dueño que los emails coinciden | B | **Pendiente** |
| P3-27 (V) | Admin · proxy | `jwtVerify` sin algoritmo fijado; con `CF_ACCESS_AUD` ausente `jose` no validaba la audiencia (solo falla abierto si la variable falta del todo) | `apps/admin/src/proxy.ts:11-13`, `:27`; `jose` 6.2.15 `jwt_claims_set.js:66`, `:70` | `algorithms: ['RS256']` y cortar con 404 si falta alguna variable | B | **Corregido** en `apps/admin/src/proxy.ts`; el E2E de la Admin pasó después del cambio. En deploy: si falta alguna de las dos variables, toda la Admin responde 404 a propósito. El esquema Zod de entorno por app no se hizo (el verificador lo consideró más de lo necesario) |
| P3-28 | Admin · exportar | El Route Handler no valida con Zod y cualquier error responde 403; el tope de 10.000 filas no avisa | `apps/admin/src/app/(admin)/facturacion/exportar/route.ts:25`, `:29-30`, `:42` | Zod, 400 a entrada inválida, distinguir 403 de 500 | B | **Pendiente** |
| P3-29 | Admin · UX | `/operacion` y `/equipo` ignoran el error de la RPC; `/emergencia` ofrece cerrar accesos ajenos; "Anular" sin confirmación; "Cobrar" en facturas pagadas; sin `error.tsx` | `operacion/page.tsx:33-34`; `equipo/page.tsx:11-12`; `emergencia/emergency-forms.tsx:76`; `facturacion/billing-forms.tsx:60`, `:101-114` | Mostrar el error; confirmar antes de anular; ocultar "Cobrar" si está pagada | B | **Corregido en parte**: solo `apps/admin/src/app/error.tsx` (P2-19) y, en la segunda ronda, `apps/admin/src/app/global-error.tsx`. El resto sigue igual |
| P3-30 | Admin · configuración | `SUPABASE_SECRET_KEY` está definida en el entorno local de la Admin aunque el código no la usa | Nombres de variables de `apps/admin/.env.local` (no se leyeron valores) | No cargarla en el hosting de la Admin (tarea del dueño) | B | **Pendiente**. El `.env.example` nuevo de la Admin no la incluye |
| P3-31 (V) | Admin · sesión | Cookies de sesión sin HttpOnly aunque la Admin no tiene cliente de navegador. **Probable**; hace falta un XSS previo y la CSP es estricta | `apps/admin/src/lib/supabase/server.ts:14-16`; `apps/admin/src/proxy.ts:69` | `httpOnly: true` en los dos clientes de la Admin | B | **Pendiente** |

#### Autenticación y datos de la app

| Código | Módulo | Problema | Evidencia | Solución | Compl. | Estado |
|---|---|---|---|---|---|---|
| P3-32 | `changePhoneAction` | Reautentica con `signInWithPassword`: reemplaza la sesión por una aal1 y deja afuera a las cuentas de Google. **Probable** | `apps/app/src/server/actions/profile.ts:102-118` | Verificar con un cliente sin cookies o pedir TOTP | M | **Pendiente** |
| P3-33 (V) | Server Actions y Route Handlers | Varias no validan con Zod (AGENTS §2.10); `commitImportAction` hace `JSON.parse` sin proteger y lanza. Las RPC vuelven a validar: no es explotable. El doc de seguridad afirma de más | `apps/app/src/server/actions/imports.ts:95`, `:156`, `:159`, `:162`; `plans.ts:67-97`; `profile.ts:75`, `:102`; `invites.ts:48`, `:62`; `checkin.ts:69`; `docs/seguridad/revision-pre-piloto.md:28` | Zod con `try/catch` en `commitImportAction`; esquemas chicos en el resto; corregir el doc | B | **Pendiente** |
| P3-34 | `resetPassword` | Cambio de contraseña sin reautenticar; `/auth/reset` sirve para cualquier sesión abierta. **Potencial** | `auth.ts:90-99`; `supabase/config.toml:231` | Activar `secure_password_change` y el aviso por email | B | **Pendiente** |
| P3-35 | Google OAuth | El botón está en la pantalla pero el proveedor no está configurado en local ni cubierto por tests | `auth.ts:64-75`; `(public)/login/login-form.tsx:35-39` | Mostrar el botón solo si el proveedor está habilitado (decisión de producto) | B | **Pendiente** (H-05) |
| P3-36 | `/auth/confirm` | Los links de un solo uso se consumen con un GET: un escáner de correo puede gastarlos. **Potencial** | `apps/app/src/app/auth/confirm/route.ts:8-22` | Si aparece en el piloto: confirmar con un POST | B | **Pendiente** |
| P3-37 | Buscador de socios | El texto buscado (nombre o teléfono) va en la URL (`?q=`). Choca con AGENTS §2.6 | `socios/member-search.tsx:7`, `:25`; `socios/page.tsx:32-37` | Pasar la búsqueda a una Server Action, como en la Admin | M | **Pendiente** |
| P3-38 | Push | No hay forma de dar de baja una suscripción; siguen llegando avisos genéricos tras cerrar sesión en un dispositivo compartido | `auth.ts:108-112`; `route.ts:125-131` | RPC de baja + botón + llamada antes de cerrar sesión | M | **Pendiente** |
| P3-39 | Worker | `EMAIL_FROM` y `VAPID_SUBJECT` sin validar; avisos fallidos sin purga; posible límite de Resend (no verificado). **Probable** | `route.ts:76`, `:84`, `:118` | Marcar `skipped` si faltan; sumar `failed` a la limpieza | B | **Pendiente** |
| P3-40 | CSV exportado | Teléfonos con apóstrofo adelante (defensa contra fórmulas) y descifrados fallidos en blanco sin aviso | `apps/app/src/lib/csv.ts:8`; `reportes/exportar/route.ts:52-59`, `:91` | Escribir el teléfono sin el `+` solo en esa columna; contar fallidos | B | **Pendiente** |
| P3-41 | Observabilidad | No hay monitoreo de errores ni alertas de la cola de avisos. Documentado como pendiente (H-13; `docs/seguridad/revision-pre-piloto.md:36` lo cita como H-10) | `apps/app/package.json`; `docs/seguridad/revision-pre-piloto.md:36` | Ver §5.3 (integraciones faltantes) | M | **Pendiente** |
| P3-63 | `toUserError` (`apps/app/src/lib/errors.ts`) | **Hallazgo nuevo de la segunda ronda**, encontrado por el test nuevo. La traducción de errores buscaba el código con `code in ERROR_MESSAGES`: un error `P0001` cuyo mensaje fuera "toString" o "constructor" (propiedades heredadas de todo objeto) devolvía una función como mensaje para el usuario. **Confirmado** por el test. Impacto bajo: los informes no muestran ninguna RPC que emita esos textos como código | `apps/app/src/lib/errors.ts` (línea del `in`, antes del arreglo); el caso "toString" de `errors.test.ts` fallaba antes | `Object.hasOwn(ERROR_MESSAGES, code)` | B | **Corregido** en `apps/app/src/lib/errors.ts`, con `apps/app/src/lib/errors.test.ts` (8 casos); con `in` en vez de `Object.hasOwn` falla 1 test (mutación del revisor). No se revisó si la Admin tiene un traductor propio con el mismo patrón |

#### UX y accesibilidad

| Código | Módulo | Problema | Evidencia | Solución | Compl. | Estado |
|---|---|---|---|---|---|---|
| P3-42 | Cobro | El resultado no se anuncia (`role="status"`), "Registrar otro" lleva a una pantalla vacía y el campo de fecha dispara zoom en iPhone | `cobros/registrar/payment-form.tsx:40`, `:48`, `:102` | `role="status"`, apuntar al buscador, `text-base` | B | **Pendiente** |
| P3-43 | Campanita del socio | Mide unos 30 px y flota fija sobre el contenido (tapa el carnet al desplazar). **Probable**: calculado desde clases, no medido | `apps/app/src/components/notification-bell.tsx:17`; `(athlete)/layout.tsx:12` | `absolute` en vez de `fixed`; `min-h-11 min-w-11` | B | **Pendiente** |
| P3-44 | Buscador de socios | Pierde los filtros al escribir; con error muestra además "Todavía no cargaste socios."; links de filtro sin `aria-current` | `socios/member-search.tsx:25-26`; `socios/page.tsx:147-151` (comprobado que sigue igual) | Conservar los parámetros; mostrar el vacío solo si no hay error | B | **Pendiente** |
| P3-45 | Ficha del socio | Formularios dentro de celdas `nowrap` (tabla muy ancha en tablet); botón "Check-in manual" duplicado; errores sin `role="alert"`. **Probable** | `packages/ui/src/components/table.tsx:41`; `socios/[id]/page.tsx` (dos `<ManualCheckin>`, comprobado que siguen) | Plegar las acciones en `<details>`; quitar el duplicado | B | **Pendiente** |
| P3-46 | Panel / `packages/ui` | Controles nativos con clases repetidas a mano; colores fijos; borde de inputs 1,33:1 sobre el fondo | `packages/ui/src/styles.css:53`; conteo por grep | Reemplazar al tocar cada formulario; oscurecer `--input` | M | **Pendiente** |
| P3-47 | Menú del panel | Mostraba "Check-in" al entrenador, que no puede usarlo | `(business)/panel/[slug]/layout.tsx:21`; `checkin/page.tsx:21` | Quitar el rol del menú y `notFound` por rol en la página | B | **Corregido en parte** en `panel/[slug]/layout.tsx`. La URL directa sigue mostrando el error de permiso |

#### Arquitectura y calidad de código

| Código | Módulo | Problema | Evidencia | Solución | Compl. | Estado |
|---|---|---|---|---|---|---|
| P3-48 (V) | `packages/db` | 76 de 100 RPC tipadas como `Json`; 75 casts `as unknown as` (41 en la app, 34 en la Admin). Deuda de mantenibilidad sin defecto actual | `packages/db/src/database.types.ts`; `packages/db/src/index.ts:8-9` | Borrar `Tables` y `Functions` sin uso; dejar escrita la decisión. No centralizar tipos ahora | B | **Pendiente** |
| P3-49 | Convención de formularios | React Hook Form no está instalado ni se usa; el código usa `useActionState` + Zod en la acción. La regla escrita y el código no coinciden | `02_ARQUITECTURA_Y_STACK.md:25`; AGENTS §3 | **Decisión del dueño**: actualizar la regla; no instalar la librería | B | **Pendiente** |
| P3-50 | `packages/core` | El barrel mete zod en el bundle del navegador de 3 rutas de la app y 1 de la Admin: chunk de 110.489 bytes (31.609 gzip), medido en el build existente | `packages/core/src/index.ts:1-8`; `package.json` sin `sideEffects` | `"sideEffects": false` o un export `./format` | B | **Pendiente** |
| P3-51 | Fuentes | Cuatro pesos precargados en todas las páginas (282.456 bytes); no existe el peso 600, el más usado | `apps/app/src/app/layout.tsx:7-16` | Peso 900 sin precarga; decidir semibold | B | **Pendiente** |
| P3-52 | Landing | Las fotos subidas desde la Admin se sirven sin optimizar (hasta 2400 px, JPEG 0,85). **Probable**: no se pesó una foto real | `apps/app/src/app/(public)/page.tsx:63-67`; `apps/admin/src/app/(admin)/landing/landing-editor.tsx:12`, `:21` | `remotePatterns` y quitar `unoptimized`; probar con Storage real | B | **Pendiente** |
| P3-53 | Dinero | El signo del descuento se aplica multiplicando un `Number` por -1 (AGENTS §3) | `apps/app/src/server/actions/memberships.ts:150` | Anteponer el signo al string | B | **Pendiente** |
| P3-54 | Monorepo | Duplicación y restos: helper `field` copiado en 13 archivos, mapa `HUMAN` repetido en la Admin, tres detectores de tipo por bytes, `server-only` sin declarar en las apps, exports sin uso, 12 de 13 archivos de `codigo-referencia` distintos del código vivo | `apps/admin/src/server/actions/{billing,gyms,plans}.ts`; `apps/admin/next.config.ts` | Por orden de valor, al tocar cada archivo | B | **Pendiente** |

#### Infraestructura, CI y documentación

| Código | Módulo | Problema | Evidencia | Solución | Compl. | Estado |
|---|---|---|---|---|---|---|
| P3-55 (V) | `tools/db/check.mjs` | Test en falso: la guardia JS de "ninguna `admin_*` lee el dinero de los socios" usaba `\m` y `\M` de Postgres en una regex de JavaScript y nunca podía fallar. La regla §2.7 seguía cubierta por dos guardias SQL que sí funcionan | `tools/db/check.mjs:1326-1327` (antes); `:770-779`; `supabase/tests/00_guardias.test.sql:36-42` | Regex calificada `public\.(…)\b` (no `\b(…)\b` a secas: matchea una clave JSON legítima) | B | **Corregido** en `tools/db/check.mjs`. No se inyectó una `admin_*` mala para verla fallar de punta a punta |
| P3-56 (V) | Git local | `core.hooksPath` vacío y gitleaks sin instalar: el único control de secretos corre en el CI, después del push | `git config --get core.hooksPath`; `.githooks/pre-commit:4-8`; `README.md:118` | Lo hace el dueño: instalar gitleaks, configurar el hook y, opcional, activar push protection en GitHub | B | **Pendiente** |
| P3-57 (V) | `.github/workflows/ci.yml` | Acciones por tag mutable, sin `permissions` a nivel workflow ni `timeout-minutes`. La parte "Supabase CLI en `latest`" fue refutada: ya estaba en 3.0.0 | `ci.yml` (líneas `:17` a `:129` según el verificador) | `permissions: contents: read`, timeouts, SHA para las tres acciones de terceros | B | **Corregido** en `ci.yml`. **Solo se valida corriendo el CI, que no se corrió.** Las acciones de GitHub siguen por tag mayor |
| P3-58 | `turbo.json` | No declara variables de entorno: en modo estricto las de servidor no entran al hash de caché. **Potencial**: no se probó contra un deploy | `turbo.json:1-22` | Declarar `env` en la tarea de build | B | **Pendiente** |
| P3-59 | Dependencias | Varias dependencias de runtime con rango `^`. El lockfile se respeta en CI | `apps/app/package.json`; `package.json:4-7` | Opcional: fijar versiones exactas de las de seguridad | B | **Pendiente** |
| P3-60 | Documentación operativa | Conteos de escenarios inconsistentes (58, 278, 368), ruta vieja, rotación solo de claves de cifrado (falta secret key, `CRON_SECRET`, Resend, VAPID), `db:types` contra `db:types:local` | `docs/operacion/rotacion-claves.md`; `ci.yml:98-101`; `tools/db/check.mjs:24-35` | Unificar conteos, corregir ruta, sumar la rotación de las otras claves | B | **Corregido en parte**: conteos y ruta en `ci.yml`, `check.mjs`, `README.md` y `docs/planes/estado.md`. Quedan el 58 de `supabase/tests/00_guardias.test.sql:2`, el 278 de `docs/operacion/00_LEEME.md:23` y de `docs/seguridad/revision-pre-piloto.md:12` y `:20`, y la rotación de las otras claves. Ojo: el revisor dejó 383 en README y estado.md, y la corrida final dio 384. Segunda ronda: los números volvieron a moverse (462 escenarios, 87 tests pgTAP, 6 de concurrencia, 13 E2E, 131 unitarios). Al cierre de esta actualización, `README.md:144` y `docs/planes/estado.md` ya figuran con 462, 87, 13 y 131 en el árbol de trabajo (cambio de otro paso de la misma ronda, no revisado acá línea por línea). Los otros restos de esta fila (el 58 de `00_guardias.test.sql:2`, el 278, la rotación de las otras claves) no se revisaron de nuevo |
| P3-61 | `.gitleaks.toml` | Toda la carpeta `docs/implementacion-v1/` excluida; sin reglas propias para `CRON_SECRET` ni Resend. La carpeta está limpia hoy | `.gitleaks.toml:33-39` | Excluir archivos puntuales; sumar las dos reglas | B | **Pendiente** |
| P3-62 | `supabase/config.toml` | Solo describe el entorno local; la configuración de Auth de producción no está versionada (sin captcha, `secure_password_change = false`, sin límites de sesión) | `supabase/config.toml:160-231`, `:311-318`; `07_TAREAS_HUMANAS.md` H-04 | Checklist de Auth de producción verificado contra el dashboard | B | **Pendiente** |

---

## 5. Evaluación por área

Las listas "Verificado OK" de esta sección son lo que cada auditor de área informó como comprobado contra la base local y el código. El verificador adversarial solo revisó los hallazgos P1 y P2, no estas listas: tomarlas como reporte de un auditor, no como una segunda verificación.

### 5.1 Seguridad y multi-tenant

**Veredicto:** el aislamiento entre gimnasios y entre socios está bien. No se encontró ninguna fuga explotable. Los hallazgos de esta área son de defensa en profundidad (P2-01, corregido), de tests que faltaban (P2-02, corregido en la segunda ronda) y de trazabilidad (P2-07, corregido en la segunda ronda; P3-03 y P3-08, pendientes). La segunda ronda encontró y corrigió además P2-27 (último superadmin bajo concurrencia) y cerró en la base el SSRF ciego de push (P2-13).

**Verificado OK** (contra la base local y el código; no contra staging ni producción):

- RLS activa en las 42 tablas de `public`; las 3 vistas (`invoice_balances`, `member_credits`, `saas_invoice_balances`) son `security_invoker`.
- `authenticated` tiene solo SELECT en las 45 relaciones; `anon` no tiene ningún privilegio de tabla; todas las políticas de `public` son de SELECT para `authenticated`.
- Tablas sin política (solo RPC o servicio): `admin_access_grants`, `audit_logs`, `checkin_tokens`, `gym_slug_aliases`, `gym_status_events`, `job_runs`, `notification_deliveries`, `platform_staff`, `rate_limits`, `support_notes`.
- Todas las funciones de `public` son `security definer` con `search_path` vacío y nombres calificados; ninguna es ejecutable por `anon`; `svc_*` solo por `service_role`; `private.job_*` por nadie.
- MFA (aal2) exigido en la base para staff y plataforma: `private.has_gym_role`, `assert_gym_role` y `assert_platform_role` lo comprueban. La autorización va primero en cada RPC.
- Sin IDOR: cada id recibido se filtra por gimnasio antes de leer o escribir; además hay claves foráneas compuestas `(gym_id, id)`. Las páginas resuelven el gimnasio desde la lista del propio usuario, nunca desde el slug de la URL.
- Un socio no ve a otro socio; el dinero del socio solo lo leen dueño y recepción (no el entrenador) o el propio socio; el apto solo el dueño o el propio socio.
- Sin escalamiento de privilegios: solo el dueño gestiona el equipo; la invitación de staff exige email confirmado coincidente y token vigente.
- Tokens de unos 244 bits, guardados como SHA-256, con vencimiento; los de invitación son de un solo uso; el de check-in vence a los 45 s.
- El vínculo usuario–ficha solo se crea por invitación o por decisión del staff, nunca por coincidencia de teléfono.
- Storage: `medical` y `avatars` privados, con políticas atadas a la carpeta; ningún bucket tiene política para `anon`.
- Realtime no publica ninguna tabla. PostgREST local expone solo `public` y `graphql_public`.
- La Admin no lee el dinero de los socios: ninguna `admin_*` nombra tablas de pagos ni de cuotas de socios, ni directa ni indirectamente; hay test. La Admin no usa la secret key.
- El cliente con la secret key vive en `apps/app/src/server/privileged/supabase-secret.ts` y solo lo importa `apps/app/src/app/api/internal/deliveries/route.ts` (las dos ubicaciones que permite AGENTS §2.3); una regla de ESLint lo impone. Segunda ronda: se sumó `apps/app/src/server/privileged/medical-storage.ts` (borra el apto huérfano, P2-14), que importa `apps/app/src/server/actions/medical.ts`; para eso `apps/app/eslint.config.mjs` apaga esa regla en ese único archivo. La secret key sigue viviendo solo en `privileged`. Ningún secreto en los bundles del navegador ni en el historial de git.
- Permisos decididos con `getClaims()`; el parámetro `next` solo acepta rutas internas; ninguna escritura directa a tablas desde la app (salvo el borrado de una suscripción de push vencida, con la secret key y en la carpeta permitida).
- Cabeceras: HSTS, `nosniff`, `X-Frame-Options DENY`, CSP con nonce y `strict-dynamic`. Sin `dangerouslySetInnerHTML`. Sin enumeración de usuarios en login, alta ni recuperación.
- Cifrado por campo: AES-256-GCM con nonce aleatorio, datos asociados por propósito, id de clave en el formato e índice ciego con clave separada. Archivos del apto cifrados antes de subir; fotos sin EXIF.
- Sin datos personales en logs; el push siempre dice "Tenés un aviso nuevo"; los errores crudos de Postgres no llegan al usuario.
- Acceso de emergencia: tope real de 60 minutos (parámetro y restricción de tabla), motivo obligatorio, auditado y con aviso a los dueños.

**Lo que no se declara seguro** (no verificado): esquemas expuestos por la API en staging y producción; pruebas suplantando roles contra staging (en local, desde la segunda ronda, pgTAP suplanta dueño, recepción, entrenador, socio y `anon` para las tablas, las RPC por sucursal y los buckets `medical` y `avatars`); las políticas de Storage contra el servicio real (API HTTP y URLs firmadas) y las de `gym-logos` y `landing`; la configuración real de Cloudflare Access y la protección de la URL directa del hosting; el rechazo de un código TOTP ya usado; cabeceras y CSP reales en un deploy.

### 5.2 Integridad de operaciones

**Veredicto:** el núcleo de dinero está bien construido. Los defectos estaban en la capa de la app (P1-03, P1-04, P1-07) y en un borde del modelo de períodos (P2-04).

**Verificado OK:**

- **Pagos:** índice único `(gym_id, idempotency_key)` y bloqueo de la ficha antes de buscar la clave: doble clic, reintento o dos recepcionistas con la misma clave devuelven el mismo pago. Montos validados (mayor que cero, tope, 2 decimales).
- **Imputación:** FIFO por fecha de pago y de vencimiento, siempre con la ficha bloqueada; saldo a favor.
- **Anulaciones:** un pago no se anula dos veces; una cuota con pagos vigentes no se anula.
- **Inmutabilidad:** triggers en pagos, anulaciones, imputaciones, ajustes, check-ins y auditoría; desde esta auditoría también contra TRUNCATE en tres tablas (P3-20).
- **Emisión de cuotas:** idempotente (bloqueo de la membresía, contador, restricción única y `on conflict do nothing`); recargo por mora idempotente. Verificado por lectura, no ejecutando dos jobs en paralelo.
- **Fechas:** todo se calcula con la fecha del gimnasio; los períodos son ancla + n × período, sin corrimiento a fin de mes; día fijo limitado a 1–28.
- **Número de socio y límite del plan:** serializados con bloqueo de la fila del gimnasio; el límite del plan está probado con dos conexiones reales.
- **Check-in por QR:** se guarda solo el hash del token, vence a los 45 s, hay rate limit por sucursal y por usuario, y el doble escaneo devuelve `repeated`.
- **Dinero en `numeric(12,2)`** en todas las columnas de monto.
- **Cola de avisos:** reclamo con `for update skip locked`.

**Segunda ronda:** la deuda de la pantalla de cobro la suma Postgres (P1-03); un período SaaS anulado se puede volver a emitir (P2-08 parte 1); los avisos zombis pasan a `failed` (P2-12); el cambio de equipo de plataforma quedó serializado (P2-27).

**Pendiente o a decidir:** qué se cobra al reanudar una pausa o mover una baja (P2-04); anulación de facturas SaaS con pagos (P2-08 parte 2, DEC-06); dos emisiones simultáneas del mismo período SaaS devuelven el error crudo de índice único (anotado en P2-08); deadlocks posibles por orden de bloqueo (P3-13, sin corrupción); cobertura de concurrencia limitada a tres carreras (P3-16); la carrera de último dueño quedó corregida pero sin test (P3-05).

**No verificado:** salvo la de los dos superadmins (P2-27), ninguna carrera nueva se ejecutó con dos conexiones; el tiempo de `import_members_commit` con 2000 filas; qué pasa al borrar una cuenta que registró pagos; si emitir de golpe el atraso de un gimnasio suspendido y reactivado es el comportamiento buscado.

### 5.3 Integraciones

Una fila por integración, con los nueve puntos resumidos. "n/v" = no verificado.

**Cambios de la segunda ronda que afectan esta tabla** (las celdas de abajo describen el estado tras la primera ronda):

- **Supabase Auth:** la recuperación de contraseña con MFA quedó probada de punta a punta contra GoTrue local (P1-02).
- **Postgres + PostgREST:** la vista previa de importación ya no se acerca al timeout de 8 s en local (P2-05) y tiene tope de 20 por día y auditoría (P2-07).
- **Storage:** el apto huérfano se borra cuando la RPC falla con respuesta de la base (P2-14 parte 1); `medical` y `avatars` tienen test de acceso cruzado (P2-02).
- **pg_cron + worker:** el endpoint responde 401 sin cabecera, probado por HTTP (P1-01); los avisos `sending` agotados pasan a `failed` y el worker mira el error al cerrar cada aviso (P2-12).
- **web-push:** la lista de hosts permitidos ahora está también en la RPC, y la migración borra las suscripciones fuera de lista (P2-13).
- **Dominio:** el dueño eligió `gymbros.ar` (en proceso de compra); el contacto por defecto pasó a `info@gymbros.ar` (ver §5.7).
- Siguen sin verificar los envíos reales por Resend y push, Cloudflare Access real, Vercel y Google OAuth.

| Integración | Configuración y autenticación | Credenciales | Datos que viajan | Errores y timeouts | Reintentos e idempotencia | Límites | Versión | Monitoreo | Dependencia externa |
|---|---|---|---|---|---|---|---|---|---|
| Supabase Auth | Email + contraseña, confirmación de email, TOTP, PKCE; redirects acotados a `/auth/callback**` y `/auth/confirm**`. Configuración de producción no versionada (P3-62) | Publishable key en el navegador; sin secretos propios | Email, contraseña, código TOTP | Mensajes genéricos sin enumeración; la recuperación con MFA fallaba con un mensaje falso (P1-02) | Links de un solo uso consumidos por GET (P3-36) | 30 cada 5 min por IP, que es la del servidor; 2 emails por hora globales con el SMTP por defecto; sin captcha (P2-11) | GoTrue local v2.197.0; `@supabase/ssr` 0.12.7; `supabase-js` 2.119.0 | Ninguno | Total: sin Auth nadie entra |
| Postgres + PostgREST | Expone `public` y `graphql_public`; RLS; toda escritura por RPC | Publishable key + JWT del usuario; secret key solo en el worker | Todos los datos de negocio; los sensibles van cifrados por campo | Códigos de `private.fail` traducidos por `toUserError`; `statement_timeout` de 8 s | Pagos idempotentes por clave; la app no reintenta sola | `private.rate_limit` por usuario (cuenta solo éxitos, P3-06); timeout de 8 s (P2-05) | PostgreSQL 17.11 local; CLI 3.0.0 (hay 3.1.0) | `audit_logs` y `job_runs` visibles en la Admin; sin alertas | Total |
| Storage | 4 buckets con políticas por carpeta; `medical` 6 MB, `avatars` 300 KB, `landing` 5 MB | Sesión del usuario; URLs firmadas de 600 s para fotos | Aptos cifrados, fotos sin EXIF, logos, contenido de la landing | Archivo huérfano si la RPC falla tras subir (P2-14); la landing tiene timeout de 3 s y contenido de respaldo | Cada apto sube a una ruta nueva (sin `upsert`) | Tamaño por bucket; sin tope de cantidad (P3-04) | Stack local | Descarga del apto auditada; sin alertas | Alta para aptos y fotos; baja para la landing |
| pg_cron + pg_net + Vault | 8 jobs; `app_url` y `cron_secret` en Vault (vacío en local) | `CRON_SECRET` comparado en tiempo constante; su rotación no está documentada (P3-60) | La llamada HTTP no lleva datos personales | `net.http_post` con timeout de 25 s; el worker era inalcanzable (P1-01) | Dispara cada minuto mientras haya avisos pendientes; los recordatorios se eligen por fecha exacta (P3-15) | Lote de 50 por minuto (unos 3.000 por hora, calculado) | Administrado por Supabase | `job_runs` en `/operacion` de la Admin; sin alertas | Alta: emisión de cuotas y avisos |
| Google OAuth | **No configurado.** Existe el botón y el callback PKCE (P3-35) | Pendiente (H-05) | n/v | n/v: en local el botón termina en la página de error de GoTrue | n/v | n/v | n/v | Ninguno | Hoy ninguna: no funciona |
| Cloudflare Access | JWT verificado con `jose` contra el JWKS remoto, con emisor, audiencia y, desde esta auditoría, RS256 fijo y corte si falta una variable (P3-27) | `CF_ACCESS_TEAM_DOMAIN` y `CF_ACCESS_AUD`; el salto de desarrollo exige tres condiciones a la vez | Email del operador en el JWT (no se compara con el de Supabase, P3-26) | 404 sin token o con token inválido | JWKS cacheado en el módulo | No aplica | `jose` 6.2.15 | Ninguno en el repo | Si falla o falta configuración, la Admin responde 404. Configuración real n/v |
| Resend | Clave de API solo en el servidor; remitente en `EMAIL_FROM` | `RESEND_API_KEY`; sin ella los avisos quedan `skipped` (decisión documentada); rotación sin documentar | Email del socio (descifrado en el servidor), nombre del socio y del gimnasio; asunto sin montos ni datos de salud | Corte de 10 s desde esta auditoría (P2-12); el error se guarda sin datos personales | Clave de idempotencia `delivery-<id>`; backoff de intentos² minutos; máximo 5 | Límites de la cuenta n/v (P3-39) | `resend` 6.37.0 (hay 6.38.0) | Contador de fallidos en la Admin; sin alertas (P3-41) | Solo emails; los avisos dentro de la app siguen. Envío real n/v |
| web-push (VAPID) | Claves VAPID; la suscripción se guarda por RPC | Clave privada solo en el servidor | Texto fijo "Tenés un aviso nuevo"; endpoint del navegador | Timeout de 10 s desde esta auditoría; 404 y 410 borran la suscripción | Misma cola (máximo 5 intentos); un error en un dispositivo corta los demás en esa pasada (P3-38) | Lista de hosts permitidos solo en Zod, no en la RPC (P2-13) | `web-push` 4.0.0 | Ninguno | Servicios de push de cada navegador. Envío real n/v |
| PWA (manifest + service worker) | `start_url` `/inicio`, `display: standalone`; el service worker se registra recién al activar avisos | No usa | No cachea páginas ni respuestas | Sin modo offline (decisión documentada) | No aplica | No aplica | Next.js 16.4.5 | Ninguno | Instalación y push en dispositivos reales n/v |
| GitHub Actions + Dependabot + gitleaks | 6 jobs; lockfile congelado; `pnpm audit` corta en high; gitleaks con historial completo | Solo `GITHUB_TOKEN`; las claves del E2E se generan en el job | Ninguno personal | Timeouts por job desde esta auditoría (P3-57) | No aplica | 15 y 30 minutos por job (no medidos contra una corrida real) | Acciones de terceros por SHA; las de GitHub por tag mayor | Resultado del CI; protección de ramas n/v | Media: sin CI no hay red antes del merge |
| Vercel (previsto) | Sin `vercel.json` ni workflow de deploy (T55) | n/v | n/v | `maxDuration = 60` en el worker | n/v | n/v | n/v | n/v | n/v: no existe un deploy |

**Integraciones faltantes, con su justificación.** Los precios citados los dieron los auditores de memoria y **hay que confirmarlos con cada proveedor**; no son datos verificados.

| Qué falta | Por qué | Costo | Impacto en privacidad | Estado |
|---|---|---|---|---|
| Alerta de cola de avisos (por pg_cron o desde la Admin) | P1-01 fue una falla silenciosa que una alerta habría mostrado. `admin_delivery_stats` ya existe | Cero; sin dependencia nueva | Ninguno: no lleva datos personales | **Recomendación** (P3-41, opción a) |
| Monitoreo de errores (Sentry, ya listado en el documento de stack) | Errores de producción en el worker, el descifrado o Storage pasan inadvertidos | Plan gratuito para un desarrollador, o pago del orden de decenas de USD por mes (a confirmar) | Hay que configurarlo sin datos personales: sin PII por defecto, filtro que quite cookies, formularios, query strings y consola, sin grabación de sesión; sumar el host a la CSP o usar el túnel `/monitoring` | **Pendiente**: necesita cuenta y DSN (H-13) |
| SMTP propio para Supabase Auth | Con el SMTP por defecto el tope es de 2 emails por hora para todos (P2-11) | Resend: plan gratuito con tope diario bajo, del orden de 100 emails por día; plan pago de unos USD 20 por mes (ambos a confirmar) | Los emails de los socios pasan por un tercero fuera del país: tiene que figurar en la política de privacidad | **Pendiente** (decisión del dueño) |
| Límite propio de login o captcha | El cupo de login es compartido y agotable por cualquiera (P2-11) | Límite propio: cero (usa `private.rate_limit`). Captcha: costo no relevado en la auditoría | Límite propio: usar el HMAC del email, nunca el email en claro. Captcha: agrega un dominio de terceros a la CSP y fricción en el login | **Pendiente** (decisión del dueño) |
| Secret scanning y push protection de GitHub | Cierra la ventana entre el push y el CI sin depender de cada clon (P3-56) | Gratis según el verificador (no comprobado contra el plan del repo) | Ninguno | **Recomendación** |

No se recomienda sumar Mercado Pago, WhatsApp ni SMS: están fuera de la v1 por regla del proyecto.

### 5.4 Base de datos y rendimiento

Solo se citan mediciones reales. Todo lo demás de rendimiento quedó sin medir.

**Mediciones reales:**

| Qué | Resultado | Fuente |
|---|---|---|
| `import_members_preview`, 2000 filas con número + teléfono + email | 10.583 ms (supera el timeout de 8 s) | Verificador, función real como `authenticated`, PostgreSQL 17.11 local |
| Ídem, 1000 filas | 1.897 ms | Verificador |
| Ídem, 2000 filas solo con teléfono | 1.904 ms | Verificador |
| Chequeo de contactos reescrito en una pasada, 2000 filas | 15,7 ms | Verificador |
| Concatenación jsonb 2000 veces | 904 ms | Verificador |
| (Segunda ronda) `import_members_preview`, 2000 filas, versión anterior | 2962,6 / 2977,8 / 3199,7 ms (implementador); 4839,9 ms (revisor) | Base local, `clock_timestamp`. No coincide con los 10.583 ms de arriba; los informes no explican la diferencia |
| (Segunda ronda) Ídem, versión de la migración `20261117000002` | 84,2 / 79,5 / 71,2 ms (implementador); 84,0 ms (revisor) | Base local. Salida idéntica por md5 y en 300 lotes aleatorios |
| JS estático del build | App 2,0 MB; Admin 872 KB; chunk mayor de la app 261 KB sin comprimir | `pnpm build` de línea de base, sin warnings |
| Chunk con zod por el barrel de `@gymbros/core` | 110.489 bytes (31.609 gzip) en 3 rutas de la app | Build existente (P3-50) |
| Fuentes precargadas | 282.456 bytes en 4 archivos | Tamaños de archivo (P3-51) |
| Imágenes de fábrica de la landing | 4 JPG de 24 a 138 KB, 368 KB en total | Tamaños de archivo |

**Verificado OK (estructura):** índices para las consultas reales en cuotas, pagos, imputaciones, check-ins, membresías y socios; el chunk de `supabase-js` del navegador solo se carga en `/perfil` y `/seguridad/mfa`; `papaparse`, `qrcode` y `libphonenumber` no llegan al navegador; la landing se cachea 60 s.

**Sin medir (no usar como dato):** tiempos de respuesta y Core Web Vitals; la cantidad de idas a Supabase por pantalla (10 y 13 son conteos por lectura de código, P2-26; tampoco se midió después de los `cache()` de las dos rondas); el commit de importación con 2000 filas; `list_debtors`, `report_summary` y `search_gym_members` con volumen (lo que hay está en `docs/rendimiento/seed-carga.md`, que el propio documento dice que falta validar en staging); los `EXPLAIN` locales no son representativos (14 socios); las 43.200 llamadas por día del kiosco son un cálculo, no una medición.

### 5.5 UX/UI y accesibilidad, con foco en el socio en el celular

**Carnet.** Verificado por lectura: el semáforo va siempre con ícono + texto ("Al día", "Vence pronto", "Vencida / sin plan") y sobre una píldora de fondo claro para conservar el contraste; los nombres largos se cortan. Pendiente: la campanita flota fija y puede tapar la píldora "Socio N°" al desplazar (P3-43, calculado desde las clases, no medido).

**Cuota.** El riesgo principal era leer "Sin cuotas pendientes" en verde cuando en realidad había fallado la consulta (P2-20): quedó **Corregido** en la segunda ronda; `getMyGyms` ahora lanza y el socio ve la pantalla de error. Los estados vacíos de `/cuotas` e `/inicio` existen. El socio archivado sigue viendo su historial (P3-01, a decidir).

**Ingreso.** El check-in por QR es idempotente y lo aclara ("Ya habías registrado tu ingreso hace un rato"). El mensaje de error ahora distingue "no sos socio" de "código vencido" y hay link de vuelta (P2-21, P2-24, **Corregido**). El kiosco ahora avisa si se queda sin conexión en vez de mostrar un QR muerto (P2-23, **Corregido**).

**General, verificado OK:** `lang="es-AR"`, zoom permitido, títulos por página, contraste de texto AA en todos los tokens claros (por cálculo), formularios con etiquetas y `inputMode` correctos, inputs de 16 px en móvil (sin zoom de iOS), `prefers-reduced-motion` respetado, link "Saltar al contenido" en el panel, 33 mensajes con `role="alert"`, errores en voseo. axe corre en los E2E sobre 15 pantallas, incluidas cuotas, inicio y check-in del socio a 375 × 812.

**Corregido en esta auditoría:** estados de carga, de error y 404 en español (P2-19; la segunda ronda sumó `global-error.tsx` en las dos apps), contraste del foco en botones e inputs y en "Primeros pasos" (P2-22, completado en la segunda ronda).

**Pendiente:** tres anillos de foco `ring-brand` sin medir (encabezado y menú del panel, botón del kiosco); objetivos táctiles chicos del socio; resultado del cobro sin anunciar; buscador que pierde filtros; tabla de cuotas muy ancha en tablet; borde de inputs de 1,33:1.

**No verificado (importante):** casi nada se probó a mano en un navegador real, y nada en un dispositivo. Según el resumen de la segunda ronda, a mano se miraron solo la ficha del socio (anular y pausar), registrar cobro, la vista a 375 px y las páginas legales (375 px, sin errores de consola); no hay un informe detallado de esa revisión. No se probó con lector de pantalla, ni zoom al 200 %, ni la PWA instalada en iOS o Android, ni las pantallas nuevas de la Admin. Riesgo conocido sin probar: en iOS, al escanear el QR con la cámara se abre Safari, que no comparte sesión con la PWA instalada; el socio tendría que iniciar sesión y el token de 45 s vencería.

### 5.6 Arquitectura y calidad de código

**Verificado OK:** límites cliente/servidor bien resueltos (`@gymbros/crypto` es `server-only` y ningún componente de cliente lo importa); TypeScript estricto y fijado en 5.9.3; sin `any`, `@ts-ignore` ni `@ts-expect-error`; cada dependencia declarada tiene al menos un import; sin dependencias circulares; sin `middleware.ts`, Drizzle, Prisma, Chart.js, Stripe ni Mercado Pago; montos como string con formato `es-AR`.

**Lo que no coincide con las reglas escritas:**

- AGENTS §3 pide React Hook Form; el código usa `useActionState` + Zod en la acción (P3-49). Funciona; hay que actualizar la regla o el código.
- AGENTS §2.10 pide Zod en cada Server Action y Route Handler; varias validan a mano (P3-33), y `docs/seguridad/revision-pre-piloto.md:28` afirma lo contrario.
- AGENTS §3 pide que las cuentas de plata las haga Postgres; tras la segunda ronda queda una en JS (P3-53, el signo del descuento). La suma de deuda de P1-03 ya la hace Postgres; en `payment-form.tsx:36` queda `Number(debt) > 0` solo como comparación.
- AGENTS §2.6 prohíbe datos personales en URLs; el buscador de socios usa `?q=` (P3-37).
- Documentos desactualizados: `03_BASE_DE_DATOS_Y_RPC.md:141` (P2-03) sigue igual; `docs/accesibilidad/revision-pre-piloto.md` se corrigió en la segunda ronda (P2-22); `docs/planes/estado.md` y `README.md` decían 383 escenarios, 39 aserciones pgTAP, 101 tests unitarios y 8 E2E; al cierre de esta actualización ya figuran con los valores de la segunda ronda (462, 87, 131 y 13) en el árbol de trabajo, por otro paso de la misma ronda. No se revisó si `03_BASE_DE_DATOS_Y_RPC.md` describe las claves nuevas de `get_gym_member` y `admin_gym_detail`, ni si `docs/operacion/alta-de-equipo.md` necesita ajuste por P2-27. `README.md:144-148` tiene los mismos conteos viejos (P3-60).

**Deuda menor:** tipos `Json` con casts (P3-48), duplicación (P3-54), zod en el bundle de cliente (P3-50).

### 5.7 Infraestructura, CI y ambientes

**Ambientes (decisiones del dueño durante la auditoría):**

- Dominios: `admin.<dominio>` para la Admin y `app.<dominio>` para gimnasios y socios. Falta confirmar el dominio exacto (el código usa una dirección de soporte bajo `gymbros.app`).
- Staging existe (proyecto Supabase `gymbros-staging`); producción todavía no. El workflow de deploy (T55) no existe en el repo.
- Una sola base con aislamiento por gimnasio (RLS) y cifrado por campo; se descartó una base por gimnasio.
- El alcance de "comandar todo" como superadmin está pendiente de definir. Hoy la Admin no puede leer el dinero de los socios (AGENTS §2.7) y eso no se cambió.

**Decisiones del dueño en la segunda ronda (reemplazan lo que estaba abierto arriba):**

- **Dominio: `gymbros.ar`**, en proceso de compra. La app va en `app.gymbros.ar` y la Admin en `admin.gymbros.ar`. El contacto publicado en los textos legales es `info@gymbros.ar`, y ese es ahora el valor por defecto de `SUPPORT_EMAIL` (`apps/app/src/lib/support.ts`). No quedan apariciones de `gymbros.app` en `apps/` ni en `packages/`.
- **Alcance del superadmin (cierra DEC-20 con la opción A):** desde la Admin quiere dos módulos: manejar la landing, y manejar todas las cuentas de gimnasios viendo cuántos socios tiene cada uno y la información del gimnasio "bien completa", **sin** precios del gimnasio, dinero de los socios ni datos personales de los socios. AGENTS §2.7 queda exactamente igual. Los dos módulos ya existían; se amplió la ficha del gimnasio: `admin_gym_detail` suma 16 claves (solo datos del gimnasio y conteos) y la pantalla las muestra en 5 tarjetas. Las guardias "ninguna `admin_*` lee el dinero de los socios" pasan sin tocarse.
- **Textos legales definitivos** entregados por el dueño: Términos y condiciones v1.0 y Política de privacidad v1.0, publicados en `/legal/terminos` y `/legal/privacidad` con "Vigencia Noviembre de 2026". A la Política se le agregó una frase sobre pagos ("GymBrOS no procesa pagos con tarjeta ni guarda datos bancarios de los socios. Solo conserva el registro del pago que carga el gimnasio: monto, medio y fecha."); el archivo fuente del dueño no se tocó. **Pendiente del dueño para la Política:** lista de proveedores con país, plazo de conservación en meses y días de preaviso de cambios. `TERMS_VERSION` y `PRIVACY_VERSION` tienen que valer "1.0" en staging y producción (hoy local y CI usan "1").
- Una sola base con RLS: ya estaba registrada, sin cambios.

**Verificado OK:** ningún secreto versionado ni en el historial; las credenciales de demo no pueden llegar a producción (los scripts abortan si la URL no es local); el salto de Cloudflare Access en desarrollo exige tres condiciones a la vez; el CI instala con lockfile congelado, corre `pnpm audit` con corte en high, gitleaks con historial completo y verifica que los tipos generados estén al día; Dependabot semanal.

**Dependencias (11/11/2026):** `pnpm audit` informa 1 vulnerabilidad moderada (`minimatch`, GHSA-g3hv-75wg-m249), que entra solo por la cadena de herramientas de lint y no llega al runtime; el CI corta en high, así que no falla. Hay parches y menores disponibles (Next 16.4.5 → 16.4.6, React 19.3.0 → 19.3.1, entre otros) y cinco paquetes con salto mayor que no conviene aplicar sin plan (`eslint` y `@eslint/js` 10, `@types/node` 26, `lucide-react` 1.x y TypeScript 7, este último prohibido por AGENTS §6). **No se aplicó ninguna actualización.**

**Corregido:** `.env.example` (P2-17), endurecimiento del CI (P3-57), guardia muerta (P3-55), rotación de claves (P2-15). **Corregido en parte:** simulacro de restore (P2-16), documentación operativa (P3-60). Segunda ronda: `playwright.config.ts` y `e2e/ayuda.ts` aceptan `E2E_APP_PORT` y `E2E_ADMIN_PORT` (por defecto 3000 y 3001, sin cambio si no se definen).

**Pendiente del dueño:** activar el hook de gitleaks en este clon (P3-56), decidir si `Logos/` se versiona o se ignora, revisar los cinco PR de Dependabot con saltos mayores de acciones (tocan las mismas líneas que se fijaron por SHA), no cargar la secret key en el hosting de la Admin (P3-30).

**No verificado:** protección de la rama `main`, secret scanning y permisos por defecto del token en GitHub; Vercel; backups, PITR y respaldo de Storage; si el simulacro de restore se hizo alguna vez; el CI con los cambios de esta auditoría (en la segunda ronda no se pudo consultar: `gh` no tenía sesión).

### 5.8 Pruebas y cobertura real

**Resultados reales** (sin caché de turbo). "Antes" es la línea de base de la auditoría; "Primera ronda" es después de las correcciones de la auditoría; "Segunda ronda" es la corrida final con las tres migraciones nuevas aplicadas en local.

| Verificación | Antes | Primera ronda | Segunda ronda |
|---|---|---|---|
| `pnpm lint` (6 paquetes) | pasa | pasa | pasa |
| `pnpm typecheck` (6 paquetes) | pasa | pasa | pasa |
| `pnpm test` | 101 tests: core 77, crypto 11, app 13 (3 archivos), admin 0 | 111 tests: core 77, crypto 11, app 21 (7 archivos), admin 2 (1 archivo) | 131 tests: core 78, crypto 12, app 39 (9 archivos), admin 2 |
| `pnpm db:check` (PGlite) | 368 OK, 0 fallas | 384 OK, 0 fallas | 462 OK, 0 fallas |
| `supabase test db` (pgTAP, Postgres local) | 39 aserciones, pasa | 40 en 3 archivos, pasa | 87 en 4 archivos, pasa |
| `node tools/db/concurrencia.mjs` | 4 OK | 4 OK | 6 OK |
| `pnpm build` | pasa, 0 warnings | pasa | pasa |
| `supabase migration up` (local) | no aplica | aplicó `20261116000001_arreglos_auditoria_integral.sql` | aplicó `20261117000001`, `20261117000002` y `20261117000003` |
| `pnpm db:types:local` | no aplica | sin cambios en los tipos | sin cambios en los tipos (las RPC tocadas devuelven lo mismo con la misma firma) |
| E2E (Playwright + axe) | **no corrido** (había un servidor de desarrollo del dueño en el puerto 3000) | **9 de 9 pasan** (3,4 min) | **13 de 13 pasan** (4,9 min), contra `next start` en los puertos 3100 y 3101 porque el dueño tenía servidores de desarrollo abiertos en 3000 y 3001 |
| Pruebas por mutación | no hechas | 1 (la migración por secciones) | Base: 8 de 8 (migración `…0001`), 5 de 5 (migración `…0002`), 40 de 40 y 9 de 9 (pgTAP). App: 4 de 5; la que sobrevive es la guarda de `CRON_SECRET` sin configurar. Sin mutación: `admin_gym_detail`, la migración `…0003` y los E2E nuevos |
| `supabase db reset` desde cero en Postgres real | no corrido | **no corrido** | **no corrido**; PGlite sí aplica todas las migraciones desde cero |
| Prueba en navegador a 375 px y 1280 px, teclado y consola | no hecha | no hecha a mano | a mano, solo lo que se detalla en §6; el resto, lo que cubran los E2E |
| CI en GitHub | no corrido | no corrido | no se pudo consultar (`gh` sin sesión) |

Sobre la corrida de E2E de la segunda ronda: la base local no se reseteó, y el build usado es el del árbol en el momento de compilar. La migración `20261117000003` se escribió después de los informes de E2E que constan; el resumen de la ronda da los 13 de 13 como corrida final con todo aplicado.

**Qué cubre cada suite, en concreto:**

- **Unitarios:** librerías puras (formato, landing, plantillas, cifrado, CSV, tipos de archivo, JPEG), `isPublic` del proxy, `getWorkspaces`, el formato de fecha y hora (ahora en `packages/core`) y el resultado del cobro SaaS. Segunda ronda: `toUserError`, el handler del worker, `getMyGyms` y el borrado del apto huérfano. El test de la suma de deuda (`debt.test.ts`) se borró junto con el código que probaba.
- **PGlite (`tools/db/check.mjs`):** escenarios de comportamiento de las RPC. No aplica las migraciones de cron ni de Storage. Segunda ronda: `balance_due`, hosts de push, avisos zombis, reemisión de período SaaS, claves cerradas de `admin_gym_detail`, vista previa de importación (equivalencia, tope y auditoría), `checkin_manual`, `my_workspaces`, equipo de plataforma y accesos de emergencia.
- **pgTAP:** guardias genéricas (RLS en todas las tablas, `search_path`, grants) y aislamiento genérico sobre toda tabla con `gym_id` y toda RPC con `p_gym_id` primero. Segunda ronda: guardias de `anon`, tablas por `user_id`, diferencias por rol, RPC por sucursal y Storage (`medical` y `avatars`).
- **Concurrencia:** tres carreras con conexiones reales (la tercera, los dos superadmins, es de la segunda ronda).
- **E2E:** 13 tests con axe. Los 9 de antes (dueño y socio con check-in por QR, importación, aislamiento entre gimnasios, teclado, Admin con y sin token, archivos, menú de la landing) y 4 nuevos: pausar, reanudar y anular un pago; `/planes`, ficha del gimnasio con "Fichas activas" y sin nombres de socios, dos cobros parciales, 404 de la Admin y "Salir"; 404 en español de la app; recuperar la contraseña con MFA.

**Lo que ninguna suite cubre tras la segunda ronda** (P2-18, P3-16): la mayoría de las Server Actions y los demás Route Handlers; en la Admin, Equipo y Emergencia por pantalla (sus RPC sí tienen escenarios de base); los buckets `gym-logos` y `landing`; la API HTTP de Storage; la pantalla de error (`error.tsx` y `global-error.tsx`); el worker con el secreto real; y las carreras que no sean las tres probadas. **Sin test automático** siguen: kiosco, `--verify` del restore, los timeouts del worker, la rama del worker que mira el error al cerrar un aviso, el borrado de suscripciones de push fuera de lista y las páginas legales.

Estado tras la primera ronda (reemplazado): ninguna suite cubría Server Actions ni Route Handlers, casi nada de la Admin, las políticas de Storage, las diferencias por rol ni la recuperación de contraseña; y quedaban sin test anular pago, reanudar pausa, logout de la Admin y la rotación de la clave de cobro.

**Aviso de `getSession()` en el log del E2E: ubicado en la segunda ronda, no decide permisos.** Lo dispara `supabase.auth.mfa.getAuthenticatorAssuranceLevel()` cuando se llama sin pasarle un JWT, en dos lugares: `apps/app/src/app/seguridad/mfa/page.tsx:14` y `apps/app/src/app/auth/reset/page.tsx:11`. En `auth-js` 2.119.0 esa función lee `session.user.factors` de la cookie, y ese acceso es el que emite el aviso en el servidor. `@supabase/ssr` 0.12.7 no lee `session.user` y el proxy usa `getClaims()`. No hay llamadas literales a `getSession()` en `apps/` ni en `packages/`. Qué decide ese valor: en `/seguridad/mfa`, solo qué formulario mostrar (alta del factor o ingreso del código); en `/auth/reset`, solo una redirección de comodidad hacia la pantalla del código. El aal2 lo exigen la base (`private.has_gym_role`, con el JWT verificado) y Supabase Auth al cambiar la contraseña. Quien falsifique su cookie solo cambia su propia pantalla. Implementador y revisor coinciden. **No se cambió nada**, así que el aviso sigue apareciendo en el log. **Límite:** el origen sale de leer el código de la librería; no se reprodujo el aviso en ejecución aislando esas llamadas. Etiqueta: **Confirmado** por lectura que no hay incumplimiento de AGENTS §2.4.

Texto de la primera ronda (reemplazado): Potencial, sin investigar. Candidatos: una llamada interna de `@supabase/ssr` al refrescar cookies en el proxy, o `mfa.getAuthenticatorAssuranceLevel()`, que se usa en `seguridad/mfa/page.tsx:14` y, desde el arreglo de P1-02, en `auth/reset/page.tsx:11` (en ambos casos para decidir qué mostrar, no un permiso).

**Lo que el E2E no cubre de lo corregido, tras la segunda ronda:** el worker de avisos (tiene tests unitarios y la prueba por HTTP del 401), el kiosco sin red, la pantalla de error, la pantalla de cobro con `balance_due`, la vista previa de importación con el tope, y las tarjetas nuevas de la ficha del gimnasio más allá del conteo "Fichas activas". Los E2E nuevos no se verificaron por mutación: no consta que fallen sin su arreglo. Ya cubiertos (antes no): Planes de la Admin, segundo cobro parcial, "Salir", anular un pago, reanudar una pausa y recuperar la contraseña con MFA.

---

## 6. Lo que no se pudo verificar

Lista consolidada. Nada de lo que figura acá se declara seguro ni funcionando.

**Qué cambió con la segunda ronda**

Dejó de estar sin verificar (en local):

- El 401 del worker por HTTP sin cabecera (P1-01). Con el secreto real sigue sin probar.
- La recuperación de contraseña con MFA de punta a punta contra GoTrue local (P1-02, E2E).
- Planes, segundo cobro parcial y "Salir" de la Admin; anular un pago y reanudar una pausa (E2E).
- El acceso cruzado en los buckets `medical` y `avatars` con el `revoke` de P2-01 (pgTAP, por SQL).
- El origen del aviso de `getSession()` (ubicado por lectura de la librería; ver §5.8).
- La carrera de los dos superadmins (P2-27, con dos conexiones reales).
- A mano en navegador, según el resumen de la ronda y sin informe detallado: ficha del socio (anular, pausar), registrar cobro, vista a 375 px y páginas legales (375 px, sin errores de consola).

Sigue o queda sin verificar, propio de la segunda ronda:

- `supabase db reset` desde cero en Postgres real con las tres migraciones nuevas (PGlite sí las aplica desde cero).
- Las pantallas nuevas vistas a mano: ficha del gimnasio en la Admin (5 tarjetas, 375 px y 1280 px, teclado, consola), lista `/gimnasios` con "12 de 50", `global-error.tsx` en las dos apps, anillo de foco de "Primeros pasos", fecha y hora en `plan-gymbros`, mensaje del tope en la pantalla de importación.
- `rotate-keys --verify` (P2-16): sigue sin correrse.
- Nada en staging: las tres migraciones están solo en la base local.
- El CI de GitHub: no se pudo consultar (`gh` sin sesión).
- El borrado del apto huérfano contra el Storage local real (probado con mocks) y el borrado de suscripciones de push fuera de lista (sin escenario automático).
- La migración `20261117000003` no tiene informe de revisor ni prueba por mutación.
- Que los E2E nuevos fallen sin su arreglo (no se verificaron por mutación); la pantalla de error no tiene E2E.
- Si `last_activity_at` de la ficha del gimnasio cuenta un acceso de emergencia de la plataforma como actividad del gimnasio (sale de `audit_logs` con `actor_kind = 'user'`; no se comprobó cómo se audita ese acceso).
- La medición de llamadas a `my_workspaces` tras los `cache()` (P2-26).
- El tiempo de `import_members_commit` con 2000 filas (P2-05).
- Los tres `ring-brand` que quedan, sin medir (P2-22).
- Los E2E corrieron en los puertos 3100 y 3101, no en 3000 y 3001; con servidores de desarrollo abiertos, `npx playwright test` a secas los reutilizaría y el spec de la Admin no probaría el Access real.

El resto de esta sección es la lista de la primera ronda; los puntos que la segunda ronda resolvió están marcados arriba.

**Ambientes e infraestructura**

- Configuración real de staging: Auth (límites, captcha, `secure_password_change`, proveedor Google, URLs de redirect), esquemas expuestos por la API, Vault, cron, buckets.
- Todo lo de producción: no existe todavía.
- Vercel: variables cargadas, `maxDuration` efectivo, zona horaria del proceso, protección de la URL directa del deploy.
- Cloudflare Access real (política de emails, que esté efectivamente delante de la Admin).
- GitHub: protección de `main`, rulesets, secret scanning, permisos por defecto del token, estado real de las corridas del CI. El CI no se corrió con los cambios de esta auditoría.
- Backups, PITR y respaldo de Storage; si el simulacro de restore se hizo alguna vez.
- Sentry: no existe.

**Ejecución**

- Ninguna pantalla se probó a mano en un navegador: ni 375 px, ni 1280 px, ni teclado, ni consola, ni lector de pantalla, ni zoom al 200 %.
- PWA instalada y push en dispositivos reales (Android e iOS); el caso del QR abierto en Safari en iOS.
- El kiosco funcionando 8 horas; legibilidad real del QR en una tablet.
- E2E anterior a los cambios: no corrido, así que no hay comparación antes/después (el posterior pasó 9 de 9, ver §5.8).
- El origen del aviso de `getSession()` que apareció en el log del E2E (ver §5.8).
- `supabase db reset` desde cero en Postgres real.
- El 401 del worker por HTTP y el flujo completo de avisos (Resend y web-push reales).
- La recuperación de contraseña con MFA de punta a punta; el rechazo real de GoTrue.
- El flujo real de Google OAuth.
- `pnpm rotate-keys` y su modo `--verify` contra una base con datos.
- Los arreglos de la Admin en ejecución: Planes, el segundo cobro parcial y "Salir" quedaron verificados solo por typecheck, lint, tests unitarios, build y lectura. El proxy con RS256 sí pasó por el E2E de la Admin (con el emisor falso, no con Cloudflare real).
- Las políticas de Storage con el `revoke` nuevo de P2-01 en casos de acceso cruzado: el E2E de archivos pasó (subida y descarga del apto por el dueño, foto de perfil), pero ese test usa el camino feliz y no prueba que otro gimnasio no pueda leer.

**Análisis**

- Los 53 P3 originales no pasaron por el verificador.
- Pruebas suplantando roles contra la base: las conclusiones de RLS salen de definiciones, políticas, privilegios y tests existentes.
- Lectura completa de las ~100 RPC `public.*` (se revisaron a fondo las que no pasan por `assert_*` y las de apto, avatar y logo) y de la lógica interna de varias `admin_*`.
- Carreras con dos conexiones más allá de las dos del script; los deadlocks de P3-13 y la carrera de P3-05.
- Tiempos de respuesta, Core Web Vitals, cantidad real de consultas por pantalla, rendimiento con volumen.
- Límites reales de la cuenta de Resend y precios vigentes de Resend y Sentry.
- Si `getClaims()` hace una llamada de red por pedido (depende de si el proyecto usa claves JWT asimétricas).
- Si las notas de un pago se consideran internas del staff (P3-02): no está escrito.
- Qué pasa con la foto y los aptos cuando se borra una cuenta o un socio; qué pasa al borrar una cuenta que registró pagos.
- `landing-editor.tsx` (575 líneas) y varios formularios del panel se revisaron por búsqueda, no línea por línea. La accesibilidad de la Admin no se revisó.
- Calidad línea por línea de `tools/db/check.mjs` y de los E2E 01, 02 y 05.

**Nota de higiene:** durante la revisión de infraestructura se imprimió por consola el contenido de `.demo-local.json` (cuenta de demo local, archivo ignorado por git). No se copió a ningún lado; si esa cuenta importa, conviene regenerarla.

---

## 7. Hallazgos descartados por el verificador

### 7.1 Descartado completo

| Código | Id original | Qué decía | Por qué se descartó |
|---|---|---|---|
| D-01 | arquitectura#4 | "Los íconos de la PWA no existen: el manifest y el service worker apuntan a `/icons/*` que no está en el repo" | **Refutado.** Los cuatro íconos existen en `apps/app/public/icons/` (72, 192, 512 y maskable 512) y `apps/app/src/app/apple-icon.png` es de 180 × 180. Los agregó el commit `5826d47`, ancestro de la rama. `manifest.ts:15-18` y `public/sw.js:20-21` apuntan a rutas que existen. No se comprobó en un navegador que Chrome ofrezca "Instalar" ni que el ícono maskable respete la zona segura |

### 7.2 Afirmaciones parciales que el verificador corrigió

No son hallazgos descartados, pero conviene saber qué parte no se sostuvo:

| Hallazgo | Afirmación que no se sostuvo | Corrección |
|---|---|---|
| P3-57 (infra#6) | "El CLI de Supabase usa `version: latest`" | Ya estaba fijado en 3.0.0 por el commit `77886a4` |
| P3-55 (infra#0) | "Cambiar la regex a `\b(…)\b` no tiene efectos" | Esa regex matchea la clave JSON `'invoices'` de `admin_gym_detail` y rompería el test; se usó la versión calificada |
| P2-18 (infra#7) | "7 RPC sin ningún test de base" | Son 4: tres sí entran en el barrido genérico de autorización. Y la regla "último superadmin" no existe como chequeo propio. Segunda ronda: al escribir esos tests apareció que la regla además se rompía bajo concurrencia (P2-27, corregido); desde la migración `20261117000003` sí existe como chequeo propio |
| P2-11 (app-auth#2) | "Fuerza bruta sin freno" | El cupo compartido también frena al atacante; el riesgo real es de disponibilidad |
| P2-15 (app-datos#3) | "Pérdida irreversible del teléfono" | El original sigue en `user_contacts`; se pierde la copia de la ficha y es recuperable a mano |
| P2-07 (app-datos#4) | "El entrenador puede usar el oráculo" | No: la RPC le devuelve `FORBIDDEN` |
| P2-14 (app-datos#5) | "Los aptos reemplazados quedan huérfanos" | Siguen referenciados como historial (la tabla es inmutable); huérfanos reales son solo los de una RPC que falla tras subir |
| P2-10 (admin#2) | "Sin forma de salir para entrar con otra cuenta" | `/login` seguía accesible tipeando la URL |
| P2-24 (ux#7) | "El staff sin membresías es redirigido según su home" | No existe esa redirección; por eso el arreglo sumó el link "← Panel" |
| P2-21 (ux#3) | "A los 10 intentos por minuto lo corta el rate limit" | Los intentos fallidos no cuentan (se revierten con la transacción) |
| P2-03 (rpc-gym#0) | "Nadie prueba `set_plan_price`" | `check.mjs` la llamaba, pero solo en caminos de rechazo |
| P2-26 (arquitectura#3) | "10 idas a Supabase en la lista de socios" | Es un techo, no un valor fijo; y en la ficha `my_gym_access` va una sola vez |
| P1-06 (rpc-admin#0) | Prioridad P1 según un auditor | Un verificador lo bajó a P2 y el otro lo mantuvo en P1 "en el borde inferior"; este documento lo deja en P1 por ser la prioridad verificada más alta |

Además, el verificador bajó de P2 a P3 nueve hallazgos por no ser explotables o ser deuda sin defecto actual: integridad#3, arquitectura#5, #7, #8 y #9, e infra#0, #4, #5 y #6 (códigos P3-12, P3-14, P3-33, P3-48, P3-31, P3-55, P3-27, P3-56 y P3-57).




