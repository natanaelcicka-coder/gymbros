# Plan de mejoras de GymBrOS

Fecha: 11/11/2026 · Sale de `docs/auditorias/AUDITORIA-INTEGRAL.md` (mismos códigos `P1-nn`, `P2-nn`, `P3-nn`) · Rama `feat/landing` · Nada commiteado · Nada tocado en staging ni en producción.

Cómo leerlo:

- Las etiquetas son las de la auditoría: **Confirmado**, **Probable**, **Potencial**, **Recomendación**, **Corregido**, **Corregido en parte**, **Pendiente**.
- "Corregido" quiere decir que el cambio está escrito en el árbol de trabajo y pasó lint, typecheck, tests y build. **Ninguna pantalla se probó a mano en un navegador.** Por eso la definición de terminado de `AGENTS.md` §4 todavía no se cumple para ningún arreglo de pantalla.
- Los **P3 no pasaron por el verificador** (salvo los nueve marcados con (V) en la auditoría): antes de corregir cada uno hay que confirmar la evidencia.
- Complejidad: **baja** (un archivo o una función, sin migración), **media** (migración, o varias piezas con test), **alta** (toca dinero, varias RPC o infraestructura externa).
- Este plan no trae fechas. El orden está en §5.
- Las decisiones del dueño se citan como `DEC-nn` y están en §6. Las tareas humanas como `H-nn` (son las de `docs/implementacion-v1/07_TAREAS_HUMANAS.md`).

Regla del repo que aplica a todo lo que sigue: una migración nueva por tarea, nunca editar una ya aplicada en staging o producción, y cada migración termina con `call private.apply_grants();`.

---

## 1. Correcciones inmediatas

Todo lo P1 y P2 que quedó **Corregido en parte** o **Pendiente**, con el paso que falta. Son 2 P1 y 18 P2. Antes de eso va un punto que no es un hallazgo pero bloquea todo lo demás.

### 1.0 Cerrar lo que ya se corrigió

| Qué | Paso concreto | Compl. | Criterio de aceptación |
|---|---|---|---|
| Nada está commiteado | Activar primero el hook de gitleaks (P3-56). Commitear en commits chicos, uno por hallazgo o grupo, en español. Decidir antes qué se hace con la carpeta `Logos/` sin versionar (DEC-17) | baja | `git status` limpio; gitleaks pasa en cada commit; `Logos/` versionada o ignorada a propósito |
| El CI no corrió con estos cambios | Subir la rama y mirar el CI completo. Valida de paso P3-57 (acciones por SHA, permisos, timeouts), que solo se puede comprobar corriéndolo | baja | Los 6 jobs en verde. Si un job corta por timeout, ajustar el valor (15 y 30 minutos no están medidos contra una corrida real) |
| `supabase db reset` no se corrió en Postgres real | Correrlo en local (borra los datos de demo locales; se regeneran con el script de demo). PGlite sí aplicó todo desde cero, pero no aplica las migraciones de cron ni de Storage | baja | `supabase db reset` aplica las migraciones sin error y `supabase test db` da 40 aserciones en verde |
| Ningún arreglo de pantalla se vio en un navegador | Recorrer a 375 px y a 1280 px, con teclado y con la consola abierta: anular pago (P1-07), reanudar pausa (P1-04), cobro con cuota anulada (P1-03), `/planes` de la Admin (P1-05), dos cobros parciales seguidos (P1-06), "Salir" de la Admin (P2-10), kiosco con la red cortada (P2-23), `/perfil` y resultado del check-in (P2-21, P2-24), 404 y error forzado (P2-19), anillo de foco (P2-22) | media | Cada criterio de aceptación de la ficha correspondiente en la auditoría se cumple a mano; sin errores en la consola |
| El 401 del worker no se probó por HTTP (P1-01) | Con la app levantada: `POST /api/internal/deliveries` sin cabecera y con el secreto correcto | baja | Sin cabecera responde 401 (no 307); con el secreto responde 200 con `{claimed, ok}` |
| Aviso de `getSession()` en el log del E2E (**Potencial**, sin investigar) | Ubicar qué llamada lo dispara. Candidatos según la auditoría: `@supabase/ssr` al refrescar cookies en el proxy, o `mfa.getAuthenticatorAssuranceLevel()` en `apps/app/src/app/seguridad/mfa/page.tsx:14` y `apps/app/src/app/auth/reset/page.tsx:11` | baja | Queda escrito qué llamada es y que ese objeto no decide ningún permiso (`AGENTS.md` §2.4); si decide alguno, pasa a hallazgo P1 |

### 1.1 P1 con trabajo pendiente

| Código | Estado | Paso que falta | Compl. | Depende de | Criterio de aceptación |
|---|---|---|---|---|---|
| P1-02 · Recuperar contraseña con MFA | **Corregido en parte** (**Probable**: nunca se ejecutó de punta a punta) | Escribir un E2E en `e2e/` con un usuario con TOTP verificado: pide recuperación, abre el link, pasa por `/seguridad/mfa?next=/auth/reset`, guarda la contraseña y entra con ella | media | Supabase local | El E2E pasa. Si GoTrue no rechaza con `insufficient_aal` como se infirió del binario, se ajusta el arreglo. Quien perdió también el autenticador sigue yendo por soporte: dejarlo escrito en `docs/operacion/` |
| P1-03 · Deuda con cuotas anuladas | **Corregido en parte** (paliativo) | Migración nueva: sumar `balance_due` a `get_gym_member` con la misma expresión que usa `search_gym_members`, sin el límite de 24 cuotas. Usar ese string en `apps/app/src/app/(business)/panel/[slug]/cobros/registrar/page.tsx` y borrar `debt.ts`, su test y el comentario `atajo`. Escenario en `tools/db/check.mjs`. `pnpm db:types` (la auditoría no comprobó si la firma cambia) | media | Ninguna | Socio con una cuota abierta de 30000 y una anulada de 30000: "Deuda total: $ 30.000" y ese monto sugerido. Socio con más de 24 cuotas abiertas: la deuda las suma todas. No queda `Number()` sobre montos en la página |

### 1.2 P2 corregidos en parte

| Código | Paso que falta | Compl. | Depende de | Criterio de aceptación |
|---|---|---|---|---|
| P2-13 · Endpoint de push con cualquier URL | Migración: la misma lista de hosts del Zod de `apps/app/src/server/actions/profile.ts` dentro de `save_push_subscription`, y borrar en la misma migración las suscripciones con host fuera de la lista. Test pgTAP o escenario en `check.mjs`. **Hasta entonces el SSRF ciego sigue abierto llamando la RPC directo por PostgREST** | baja | Ninguna | `https://ejemplo.com/x` y `https://fcm.googleapis.com.evil.com/x` devuelven `INVALID_INPUT` llamando la RPC directo; un endpoint de FCM, Mozilla, Windows y Apple se acepta |
| P2-12 · Avisos zombis en `sending` | (1) Migración: en `svc_claim_deliveries`, pasar a `failed` las filas `sending` con 5 intentos y lock vencido antes de reclamar. (2) En `apps/app/src/app/api/internal/deliveries/route.ts`, mirar el error de `svc_complete_delivery`. (3) Test. Riesgo residual anotado por el revisor: un aviso con muchas suscripciones lentas puede pasar los 60 s | media | Conviene después de P2-13 | Una fila `sending` con 5 intentos y lock vencido queda `failed` en la corrida siguiente y el cron deja de disparar por ella |
| P2-20 · Errores de lectura tragados | En `apps/app/src/server/athlete.ts`, que `getMyGyms` lance si falla cualquiera de sus dos consultas (hoy sigue con listas vacías). Test como el de `workspaces.test.ts`. Caso no cubierto que queda anotado: una falla transitoria de `getClaims` todavía devuelve `null` | baja | `error.tsx` (ya existe) | Con `invoice_balances` fallando, el socio ve la pantalla de error en español y no "Sin cuotas pendientes" |
| P2-22 · Foco visible | Cambiar `ring-brand` por `ring-ring` en `apps/app/src/app/(business)/panel/[slug]/page.tsx:52`. Corregir `docs/accesibilidad/revision-pre-piloto.md:16` (afirma que no hay `outline: none` en el repo, y hay) | baja | Ninguna | Con Tab, los links de "Primeros pasos" muestran un anillo de 3:1 o más; el doc dice lo que el código hace |
| P2-25 · Fechas sin zona horaria | Aplicar el formato con zona de Buenos Aires en `apps/admin/src/app/(admin)/auditoria/page.tsx:59`, `apps/admin/src/app/(admin)/operacion/page.tsx:52` y `:78`, y en `plan-gymbros/page.tsx:221` del panel. El helper vive hoy en `apps/app/src/lib/date-time.ts`: moverlo a `packages/core` para que la Admin lo use, en vez de copiarlo | baja | Ninguna | `2026-11-12T00:30:00Z` se ve como `11/11/2026 21:30` en las dos apps; no quedan `toLocale*` sin zona sobre timestamps en Server Components |
| P2-26 · Llamadas repetidas | Envolver `requirePlatformStaff` de `apps/admin/src/server/guard.ts` en `cache()`. Medir con el log de Supabase local (el criterio de aceptación nunca se midió). Los opcionales van a §4 | baja | Ninguna | Abrir la lista de socios dispara 1 llamada a `my_workspaces` y 1 a `my_gym_access`; abrir una página de la Admin, 1 a `my_workspaces` |
| P2-19 · Estados de carga, error y 404 | Queda sin `global-error.tsx` (omitido a propósito): un fallo del layout raíz sigue saliendo en inglés. Agregarlo en las dos apps con texto fijo, sin mostrar ni registrar el error | baja | Ninguna | Un error forzado en el layout raíz muestra una pantalla en español con "Reintentar"; `e2e/03` y `e2e/04` siguen pasando |
| P2-16 · Simulacro de restore | (1) Correr `pnpm rotate-keys -- --verify` contra Supabase local con las claves correctas, con una clave de id correcto y bytes distintos, y con las tablas vacías. (2) Unificar la frecuencia: `docs/operacion/00_LEEME.md:9` dice "mensual" y `docs/operacion/backup-y-restore.md:16` dice "trimestral" (DEC-12). (3) Definir dónde se anota cada simulacro | baja | DEC-12 para (2) y (3) | Claves correctas: "Verificados: N" y salida 0. Bytes distintos: salida 2 y lista `tabla:id`. Tablas vacías: salida distinta de 0. Los dos documentos dicen la misma frecuencia |

### 1.3 P2 pendientes que se pueden encarar sin consultar

| Código | Paso concreto | Compl. | Depende de | Criterio de aceptación |
|---|---|---|---|---|
| P2-05 · Vista previa de importación cuadrática (**Confirmado**, medido: 10.583 ms con 2000 filas) | Migración con `create or replace` de `import_members_preview`, misma firma: tres mapas armados antes del bucle (número, `phone_hmac`, `email_hmac`) y salida juntada en un arreglo. Conservar el orden de los errores y el formato (lo cubren `tools/db/check.mjs:945-952` y `:1424-1426`) | media | Ninguna | 2000 filas con las tres columnas por debajo de 1 s en local. El commit de 2000 filas se mide en staging y da menos de 8 s (hoy **no está medido**) |
| P2-07 · Oráculo de teléfonos en la vista previa | En la misma función: `private.rate_limit('import_preview:' \|\| auth.uid(), 20, 86400)` y `private.audit('import.preview', …)` con la cantidad de filas, sin datos personales. `RATE_LIMITED` ya está traducido | baja | Hacerlo junto con P2-05 (misma función) | La llamada 21 del día devuelve `RATE_LIMITED`; cada vista previa deja una fila en `audit_logs` con el conteo |
| P2-02 · RLS y Storage sin tests | Solo tests. (1) En `supabase/tests/00_guardias.test.sql`: `anon` sin privilegios en tablas ni vistas de `public` y sin EXECUTE en funciones de `public` y `private`. (2) En `01_aislamiento.test.sql`: tablas por `user_id`, un entrenador y un recepcionista sembrados, y `issue_checkin_token`, `recent_checkins` y `update_branch` con la sucursal de otro gimnasio. (3) Un `03_storage.test.sql` con acceso cruzado en `medical` y `avatars` | media | Ninguna | `supabase test db` pasa con los casos nuevos y falla si se borra una política de Storage o de rol. De paso cierra lo **no verificado** de P2-01: Storage con el `revoke` nuevo en casos de acceso cruzado |
| P2-18 · Cobertura | En este orden: escenarios en `tools/db/check.mjs` para `admin_set_platform_staff` (incluida la regla "siempre queda un superadmin activo" que `docs/operacion/alta-de-equipo.md:27,34` da por garantizada y hoy no tiene chequeo propio ni test), `admin_list_platform_staff`, `admin_list_access_grants`, `checkin_manual` y `my_workspaces`; test de `toUserError`; test del handler del worker sin cabecera (espera 401); pasos de E2E para lo corregido sin test: `/planes` y dos cobros parciales en `e2e/04-admin.spec.ts`, anular pago y reanudar pausa en `e2e/01` | media | P1-02 comparte infraestructura de E2E | Cada RPC de `public` aparece al menos en un escenario; la Admin tiene tests propios; si la regla del último superadmin no se sostiene, se abre un hallazgo nuevo y se corrige en la base |
| P2-08 parte 1 · Período bloqueado tras anular factura SaaS | Migración: índice único parcial `where voided_at is null` sobre `(gym_id, period_start)` y `and voided_at is null` en el chequeo de `admin_issue_saas_invoice`. **Hoy `docs/operacion/facturacion-saas.md` §5 dice que "el período queda libre si se anuló" y no es cierto**: o se hace este arreglo o se corrige el doc | baja | Ninguna | Emitir, anular y volver a emitir el mismo período funciona; dos vigentes para el mismo período siguen fallando con `ALREADY_EXISTS` |
| P2-14 parte 1 · Archivo de apto huérfano | En `apps/app/src/server/actions/medical.ts`, si la RPC falla después de subir, borrar el objeto recién subido con el cliente privilegiado (desde `src/server/privileged/**`, regla §2.3) | media | Ninguna | Forzando el fallo de la RPC no queda ningún objeto nuevo en el bucket `medical` |
| P2-03 · resto documental | `docs/implementacion-v1/03_BASE_DE_DATOS_Y_RPC.md:141` sigue diciendo "`valid_from >= hoy`" y la función ya no acepta hoy ni fechas dentro de la ventana de emisión. Actualizar la línea, o que el dueño confirme otra regla (DEC-13) | baja | DEC-13 | El contrato y la función dicen lo mismo |

### 1.4 P2 pendientes que esperan una decisión del dueño

No se empieza ninguno sin la respuesta escrita (`AGENTS.md` §5).

| Código | Decisión | Qué se hace cuando esté | Compl. | Criterio de aceptación |
|---|---|---|---|---|
| P2-04 · Cuotas anuladas por pausa o baja que no vuelven | DEC-05 | Si se cobran: migración que cambie la restricción única de `invoices` por un índice único parcial `where voided_at is null`, ajuste el `on conflict` de la emisión y haga que `clear_membership_pause`, `pause_membership` y `cancel_membership` retrocedan `periods_emitted` y reemitan, sin tocar las cuotas que el dueño anuló a mano. Si no se cobran: documentarlo y avisarlo en el formulario de pausa | alta (toca dinero y una restricción única; riesgo de duplicar cuotas) | Cuota futura impaga, pausa que la cubre, reanudar el mismo día: existe exactamente una cuota vigente para ese período, o la regla elegida queda escrita y probada. **Ojo: desde P1-04 "Reanudar" es visible, así que este caso ya se alcanza desde la interfaz** |
| P2-06 · Tope de 120 búsquedas por hora | DEC-07 | Migración: tope de 60 por minuto en `search_gym_members`, test del tope, actualizar `docs/seguridad/revision-pre-piloto.md:23`. En la página, P3-44 | baja | 200 búsquedas en una hora sin `RATE_LIMITED`; un script que pide 100 páginas en un minuto se corta |
| P2-08 parte 2 · Anular facturas SaaS ya cobradas | DEC-06 | Según la opción: bloquear la anulación con pagos, sumar una anulación de pago SaaS, o dejar anular con aviso. Revisar `tools/db/check.mjs:1269` si se bloquea | media | La regla queda escrita en `docs/operacion/facturacion-saas.md` y probada |
| P2-09 · Reautenticación TOTP en la Admin | DEC-08 | Mínimo: mover `reauthenticate()` a un helper y pedirlo en `setPlatformStaffAction` y `openGrantAction`; ajustar los formularios de `/equipo` y `/emergencia`. Que valga también en la base es un cambio mayor y va a §3 | media | Nombrar staff de plataforma y abrir un acceso de emergencia sin código TOTP válido devuelve error y no deja fila |
| P2-11 · Límite de login compartido, sin captcha | DEC-04 | Ver las opciones en §6. Parte de la solución es configuración del dashboard (H-04) y no código | media | Más de N intentos sobre un mismo email devuelven "Demasiados intentos" sin afectar a otra cuenta; una prueba contra staging confirma que un cliente no agota el cupo de todos |
| P2-14 parte 2 · Retención de aptos | DEC-09 | Job o RPC de limpieza según el plazo; el diseño tiene que contemplar que `medical_clearances` es inmutable y que borrar es irreversible | media | Tras cargar dos aptos y correr la limpieza queda lo que dice la regla |

---

## 2. Corto plazo (antes del piloto)

Son P3 (no verificados, salvo los marcados (V)) y verificaciones que la auditoría no pudo hacer. Entran acá por una de tres razones: contradicen una regla escrita de `AGENTS.md`, hacen falta para desplegar, o un piloto los va a encontrar el primer día.

### 2.1 Contradicen una regla escrita

| Código | Regla | Paso concreto | Compl. | Criterio de aceptación |
|---|---|---|---|---|
| P3-37 | §2.6: nada de datos personales en URLs | Pasar la búsqueda de socios de `?q=` a una Server Action, como ya hace la Admin. Hacerlo junto con P3-44 | media | Buscar un nombre o un teléfono no cambia la URL ni queda en el historial |
| P3-33 (V) | §2.10: Zod en cada Server Action y Route Handler | Zod con `try/catch` en `commitImportAction` (`apps/app/src/server/actions/imports.ts:95`); esquemas chicos en `plans.ts`, `profile.ts`, `invites.ts` y `checkin.ts`; corregir `docs/seguridad/revision-pre-piloto.md:28`, que afirma de más | baja | Un JSON inválido en la importación devuelve un error en español y no un 500; el doc coincide con el código |
| P3-53 | §3: las cuentas de plata las hace Postgres | En `apps/app/src/server/actions/memberships.ts:150`, anteponer el signo al string en vez de multiplicar un `Number` por -1 | baja | No queda `Number()` sobre un monto en esa acción; test del signo |
| P3-08 | Contrato (`03_BASE_DE_DATOS_Y_RPC.md:127`) | Migración: quitar `phone_hint` y `email_hint` en la rama del entrenador de `get_gym_member` y auditar la apertura de la ficha | baja | Como entrenador la respuesta no trae hints y queda una fila en `audit_logs` |
| P3-56 (V) | §2.9: gitleaks antes del commit | Lo hace el dueño: instalar gitleaks y `git config core.hooksPath .githooks`. **Recomendación**: activar además secret scanning y push protection en GitHub (H-01) | baja | Un commit con un `sb_secret_` de prueba es rechazado en la máquina, antes del push |
| P3-49 | §3: React Hook Form | No instalar nada. Decisión DEC-14: actualizar la regla al patrón real (`useActionState` + Zod en la acción) | baja | `AGENTS.md` §3 y `02_ARQUITECTURA_Y_STACK.md:25` describen lo que hace el código |

### 2.2 Hacen falta para desplegar

| Código | Paso concreto | Compl. | Criterio de aceptación |
|---|---|---|---|
| P3-62 | Escribir en `docs/operacion/` un checklist de Auth de producción (lo que hoy solo existe para local en `supabase/config.toml`): contraseña de 10+, confirmación de email, MFA TOTP, redirects, `secure_password_change`, límites de sesión, captcha según DEC-04, SMTP. El dueño lo tilda contra el dashboard de cada proyecto (H-04) | baja | El checklist existe y está tildado para staging; lo mismo para producción cuando se cree |
| P3-58 (**Potencial**) | Declarar `env` en la tarea de build de `turbo.json` con las variables de `apps/*/.env.example`. No se probó contra un deploy: confirmarlo en el primer build de staging | baja | Cambiar `TERMS_VERSION` en el hosting cambia el build; ningún build sale con una variable de servidor vacía |
| P3-30 | Tarea del dueño: no cargar `SUPABASE_SECRET_KEY` en el proyecto de hosting de la Admin (su código no la usa; `02_ARQUITECTURA_Y_STACK.md` §4 dice que la Admin no la tiene) | baja | El proyecto de la Admin no tiene esa variable en ningún ambiente |
| P3-26 | Comparar el email del token de Cloudflare Access con el de la sesión de Supabase en `apps/admin/src/proxy.ts`; 404 si difieren. Antes, DEC-15 | baja | Con un token de Access de una persona y la sesión de otra, la Admin responde 404 |
| P3-31 (V) | `httpOnly: true` en los dos clientes de Supabase de la Admin (`apps/admin/src/lib/supabase/server.ts:14-16` y `apps/admin/src/proxy.ts:69`) | baja | Las cookies `sb-*` de la Admin salen con HttpOnly; el E2E de la Admin sigue pasando |
| P3-41 (parte a) | Alerta de la cola de avisos sin dependencia nueva, apoyada en `admin_delivery_stats`: un job de pg_cron o un aviso en la Admin cuando hay pendientes viejos o fallidos. P1-01 fue una falla silenciosa que esto habría mostrado. La parte de Sentry va por DEC-10 | media | Con avisos `pending` de más de N minutos, el equipo se entera sin entrar a mirar |
| P3-39 | En el worker: marcar `skipped` si faltan `EMAIL_FROM` o `VAPID_SUBJECT`; sumar los `failed` a `job_cleanup`. El límite de la cuenta de Resend **no está verificado**: confirmarlo al crear la cuenta (H-09) | baja | Sin `EMAIL_FROM` el aviso queda `skipped` y no `failed` tras 5 intentos |
| P3-60 | Lo que quedó: el 58 de `supabase/tests/00_guardias.test.sql:2`, el 278 de `docs/operacion/00_LEEME.md:23` y de `docs/seguridad/revision-pre-piloto.md:12` y `:20`, el 383 de `README.md` y `docs/planes/estado.md` (la corrida final dio 384), y los 39 pgTAP, 101 unitarios y 8 E2E de `README.md` y `estado.md` (hoy 40, 111 y 9). Sumar a `docs/operacion/rotacion-claves.md` cómo rotar la secret key, `CRON_SECRET` (son dos lugares: Vault y el hosting), Resend y VAPID | baja | Los conteos coinciden con la última corrida; existe el procedimiento para cada clave |
| P3-61 | En `.gitleaks.toml`: excluir archivos puntuales en vez de toda `docs/implementacion-v1/`; sumar reglas para `CRON_SECRET` y la clave de Resend | baja | Un valor de prueba con ese formato dentro de `docs/implementacion-v1/` es detectado |
| Dependencias | Aplicar solo parches y menores (Next 16.4.6, React 19.3.1, `jose`, `resend`, Tailwind, Supabase CLI 3.1.0, entre otros). No tocar ESLint 10, `@types/node` 26, `lucide-react` 1.x ni TypeScript 7 (prohibido por `AGENTS.md` §6). Revisar los PR de Dependabot que tocan las líneas del CI recién fijadas por SHA | baja | Todas las suites en verde después de actualizar; `pnpm audit` sigue sin high ni critical |

### 2.3 Los va a encontrar el piloto

| Código | Paso concreto | Compl. | Criterio de aceptación |
|---|---|---|---|
| P3-44 | Buscador de socios: conservar los filtros al escribir; mostrar el estado vacío solo si no hubo error (`socios/page.tsx:147-151`); `aria-current` en el filtro activo. Va con P2-06 y P3-37 | baja | Con la búsqueda fallando se ve solo el error, no "Todavía no cargaste socios." |
| P3-42 | Cobro: `role="status"` en el resultado, "Registrar otro" apuntando al buscador, `text-base` en el campo de fecha | baja | Un lector de pantalla anuncia el cobro; el campo de fecha no hace zoom en iPhone |
| P3-45 | Ficha del socio: quitar el `<ManualCheckin>` duplicado; plegar las acciones de la tabla en `<details>`; `role="alert"` en los errores | baja | Un solo botón de check-in manual; la tabla de cuotas no desborda a 768 px |
| P3-47 | `notFound()` por rol en `checkin/page.tsx` (el menú ya no lo muestra al entrenador, pero la URL directa da error de permiso) | baja | Un entrenador que tipea la URL ve el 404 en español |
| P3-14 (V) | Kiosco: `if (document.hidden) return` y `z.uuid()` sobre `branchId`; declarar `medical_valid` en el tipo de `apps/app/src/server/actions/checkin.ts:52` y borrar el tipo local de `kiosk.tsx`. No tocar los 2 s sin el dueño | baja | Con la pestaña oculta no salen llamadas; un `branchId` inválido devuelve error de validación |
| P3-29 | Admin: mostrar el error de la RPC en `/operacion` y `/equipo`; confirmación antes de "Anular"; ocultar "Cobrar" en facturas pagadas; no ofrecer cerrar accesos de emergencia ajenos | baja | Con la RPC fallando la pantalla lo dice; anular pide confirmación |
| P3-15 | `job_due_reminders`: elegir por rango de fechas en vez de igualdad exacta, apoyándose en el dedupe que ya existe | baja | Si el job no corre un día, al siguiente salen los avisos atrasados, una sola vez |
| P3-35 | Mientras Google no esté configurado (H-05), mostrar el botón "Entrar con Google" solo si el proveedor está habilitado (DEC-16) | baja | En un ambiente sin Google no aparece el botón; con Google configurado, el flujo se prueba de punta a punta |
| P2-23 · resto | El texto "Apto vencido" del kiosco según DEC-03 | baja | Lo que diga la decisión, probado en el kiosco |
| Pruebas en dispositivo (**no verificado**) | PWA instalada y push en Android e iOS reales. Riesgo conocido sin probar: en iOS la cámara abre Safari, que no comparte sesión con la PWA; el socio tendría que iniciar sesión y el token de 45 s vencería | media | El check-in por QR funciona en un iPhone y en un Android con la PWA instalada, o queda escrito el camino alternativo |
| Kiosco 8 horas (**no verificado**) | La prueba que `docs/planes/estado.md` ya tiene pendiente, sobre una tablet real, incluido un deploy en el medio (tras un deploy el kiosco puede quedar en "Sin conexión" hasta recargar) | baja | 8 horas sin intervención; el caso del deploy queda documentado o resuelto |
| Rendimiento con volumen (**sin medir**) | Correr en staging el seed de carga de T54 (`docs/rendimiento/seed-carga.md` dice que falta validar) | media | `search_gym_members`, `list_debtors` y `report_summary` por debajo de 300 ms; `job_emit_invoices` por debajo de 60 s |

Tareas del dueño que también son "antes del piloto" y no son código: H-15 (qué incluye cada plan; ahora que `/planes` anda, se cargan desde la Admin), H-16 (legales, ver DEC-11), H-18 (revisión de seguridad externa sobre staging) y H-19 (gimnasios piloto).

---

## 3. Mediano plazo

Ninguno bloquea el piloto. Todos son P3 **no verificados** salvo que se indique; confirmar la evidencia antes de tocar.

| Código | Qué | Paso concreto | Compl. | Criterio de aceptación |
|---|---|---|---|---|
| P3-01 | Socio archivado sigue leyendo su historial | Decisión de producto (DEC-18): documentarlo o sumar `status = 'active'` en `private.owns_gym_member` | baja | La regla está escrita y hay un test que la sostiene |
| P3-02 (**Potencial**) | El socio lee notas de pago y motivos de anulación por select directo | Decisión DEC-18: grants por columna, o avisar en la pantalla de cobro que la nota la ve el socio | media | Lo que diga la regla, con test |
| P3-03 | Columnas cifradas, HMAC y ruta del apto legibles por todo el staff | SELECT por columnas y leer esos campos solo desde RPC. De paso, dejar de devolver los HMAC al navegador en la vista previa de importación (resto de P2-07) | media | El entrenador no puede leer `phone_encrypted`, `phone_hmac` ni la ruta del apto por select directo |
| P3-04 | Buckets sin tope de subidas | Job de limpieza de objetos no referenciados en `avatars` y `medical`, con test. Coordinar con P2-14 | media | Un objeto subido sin ficha asociada desaparece en la corrida siguiente |
| P3-06 | Los rate limits no cuentan intentos fallidos | Documentar el comportamiento real en `docs/seguridad/revision-pre-piloto.md`, o limitar en el servidor | baja | El doc describe lo que pasa de verdad |
| P3-10, P3-23 | Validaciones de borde que terminan en error crudo de Postgres (gimnasio y Admin) | Una migración aditiva con `private.fail('INVALID_INPUT')` y `private.try_uuid`, junto con otro cambio de la misma zona | baja | Las entradas listadas en la auditoría devuelven un código conocido |
| P3-11 | `verify_member_phone_in_person` es prueba débil | **Recomendación**: solo anotarlo en el contrato | baja | Queda escrito |
| P3-12 (V) | `importId` generado en cada clic | `useState` para el id y `try/catch` en `run()` de `import-wizard.tsx` | baja | Reintentar tras una respuesta perdida no duplica fichas |
| P3-13 (**Probable**) | Orden de bloqueo inconsistente | Bloquear siempre primero la ficha en `add_invoice_adjustment`, `register_payment`, emisión y pausa | media | Escenario de concurrencia nuevo sin deadlock |
| P3-16, P3-05 | Concurrencia probada en solo dos carreras | Sumar a `tools/db/concurrencia.mjs`: misma clave de pago en paralelo, dos emisiones, dos altas y dos dueños que se revocan a la vez (P3-05 quedó **Corregido** pero sin este test) | media | El script pasa con los casos nuevos y falla si se quita el `for update` de cada uno |
| P3-17 | Menores de integridad | Uno por uno: unicidad cruda en `resolve_join_request`, validar `paidAt`, ventana de 2 minutos en el check-in manual, orden estable en la paginación, limpieza de fallidos. La retención de `audit_logs` es decisión del dueño (DEC-19) | baja | Cada punto con su test |
| P3-18, P3-19 | Acceso de emergencia | Sacar `gym_detail` del selector; **Recomendación**: que cualquier superadmin pueda cerrar un acceso | baja | El selector solo ofrece alcances que habilitan algo |
| P3-21 | Búsquedas de usuario sin resultado no auditadas | **Recomendación**: auditar `found: false` | baja | Una búsqueda sin resultado deja fila en `audit_logs` |
| P3-22 | Landing publicada directo en Storage | Auditar primero y abortar si la auditoría falla | baja | Sin auditoría no hay publicación |
| P3-24 | Guardar funciones de un plan son 10 llamadas | Llamar solo por lo que cambió | baja | Cambiar una función dispara una llamada |
| P3-28 | Exportación CSV de la Admin | Zod, 400 a entrada inválida, distinguir 403 de 500, avisar el tope de 10.000 filas | baja | Cada caso devuelve su código |
| P3-32 (**Probable**) | Cambio de teléfono baja la sesión a aal1 y excluye a Google | Verificar con un cliente sin cookies o pedir TOTP | media | Después de cambiar el teléfono, el staff sigue en aal2 |
| P3-34, P3-36 (**Potencial**) | Cambio de contraseña sin reautenticar; links consumidos por GET | Activar `secure_password_change` y el aviso por email (va en el checklist de P3-62). El POST de confirmación, solo si aparece el problema en el piloto | baja | El cambio de contraseña pide reautenticación reciente |
| P3-38 | Push sin baja al cerrar sesión | RPC de baja, botón y llamada antes del logout | media | Tras cerrar sesión en un dispositivo no llegan más avisos ahí |
| P3-40 | CSV: apóstrofo en teléfonos y descifrados fallidos en blanco | Teléfono sin `+` solo en esa columna; contar e informar los fallidos | baja | El CSV abre sin apóstrofos y avisa si alguna celda no se pudo descifrar |
| P3-43 (**Probable**) | Campanita chica y fija | `absolute` en vez de `fixed`; `min-h-11 min-w-11` | baja | Medida en un celular: 44 px y no tapa el carnet |
| P3-46 | Estilos duplicados y borde de inputs 1,33:1 | Oscurecer `--input`; reemplazar controles nativos al tocar cada formulario | media | Borde de inputs de 3:1 o más |
| P2-09 · resto | Reautenticación exigida también en la base | Helper que exija un segundo factor reciente leyendo `amr`; las RPC `admin_*` sensibles lo llaman | alta | Llamar la RPC directo por PostgREST sin código reciente falla |
| Deuda de `docs/operacion/rotacion-claves.md` | No hay script para rotar los archivos del apto | Script que descargue, descifre y vuelva a subir los `.bin` del bucket `medical`. Hasta entonces la clave vieja del apto no se puede retirar | media | Tras rotar, ningún archivo lleva el id de la clave vieja |
| Saltos mayores | ESLint 10, `@types/node` 26, `lucide-react` 1.x | Uno por vez, cada uno con su PR. TypeScript 7 sigue prohibido | media | Suites en verde tras cada salto |

---

## 4. Optimizaciones futuras

Sin defecto actual. Se hacen cuando haya una medición que las justifique o al tocar el archivo por otro motivo.

| Código | Qué | Paso concreto | Compl. | Criterio de aceptación |
|---|---|---|---|---|
| P3-50 | zod en el bundle del navegador por el barrel de `@gymbros/core` (110.489 bytes, 31.609 gzip, medido) | `"sideEffects": false` o un export `./format` | baja | Ese chunk deja de cargarse en las 4 rutas |
| P3-51 | Cuatro pesos de fuente precargados (282.456 bytes) y falta el 600 | Peso 900 sin precarga; decidir el semibold | baja | Menos bytes precargados, medido en el build |
| P3-52 (**Probable**) | Fotos de la landing sin optimizar | `remotePatterns` y quitar `unoptimized`; probar con Storage real | baja | La foto servida pesa menos que la subida |
| P3-48 (V) | 76 de 100 RPC tipadas como `Json` | Borrar `Tables` y `Functions` sin uso; dejar escrita la decisión. No centralizar tipos ahora | baja | Sin exports muertos en `packages/db` |
| P3-54 | Duplicación y restos (helper `field` en 13 archivos, mapa `HUMAN`, detectores de tipo, `codigo-referencia` desactualizado) | Por orden de valor, al tocar cada archivo | baja | Sin regresiones |
| P3-59 | Dependencias de runtime con `^` | Opcional: fijar versiones exactas de las de seguridad | baja | El lockfile ya se respeta en CI |
| P2-26 · opcionales | Consultas en paralelo en la ficha, conteos del inicio del panel, `/buscar` | Solo después de medir | baja | Menos idas a Supabase, medido con el log |
| P3-14 · intervalo | Los 2 s del kiosco (43.200 llamadas por día por tablet es un cálculo, no una medición) | Medir en el piloto antes de proponer otro valor al dueño | baja | Decisión tomada con datos |
| RPC sin uso | `set_gym_member_email` y `update_gym_plan` no las llama nadie | El dueño decide si se eliminan (DEC-19) | baja | Eliminadas o con test |

---

## 5. Orden recomendado de implementación

Cada paso dice de qué depende y qué puede salir mal.

| # | Paso | Incluye | Depende de | Riesgo del paso |
|---|---|---|---|---|
| 1 | Activar gitleaks en el clon | P3-56 | Nada (lo hace el dueño) | Ninguno. Sin esto, el paso 2 commitea sin el control de secretos |
| 2 | Commitear lo corregido y correr el CI | §1.0 | 1; DEC-17 (`Logos/`) | Árbol grande sin commitear en una sola rama: un error al separar commits puede dejar uno que no compila. Mitigación: correr lint, typecheck y tests antes de cada commit. Si el CI falla por los cambios de P3-57, se ajusta ahí |
| 3 | `supabase db reset` local y verificación manual en navegador | §1.0 | 2 | Puede aparecer un defecto en algo que figura como **Corregido** (ninguna pantalla se vio). El reset borra los datos de demo locales |
| 4 | Migraciones de seguridad chicas | P2-13 (RPC), luego P2-12 | 2 | P2-13 borra suscripciones de push con host fuera de la lista: un navegador con un servicio no listado pierde los avisos. P2-12 toca la cola de avisos: probar con filas reales en `sending` |
| 5 | Deuda desde Postgres | P1-03 | 2 | Toca una RPC que usa la ficha y el cobro. Si cambia la firma, regenerar tipos. Riesgo de dinero: comparar el número con `search_gym_members` para el mismo socio |
| 6 | Restos de pantalla sin migración | P2-20, P2-22, P2-25, P2-26, P2-19, P3-14, P3-47 | 2 | P2-20 hace que una falla transitoria muestre la pantalla de error donde antes mostraba datos vacíos: es lo buscado, pero cambia lo que ve el socio. `global-error.tsx` no debe cambiar los 404 que esperan `e2e/03` y `e2e/04` |
| 7 | Importación | P2-05 y P2-07 en una migración | 2 | Hay que conservar exactamente el formato que consume el asistente de importación. El tope de 20 por día puede frenar a un dueño que reintenta mucho |
| 8 | Tests que faltan | P1-02 (E2E), P2-02, P2-18, P3-16 con P3-05 | 3, 4, 5 | El E2E de P1-02 puede mostrar que el arreglo no alcanza (**Probable**, nunca ejecutado). P2-18 puede mostrar que la regla del último superadmin no existe: sería un hallazgo nuevo |
| 9 | Facturación SaaS, parte 1 | P2-08 parte 1; corregir `docs/operacion/facturacion-saas.md` | 2 | Cambia una restricción única: probar que dos vigentes para el mismo período siguen fallando |
| 10 | Documentos desactualizados | P2-03 (doc 03:141), P2-22 (doc de accesibilidad), P3-60, P3-33 (doc de seguridad), P2-16 (frecuencia) | DEC-12, DEC-13 | Ninguno técnico. Si no se hace, el próximo agente toma como cierta una regla vieja |
| 11 | Reglas escritas que el código no cumple | P3-37 con P3-44, P3-33, P3-53, P3-08 | 2 | P3-37 cambia cómo funciona el buscador (deja de poder compartirse o recargarse una búsqueda por URL) |
| 12 | Decisiones del dueño | DEC-01 a DEC-19 (§6) | Nada; se puede hacer en paralelo desde el paso 1 | Sin DEC-01 (dominio) no se puede armar producción. Sin DEC-05 queda abierto un caso de pérdida de facturación alcanzable desde la interfaz |
| 13 | Lo que destraban las decisiones | P2-04, P2-06, P2-08 parte 2, P2-09, P2-11, P2-14, P2-23 (texto del apto) | 12; P2-14 parte 1 antes que parte 2 | **P2-04 es el paso más riesgoso del plan**: toca dinero y la restricción única de `invoices`. Va solo, con su migración, sus escenarios y una prueba de concurrencia |
| 14 | Preparar el repo para desplegar | P3-58, P3-62, P3-61, P3-31, P3-26, P3-41 (alerta), P3-39, workflow de deploy T55 (§7.5) | 2; DEC-01, DEC-02, DEC-15 | Un workflow con `supabase db push` mal apuntado puede migrar el proyecto equivocado. Mitigación: secretos por environment de GitHub y aprobación manual para producción |
| 15 | Staging completo | §7.3 | 4 a 9 y 14; H-01 a H-12 | Con el arreglo de P1-01, al desplegar salen de golpe los avisos acumulados en la cola: depurarla antes. Si falta `CF_ACCESS_AUD` o `CF_ACCESS_TEAM_DOMAIN`, toda la Admin responde 404 (es a propósito) |
| 16 | Validar en staging lo que no se pudo ver | §6 de la auditoría: Auth real, esquemas expuestos, Vault, cron, Storage, Cloudflare Access real, Resend y push reales, zona horaria, seed de carga, `--verify` y simulacro de restore, dispositivos | 15 | Es donde pueden aparecer hallazgos nuevos. Nada de esto está declarado seguro hoy |
| 17 | Revisión externa y legales | H-18, H-16 | 16 | Pueden pedir cambios de fondo; por eso van antes de producción y no después |
| 18 | Producción | §7.4 | 16, 17, DEC-01 | Claves de cifrado nuevas: si se pierden, los teléfonos cifrados no se recuperan (H-06). Ver el checklist |
| 19 | Mediano plazo y optimizaciones | §3 y §4 | Piloto en marcha | Bajo. Los P3 no están verificados: confirmar antes de tocar |

---

## 6. Decisiones que necesita el dueño

Ninguna está tomada salvo que se diga. Donde hay una **Recomendación**, es la opción de menor riesgo según la auditoría, no una decisión.

| Id | Decisión | Opciones y contexto | Qué destraba |
|---|---|---|---|
| DEC-01 | **Dominio exacto** | Está decidido el esquema (`admin.<dominio>` y `app.<dominio>`), no el nombre. El código usa `soporte@gymbros.app` como dirección de soporte por defecto (`apps/app/src/lib/support.ts:2`), lo que sugiere `gymbros.app`, pero no está confirmado ni consta que esté comprado. Define también `avisos@<dominio>` (H-09) y `NEXT_PUBLIC_SUPPORT_EMAIL` | H-04, H-05, H-07, H-09, H-11, H-12; todo §7 |
| DEC-02 | **Nombres de host de staging** | No está escrito. Opciones: subdominios propios (por ejemplo `app-staging.<dominio>` y `admin-staging.<dominio>`) o las URL de preview del hosting. **Recomendación**: subdominios propios. Motivo comprobado en el código: la Admin responde 404 sin un token válido de Cloudflare Access, así que una URL de preview que no pase por Cloudflare no sirve para probar la Admin; y Supabase Auth necesita una Site URL y redirects fijos | §7.3 |
| DEC-03 | **"Apto vencido" cuando nunca se cargó un apto** | Hoy el kiosco muestra "Apto vencido" también si el socio nunca cargó uno, en una pantalla que ve todo el que pasa. No existe un ajuste "este gimnasio exige apto". Opciones: (a) dejarlo (es el texto literal del plan); (b) mostrarlo solo si hubo un apto y venció; (c) texto distinto, "Apto sin cargar", como hace la ficha ("vencido o sin cargar"); (d) sumar un ajuste por gimnasio. **Recomendación**: (b) o (c), que no piden migración de datos; (d) es una función nueva | P2-23 (resto) |
| DEC-04 | **Captcha o límite propio en el login** | El cupo de login de Supabase cuenta por IP y todas las llamadas salen del servidor: cualquiera puede agotarlo para todos (**Probable**, no probado contra un hosting real). Con el SMTP por defecto son 2 emails por hora en total. Opciones, combinables: (a) límite propio con `private.rate_limit` por IP del visitante y por HMAC del email, costo cero; (b) captcha (Turnstile): suma un dominio a la CSP y fricción, y por sí solo puede no evitar que se agote el cupo (orden no verificado); (c) SMTP propio para Auth. **Recomendación**: (a) + (c) antes del piloto; (b) queda como complemento | P2-11; checklist de P3-62 |
| DEC-05 | **Qué se cobra al reanudar una pausa, reprogramarla o mover una baja** | Hoy las cuotas que anuló la pausa no vuelven: el socio entrena un período sin cuota. Opciones: se reemiten los períodos que todavía no terminaron, o no se cobran y se avisa en el formulario. Paliativo actual: cargar el monto como ajuste en otra cuota | P2-04 |
| DEC-06 | **Anular una factura SaaS que ya tiene pagos** | Opciones: bloquear; bloquear y sumar una anulación de pago SaaS; permitir con aviso | P2-08 parte 2 |
| DEC-07 | **Tope de búsquedas de socios** | Pasar de 120 por hora a 60 por minuto. Cambia un control documentado en `docs/seguridad/revision-pre-piloto.md:23` | P2-06 |
| DEC-08 | **Qué acciones de la Admin piden un código TOTP nuevo** | Hoy solo las de gimnasio (plan, prueba, precio, estado). Mínimo razonable según la auditoría: nombrar staff de plataforma y abrir un acceso de emergencia. Además: si alcanza con pedirlo en la Server Action o tiene que valer en la base (cambio mayor) | P2-09 |
| DEC-09 | **Plazo de retención de los archivos del apto** | Reemplazados o vencidos, por cuánto tiempo se guardan. Es un tema de minimización de datos de salud: conviene que lo mire el abogado (H-16) | P2-14 parte 2 |
| DEC-10 | **Monitoreo de errores** | Sentry no existe en el repo; figura en el documento de stack y en H-13. Opciones: (a) Sentry configurado sin datos personales (sin PII por defecto, filtro de cookies, formularios, query strings y consola, sin grabación de sesión, host en la CSP o túnel); (b) arrancar el piloto solo con la alerta de cola (P3-41 parte a) y `job_runs`. Los precios que citó la auditoría son de memoria: **confirmarlos con el proveedor**. Si se suma, es un tercero más con datos fuera del país y va en la política de privacidad | P3-41; H-13 |
| DEC-11 | **Textos legales** | `TERMS_VERSION` y `PRIVACY_VERSION` están vacías en los ejemplos: hay que definir los textos, sus versiones y quién los redacta (H-16: términos, privacidad, encargo de tratamiento, menores, AAIP, transferencia internacional a Supabase, Vercel, Resend y, si se suma, Sentry). La auditoría no revisó el contenido legal. **No conviene abrir el piloto sin esto** | H-16; variables de §7.2 |
| DEC-12 | **Simulacro de restore** | Frecuencia (un doc dice mensual y otro trimestral) y dónde se anota cada uno | P2-16 |
| DEC-13 | **Fecha mínima de un precio nuevo** | `set_plan_price` ya no acepta hoy ni fechas dentro de la ventana de emisión; el contrato dice "`valid_from >= hoy`". Confirmar la regla nueva o pedir la vieja | P2-03 |
| DEC-14 | **React Hook Form** | La regla escrita lo pide y el código no lo usa. **Recomendación**: actualizar la regla, no instalar la librería | P3-49 |
| DEC-15 | **Email de Cloudflare Access igual al de Supabase** | Confirmar que cada persona del equipo usa el mismo email en los dos lados, antes de que la Admin los compare | P3-26 |
| DEC-16 | **"Entrar con Google"** | Configurarlo ahora (H-05) u ocultar el botón hasta entonces. Hoy el botón está y el proveedor no | P3-35 |
| DEC-17 | **Carpeta `Logos/`** | Está sin versionar en la raíz: se versiona o se ignora | Paso 2 del orden |
| DEC-18 | **Qué ve el socio** | (a) Un socio archivado, ¿sigue viendo su historial? (P3-01). (b) Las notas de un pago y los motivos de anulación, ¿son internas del staff? Hoy el socio las puede leer (P3-02). (c) ¿Recepción puede anular pagos? Hoy sí, porque así lo dice el contrato (`03_BASE_DE_DATOS_Y_RPC.md:84`); desde P1-07 tiene el botón | P3-01, P3-02 |
| DEC-19 | **Limpiezas** | Retención de `audit_logs` (P3-17); eliminar `set_gym_member_email` y `update_gym_plan`, que nadie usa (P2-18) | §3, §4 |
| DEC-20 | **Alcance de "comandar todo" como superadmin** | Ver abajo | Lo que se elija |

### DEC-20 en detalle: "comandar todo" frente a `AGENTS.md` §2.7

**Lo que ya puede hacer hoy un superadmin** (comprobado en el código y la base local): ver y buscar todos los gimnasios, suspenderlos y reactivarlos, cambiar plan, prueba y precio especial, definir planes SaaS y sus funciones, emitir y cobrar las facturas de GymBrOS, administrar el equipo interno, ver auditoría y operación (jobs, cola de avisos), editar la landing, y abrir un acceso de emergencia de hasta 60 minutos, con motivo, auditado y con aviso a los dueños, para ver un contacto.

**Lo que no puede y hoy es regla**: leer el dinero de los socios de un gimnasio. Las funciones `admin_*` no tocan `payments`, `payment_*`, `invoices`, `invoice_*`, `invoice_balances`, `member_credits` ni `gym_plan_prices`, y hay tests que lo verifican (`supabase/tests/00_guardias.test.sql:36-42` y `tools/db/check.mjs`). La auditoría no cambió nada de esto.

**Otros límites actuales**: el acceso de emergencia de alcance `gym_detail` no habilita nada (P3-18); la Admin no opera dentro de un gimnasio (no carga socios ni cobros en nombre del dueño).

Opciones:

| Opción | Qué implica | Costo |
|---|---|---|
| A. Dejar §2.7 como está | "Comandar todo" = todo lo de arriba. El soporte sobre plata se hace con el dueño mirando su propia pantalla | Ninguno |
| B. Totales sin detalle | La Admin ve números agregados por gimnasio (por ejemplo cantidad de cuotas emitidas o de cobros registrados), sin montos por socio ni nombres | Hay que reescribir §2.7 con precisión y ajustar sus tests. Media |
| C. Acceso de emergencia con alcance de dinero | Lectura del dinero de un gimnasio puntual, con tope de tiempo, motivo, auditoría y aviso al dueño, usando el mecanismo que ya existe | Cambia §2.7 y sus tests, suma RPC nuevas y hay que reflejarlo en términos y privacidad (H-16). Alta |
| D. Lectura libre | El superadmin lee el dinero de cualquier gimnasio sin pedir acceso | Rompe la promesa "GymBrOS no ve tu plata" que sostiene el producto. Alta, y con costo legal y comercial |

**Recomendación**: A para el piloto; si el soporte lo pide de verdad, C. No D. Cualquiera que no sea A es un cambio de una regla de seguridad no negociable y, por `AGENTS.md` §5, necesita la decisión escrita del dueño antes de tocar código.

---

## 7. Puesta en marcha de ambientes

Lo que pidió el dueño: `admin.<dominio>` para el superadmin (GymBrOS Admin) y `app.<dominio>` para gimnasios y socios (GymBrOS App). Staging ya está creado (proyecto Supabase `gymbros-staging`). Producción todavía no existe.

**Aviso de alcance:** la auditoría no pudo ver nada de staging, del hosting, de Cloudflare ni de GitHub. Esta sección es un checklist armado con el repo, `docs/implementacion-v1/07_TAREAS_HUMANAS.md` y `docs/operacion/`. No afirma que algo ya esté configurado.

### 7.1 Una sola base con RLS (decisión tomada)

1. Alcanza porque el aislamiento está en la base y no en la app: RLS en las 42 tablas, los clientes solo leen, toda escritura pasa por una RPC que valida rol y MFA, y claves foráneas compuestas `(gym_id, id)`. La auditoría no encontró ninguna fuga entre gimnasios (contra la base local; staging no se vio).
2. Los datos sensibles van además cifrados por campo: una copia de la base sin las claves no entrega teléfonos, emails ni aptos.
3. Una base por gimnasio multiplicaría migraciones, backups, jobs y costos por cada cliente, y la Admin dejaría de poder ver todos los gimnasios con una sola consulta, sin sumar una protección que hoy falte.
4. Reconsiderarla si: un cliente exige por contrato aislamiento físico o residencia de datos propia; un gimnasio grande degrada a los demás (medir antes con el seed de carga); un test de acceso cruzado falla y no se puede explicar; o se necesita restaurar un solo gimnasio desde backup con frecuencia (hoy un restore es de toda la base).

Lo que sostiene esta decisión y por eso no se puede relajar: los tests de aislamiento (P2-02 los completa), `call private.apply_grants()` al final de cada migración, y que la API exponga solo `public` y `graphql_public` (ver 7.3, paso 4).

### 7.2 Variables por ambiente

Tomadas de `apps/app/.env.example` y `apps/admin/.env.example`. Las de servidor se cargan como Sensitive, con **valores distintos en staging y en producción**. Nunca se escriben en el repo.

**GymBrOS App (`apps/app`)**

| Variable | Tipo | Staging | Producción | Nota |
|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | cliente | URL de `gymbros-staging` | URL de `gymbros-prod` | |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | cliente | `sb_publishable_…` de staging | la de producción | No usar las claves `anon` (`AGENTS.md` §6) |
| `SUPABASE_SECRET_KEY` | servidor | `sb_secret_…` de staging | la de producción | Salta el RLS. Solo la usa el worker de avisos |
| `NEXT_PUBLIC_APP_URL` | cliente | host de staging (DEC-02) | `https://app.<dominio>` | Tiene que coincidir con la Site URL de Auth y con `app_url` de Vault |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | cliente | a definir | a definir (DEC-01) | Si falta, el código usa `soporte@gymbros.app` |
| `FIELD_ENC_KEYS` | servidor | clave propia de staging | clave propia de producción | JSON `{"id":"<32 bytes base64>"}`. **Recomendación**: ids distintos por ambiente, así una clave cruzada falla con "clave desconocida" en vez de descifrar basura |
| `FIELD_ENC_ACTIVE_KEY` | servidor | id de la clave de staging | id de la de producción | |
| `BLIND_INDEX_KEY` | servidor | propia | propia | Distinta de las anteriores. Cambiarla después invalida las búsquedas por teléfono |
| `TERMS_VERSION`, `PRIVACY_VERSION` | servidor | versión de prueba | versión real (DEC-11) | Se guarda qué versión aceptó cada persona |
| `CRON_SECRET` | servidor | propio, 48+ caracteres | propio | El mismo valor va en Vault como `cron_secret` del mismo ambiente |
| `RESEND_API_KEY` | servidor | clave de staging | clave de producción | Sin ella los avisos quedan `skipped` |
| `EMAIL_FROM` | servidor | remitente de prueba | `GymBrOS <avisos@<dominio>>` | Sin validar hoy (P3-39) |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | cliente / servidor | par propio | par propio | H-08 |
| `VAPID_SUBJECT` | servidor | `mailto:` de soporte | `mailto:soporte@<dominio>` | |

**GymBrOS Admin (`apps/admin`)**

| Variable | Tipo | Staging | Producción | Nota |
|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | cliente | las de staging | las de producción | |
| `CF_ACCESS_TEAM_DOMAIN` | servidor | `https://<equipo>.cloudflareaccess.com` | igual | **Si falta, toda la Admin responde 404** (a propósito, desde P3-27) |
| `CF_ACCESS_AUD` | servidor | AUD de la aplicación de Access de staging | AUD de la de producción | Cada aplicación de Access tiene su AUD. Si falta, 404 |
| `FIELD_ENC_KEYS`, `FIELD_ENC_ACTIVE_KEY`, `BLIND_INDEX_KEY` | servidor | las mismas que la App de staging | las mismas que la App de producción | Para buscar por teléfono, notas de soporte y acceso de emergencia |
| `ADMIN_DEV_BYPASS_ACCESS` | servidor | **no cargar** | **no cargar** | Solo en localhost |
| `SUPABASE_SECRET_KEY` | servidor | **no cargar** | **no cargar** | La Admin no la usa (P3-30) |

Diferencias con `02_ARQUITECTURA_Y_STACK.md` §4 que conviene conocer: ese documento lista `NEXT_PUBLIC_ADMIN_URL` y `SENTRY_DSN` / `SENTRY_AUTH_TOKEN`; ningún archivo del código las lee hoy y por eso no están en los ejemplos.

### 7.3 Checklist de staging (lo hace el dueño, salvo donde dice "repo")

El proyecto Supabase ya existe. Como no se pudo ver, cada paso es "hacer o confirmar".

| # | Paso | Referencia | Compl. | Criterio de aceptación |
|---|---|---|---|---|
| 1 | GitHub: `main` protegida (PR obligatorio y CI en verde), secret scanning, push protection y Dependabot | H-01 | baja | Un push directo a `main` es rechazado |
| 2 | Decidir los hosts de staging y el dominio | DEC-01, DEC-02 | baja | Están escritos |
| 3 | Supabase staging: extensiones `pg_cron` y `pg_net` activas | H-07 | baja | Figuran activas en Database → Extensions |
| 4 | Supabase staging: confirmar que la API expone solo `public` y `graphql_public` (no `private`) | P2-01; no verificado en la auditoría | baja | La lista de esquemas expuestos no incluye `private` |
| 5 | Aplicar migraciones: `supabase db push` contra staging. Incluye `20261116000001_arreglos_auditoria_integral.sql`, que todavía no se aplicó ahí. Una vez aplicada, ya no se edita. Los planes SaaS vienen de `supabase/seed.sql`: la auditoría no comprobó si `db push` lo carga; verificarlo o cargarlo aparte | `AGENTS.md` §3 | media | `supabase migration list` muestra todas aplicadas; `/planes` de la Admin lista los planes |
| 6 | Vault: `app_url` (el host de la App de staging) y `cron_secret` | H-07 | baja | `select name from vault.decrypted_secrets` muestra los dos nombres |
| 7 | Claves de cifrado de staging, distintas de las de producción, guardadas en el gestor de contraseñas | H-06 | baja | Están en el gestor y no en ningún archivo del repo |
| 8 | Claves VAPID y cuenta de Resend con el dominio verificado (SPF, DKIM, DMARC) | H-08, H-09; DEC-01 | media | Resend marca el dominio como verificado |
| 9 | Auth de staging: Site URL, redirects `…/auth/callback**` y `…/auth/confirm**`, contraseña de 10+, MFA TOTP, plantillas de email iguales a `supabase/templates/`, protección de contraseñas filtradas si el plan lo permite. Sumar lo de DEC-04 (SMTP propio, límites) y `secure_password_change` | H-04; P3-62 | media | El checklist de P3-62 queda tildado contra el dashboard |
| 10 | Google OAuth, o dejar el botón oculto | H-05; DEC-16 | baja | El botón anda o no aparece |
| 11 | Hosting: dos proyectos, `gymbros-app` (Root Directory `apps/app`) y `gymbros-admin` (`apps/admin`), región de funciones `gru1`, variables de §7.2 del ambiente de staging, Deployment Protection en la Admin | H-10 | media | Los dos builds pasan; ninguna variable de producción cargada en staging |
| 12 | DNS en Cloudflare: host de la App al proyecto de la App; host de la Admin al proyecto de la Admin **con el proxy de Cloudflare activado** | H-11 | baja | Los dos hosts resuelven con HTTPS |
| 13 | Cloudflare Access para el host de la Admin: aplicación self-hosted, política Allow solo para los emails del equipo, con MFA del proveedor de identidad. Copiar team domain y AUD a las variables de la Admin | H-12 | media | Sin pasar por Access la Admin responde 404; con un email fuera de la política Access no deja pasar |
| 14 | Confirmar que la URL directa del hosting de la Admin no queda abierta. El proxy de la Admin deja pasar `_next/static` sin token, así que por esa URL se puede bajar el JavaScript de la Admin (no datos) | No verificado en la auditoría | baja | La URL `*.vercel.app` de la Admin pide autenticación del hosting o no responde |
| 15 | Depurar la cola de avisos antes del primer deploy con el arreglo de P1-01 | P1-01 | baja | No quedan `notification_deliveries` viejos en `pending` que no se quieran enviar |
| 16 | Primer superadmin: registrarse en la App, activar MFA y el `insert` en `platform_staff` | H-14; `docs/operacion/alta-de-equipo.md` | baja | El dueño entra a la Admin de staging |
| 17 | Prueba de humo: `POST /api/internal/deliveries` sin cabecera (401) y con el secreto (200); esperar un minuto y ver en `/operacion` que el job de avisos corre; un aviso real por email y por push | P1-01 | baja | Llega un email y un push de prueba; `job_runs` muestra corridas |
| 18 | Validar lo que la auditoría no pudo ver: fecha y hora en hora de Argentina (P2-25), recuperación de contraseña con MFA (P1-02), aislamiento con dos gimnasios de prueba, kiosco, PWA en dispositivos | §6 de la auditoría | media | Cada punto anotado como visto, con fecha |
| 19 | Seed de carga y medición | T54 | media | Los tiempos de `docs/rendimiento/seed-carga.md` validados |
| 20 | Simulacro de restore con `--verify` sobre un proyecto de prueba | `docs/operacion/backup-y-restore.md`; P2-16 | media | "Verificados: N" mayor que 0; el paso 5 del runbook hecho a mano; anotado |
| 21 | Revisión de seguridad externa | H-18 | alta | Informe recibido y hallazgos cargados |

Cuidado con la máquina de desarrollo: el CLI de Supabase está enlazado a `gymbros-staging`. Los comandos sin `--linked` ni `--remote` van al stack local, pero un `supabase db push` manual va contra staging. Preferir que lo haga el CI (7.5).

### 7.4 Checklist de producción (por crear)

No empezar hasta que staging pase los pasos 17 a 21 y estén DEC-01 y DEC-11.

| # | Paso | Referencia | Compl. | Criterio de aceptación |
|---|---|---|---|---|
| 1 | Crear el proyecto Supabase `gymbros-prod`, región South America (São Paulo). Guardar la contraseña de la base en el gestor | H-03 | baja | El proyecto existe; nadie tiene la contraseña fuera del gestor |
| 2 | Elegir el plan de Supabase mirando qué incluye: backups diarios, PITR y respaldo de Storage. `docs/operacion/backup-y-restore.md` avisa que los archivos del apto solo vuelven si el plan respalda Storage. La auditoría no verificó qué plan hay ni qué cubre | Runbook de backup | baja | Queda escrito qué respalda el plan contratado y qué no |
| 3 | Extensiones `pg_cron` y `pg_net`; esquemas expuestos solo `public` y `graphql_public` | H-07; P2-01 | baja | Igual que staging |
| 4 | Migraciones: `supabase db push` contra producción, las mismas que ya corrieron en staging, sin editar ninguna. Cargar los planes SaaS | `AGENTS.md` §3 | media | `supabase migration list` igual a staging |
| 5 | Vault: `app_url = https://app.<dominio>` y un `cron_secret` nuevo (no el de staging) | H-07 | baja | Los dos secretos existen |
| 6 | Claves de cifrado nuevas, con ids distintos a los de staging. Guardarlas en el gestor de contraseñas **antes** de cargar el primer dato: si se pierden, los teléfonos, emails y aptos cifrados no se recuperan, y el backup de la base no las incluye | H-06 | baja | Dos personas del equipo pueden recuperarlas del gestor |
| 7 | Claves VAPID nuevas; clave de Resend de producción; remitente `avisos@<dominio>`; aceptar el DPA de Resend | H-08, H-09 | baja | Un email de prueba llega con SPF y DKIM en verde |
| 8 | Auth de producción con el mismo checklist de P3-62: Site URL `https://app.<dominio>`, redirects, MFA, plantillas, SMTP propio y límites según DEC-04 | H-04 | media | Checklist tildado para producción |
| 9 | Google OAuth con el origen de producción, o botón oculto | H-05 | baja | Igual que staging |
| 10 | Hosting: ambiente de producción en los dos proyectos con las variables de §7.2. Revisar una por una que ninguna sea la de staging | H-10 | media | Ninguna variable repite valor entre ambientes, salvo `CF_ACCESS_TEAM_DOMAIN` |
| 11 | DNS: `app.<dominio>` a la App y `admin.<dominio>` a la Admin con el proxy de Cloudflare activado | H-11 | baja | Los dos hosts con HTTPS |
| 12 | Cloudflare Access para `admin.<dominio>` (aplicación propia, con su AUD); URL directa del hosting cerrada | H-12 | media | Igual que staging, pasos 13 y 14 |
| 13 | Primer superadmin de producción, con MFA. Dejar un segundo superadmin: tiene que haber siempre uno activo | H-14; `alta-de-equipo.md` | baja | Dos superadmins activos |
| 14 | Textos legales publicados y `TERMS_VERSION` / `PRIVACY_VERSION` con la versión real | H-16; DEC-11 | media | El alta de un usuario guarda la versión aceptada |
| 15 | Monitoreo según DEC-10: como mínimo la alerta de la cola de avisos | P3-41 | media | Una falla del worker se nota sin entrar a mirar |
| 16 | Prueba de humo en producción: worker (401 y 200), un aviso real, login, alta de un gimnasio de prueba y su baja | P1-01 | baja | Todo pasa; el gimnasio de prueba queda dado de baja |
| 17 | Primer simulacro de restore sobre un backup real de producción, con `--verify` y el paso manual | Runbook de backup | media | Anotado con fecha, duración y quién lo hizo |
| 18 | Cargar los planes y límites definitivos y los gimnasios piloto | H-15, H-19 | baja | Desde la Admin |

### 7.5 Qué falta en el repo

| Qué | Detalle | Compl. | Criterio de aceptación |
|---|---|---|---|
| Workflow de deploy (T55) | No existe: en `.github/workflows/` solo está `ci.yml`. Lo que pide el plan: en `main`, `supabase db push` contra staging con `SUPABASE_ACCESS_TOKEN` y `SUPABASE_DB_PASSWORD` como secretos de GitHub, deploy del hosting y una prueba de humo automática (login de un usuario de prueba y una RPC de lectura). Con el mismo endurecimiento que se le dio al CI: permisos mínimos, timeouts y acciones de terceros por SHA | media | Un merge a `main` deja staging migrado y desplegado, y la prueba de humo en verde; si la migración falla, no se despliega |
| `supabase db push` a producción desde CI | No está definido en T55 (habla solo de staging). **Recomendación**: un job aparte, disparado a mano o por tag, con un environment de GitHub que tenga sus propios secretos y aprobación obligatoria, y que corra solo si staging ya tiene esas mismas migraciones | media | Nadie migra producción desde su máquina; cada migración de producción tiene un aprobador y queda en el historial de Actions |
| Definición del hosting | No hay `vercel.json`. Root Directory y región se configuran en el panel (H-10); el worker ya declara `maxDuration = 60` en el código. No hace falta el archivo salvo que se quiera versionar esa configuración | baja | La región de funciones es `gru1` en los dos proyectos |
| `turbo.json` sin variables | P3-58 (**Potencial**) | baja | Ver §2.2 |
| Checklist de Auth de producción | P3-62 | baja | Ver §2.2 |
| Rotación de las otras claves | `docs/operacion/rotacion-claves.md` solo cubre las de cifrado (P3-60) | baja | Ver §2.2 |
| Alerta de la cola de avisos | P3-41 parte a | media | Ver §2.2 |
| Usuario de prueba para el humo | La prueba de humo de T55 necesita un usuario sin MFA (un socio) y sus credenciales como secretos de GitHub del ambiente de staging, nunca en el repo | baja | El humo corre sin credenciales en el código |

---

## 8. Lo que este plan no cubre

- Los 53 P3 originales no están verificados: los pasos de §2 a §4 que salen de ellos son punto de partida, no diagnóstico confirmado.
- Los precios de proveedores citados por la auditoría (Resend, Sentry) son de memoria y hay que confirmarlos.
- El contenido de los textos legales, la facturación fiscal y la licencia del template (H-16, H-17) no se revisaron.
- Nada de staging, del hosting, de Cloudflare ni de GitHub se pudo ver: los checklists de §7 dicen qué hacer o confirmar, no qué está hecho.
