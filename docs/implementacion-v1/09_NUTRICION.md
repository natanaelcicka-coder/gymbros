# 09 · Nutrición para el plan Max (T64–T69)

> Pedido del dueño de producto del 12/11/2026. Va **después del lanzamiento de la v1**: no se empieza hasta que la v1 esté en producción.
> Referencia visual: el kit de Figma "NutriFit" (solo como inspiración; antes de copiar cualquier parte, el dueño confirma que la licencia permite usarlo en un SaaS pago, igual que H-17).
> Rigen `AGENTS.md` y el resto del paquete: escrituras solo por RPC, `security definer` + `search_path = ''`,
> `assert_gym_role`, `assert_gym_writable`, `private.fail`, `private.audit`, `rate_limit` y `apply_grants()`.
> Una migración por tarea; ninguna edita una migración anterior.

## Decisiones ya tomadas

| Tema | Decisión |
|---|---|
| Plan de GymBrOS | Función `nutrition`, **solo en el plan Max**. Se prende y se apaga desde la Admin como las demás (`saas_plan_features`). |
| Qué socios la tienen | **Los que el gimnasio elija**, uno por uno. Si el gimnasio la cobra aparte, la cobra por su cuenta: GymBrOS no procesa ese pago. |
| Quién arma el plan de comidas | **El nutricionista del gimnasio**, con un **rol nuevo de staff: Nutricionista**. La app **no** calcula ni sugiere dietas. |
| Qué ve el socio | Su plan de comidas, sus metas del día, su registro de agua y peso, el recetario del gimnasio y sus recordatorios. |
| Fuera de alcance | Escáner de comida, registro automático con IA, base de alimentos para contar calorías, dietas generadas por la app, suscripción del socio dentro de la app (Basic/Pro/Premium del Figma) y Chart.js. |
| Si el gimnasio deja el plan Max | Las pantallas de Nutrición se ocultan y las RPC de carga devuelven `FEATURE_NOT_IN_PLAN`. **Los datos no se borran**: si vuelve a Max, reaparecen. El socio **siempre** puede retirar el consentimiento y borrar lo suyo (ver T65). |

### Quién hace qué

| Acción | Dueño | Recepción | Entrenador | Nutricionista | Socio |
|---|---|---|---|---|---|
| Activar o quitar Nutrición a un socio | ✔ | — | — | ✔ | — |
| Cargar y editar el plan de comidas | ✔ | — | — | ✔ | — |
| Ver plan, peso y agua de un socio | ✔ | — | — | ✔ | solo lo suyo |
| Cargar y editar recetas | ✔ | — | — | ✔ | — |
| Ver recetas | ✔ | — | — | ✔ | ✔ (si tiene acceso) |
| Registrar su agua y su peso | — | — | — | — | ✔ |
| Saber qué socios usan Nutrición | ✔ | — | — | ✔ | — |
| Ver cobros, deudas, teléfonos, apto, check-ins, reportes o equipo | (como hoy) | (como hoy) | (como hoy) | **nunca** | — |

> El dueño también puede cargar planes porque un mismo usuario tiene **un solo rol por gimnasio**: si el dueño es el nutricionista, no tendría otra forma de hacerlo.

**"Socio con acceso"** quiere decir las cuatro cosas juntas: el gimnasio está en un plan con `nutrition`, el gimnasio le activó Nutrición, la ficha está `active` y tiene cuenta (`user_id` no nulo), y **esa misma persona** dio el consentimiento. Lo resuelve un solo lugar: `private.has_nutrition_access(p_gym_id, p_gym_member_id) returns boolean` y su versión que falla, `private.assert_nutrition_access(...)`.

### Datos de salud (no negociable)

El peso, el plan de comidas y las notas del nutricionista son **datos de salud** (datos sensibles de la Ley 25.326). Que una persona "hace tratamiento nutricional" también lo es.

- **Cifrados por campo** con `@gymbros/crypto`, siguiendo el patrón del repo: columnas `*_encrypted text check (x like 'v1:%')`, como `phone_encrypted`. Se suman dos propósitos a `Purpose` en `packages/crypto/src/index.ts`: `'nutrition_plan'` (título, notas y comidas) y `'body_weight'` (peso), con su test. Se cifra y se descifra **solo en el servidor**. El agua (ml) no es dato de salud y va en claro.
- La base solo ve el cifrado, así que el largo en claro (2000 caracteres por comida) y el rango del peso (20–400 kg, un decimal) se validan con Zod en el Server Action. La RPC valida el **formato** (`^v1:[a-z0-9]{1,16}:[A-Za-z0-9_-]+:[A-Za-z0-9_-]*:[A-Za-z0-9_-]+$`) y un **largo máximo del cifrado** (`char_length <= 12000` para textos, `<= 200` para el peso; alcanza para 2000 caracteres con tildes o emojis). Comentario en la RPC: `-- atajo: el rango y el largo en claro solo se validan en el servidor, porque la base ve el cifrado`.
- Quien descifra atrapa la falla **fila por fila** y muestra "No pudimos leer este registro", sin romper la pantalla.
- **Consentimiento expreso** del socio antes de usar Nutrición por primera vez, con este texto: "El nutricionista y el dueño de {gimnasio} van a ver tu plan de comidas, tu peso y tu registro de agua. Recepción y entrenadores no los ven. Podés dejar de usarlo cuando quieras desde tu perfil, y en ese momento se borran tus registros de peso y agua." Se guardan la fecha, la persona (`consent_user_id`) y la versión del texto (`consent_version`). Queda auditado.
- **Nunca** en emails, logs, Sentry, analytics, URLs, exportaciones CSV ni reportes. Los avisos de Nutrición van **solo a la app y por push**, y el push siempre dice "Tenés un aviso nuevo" (ver T65).
- **La Admin no lee nutrición**: se amplía la guardia 8 en `supabase/tests/00_guardias.test.sql` **y** su copia en `tools/db/check.mjs` (~línea 770) con `public\.(nutrition_\w+|member_weight_logs|member_water_logs)\M`. Si se agrega un assert, subir `plan(n)`. El acceso de emergencia de la Admin tampoco la muestra.
- El sitio no guarda en el caché del service worker ninguna pantalla ni respuesta de Nutrición.
- Agregar en `/legal/privacidad` (`apps/app/src/app/(public)/legal/privacidad/page.tsx`): qué se guarda, quién lo ve, que es opcional y cómo se borra. (`docs/SEGURIDAD_Y_DATOS.md` no está en el repo: si el dueño lo tiene aparte, lo actualiza él.)

### Tablas nuevas: reglas comunes

- Todas llevan `gym_id uuid not null`, RLS activada, y la clave foránea **compuesta** `foreign key (gym_id, gym_member_id) references public.gym_members (gym_id, id)`, como el resto del repo. Las tablas hijas de un plan usan `foreign key (gym_id, plan_id) references public.nutrition_plans (gym_id, id)` (con `unique (gym_id, id)` en `nutrition_plans`).
- Lectura por RLS: el propio socio (`private.owns_gym_member`) o `private.has_gym_role(gym_id, array['owner','nutritionist'])`. **Nunca** `private.is_gym_staff`.
- Auditoría en `public.audit_logs` **sin el contenido**.

---

## T64 · Rol Nutricionista

El riesgo de esta tarea es que el rol nuevo **vea de más**. Hoy varias pantallas bloquean con una lista de **prohibidos** (`gym.role === 'trainer'` → `notFound()`): un rol nuevo pasaría ese control y vería cobros y morosos. Por eso, antes de sumar el rol, se pasan a una lista de **permitidos**.

**Base**
- Nueva migración que cambia los `check (role in (...))` de `gym_staff` y de las invitaciones de staff (`identidad_gimnasios.sql:109` y `:123`) para sumar `'nutritionist'` (`drop constraint` + `add constraint`; no se edita la migración vieja).
- Las RPC del equipo que validan el rol (`rpc_equipo.sql:17`, `:131` y su versión vigente en `arreglos_auditoria_integral.sql:318`) aceptan `'nutritionist'`.
- **`private.is_gym_staff` NO cambia**: se usa en RLS de tablas con dinero y datos personales. El nutricionista solo entra donde se lo nombra explícitamente.
- **Ninguna** `assert_gym_role` / `has_gym_role` / política RLS existente suma `'nutritionist'`, salvo estas tres:
  - `private.can_view_avatar` y `gym_member_avatars` (`foto_de_perfil.sql:14` y `:57`, nueva migración con `create or replace`): el nutricionista ve la foto **solo** de socios con acceso a Nutrición.
  - `my_workspaces`: tiene que listar el gimnasio para el nutricionista con su rol (verificalo; si no lo hace, que lo haga sin sumar datos).
- `get_gym_member` (versión vigente en `pulidos_pre_piloto.sql`) y `search_gym_members` (versión vigente en `plan_de_mejoras_rpc.sql`) **no** suman `'nutritionist'`: así ya devuelven `FORBIDDEN`. Ojo: las dos deciden "entrenador" por descarte (`not has_gym_role(owner, reception)`), así que sumarle el rol le daría la vista del entrenador.
- `my_gym_access` tampoco lo suma (devuelve datos del plan). Para el nutricionista hay una RPC propia, `my_nutrition_workspace(p_gym_id)`, que devuelve solo `writable` y `has_nutrition` (`gym_has_feature`).
- `search_members_for_nutrition(p_gym_id, p_query)`: dueño o nutricionista, plan con `nutrition`, `rate_limit` 60 por hora, consulta de 2 a 40 caracteres (escapar `%` y `_`), como mucho 20 socios `active` con cuenta. Devuelve solo `id`, nombre, número de socio, foto y si tiene Nutrición activa. Sin teléfono, email, deuda, cuotas ni apto. Sirve para que el nutricionista encuentre a quién activar.
- El conteo de staff por rol de la Admin (`plan_de_mejoras_rpc.sql:299`) suma `nutritionist`.

**App**
- `staff.ts` (los dos `z.enum`) y `staff-forms.tsx`: opción **"Nutricionista"**. `ROLE_LABEL` en `panel/[slug]/layout.tsx` suma `nutritionist: 'Nutricionista'`. En la Admin, `gimnasios/[id]/page.tsx` suma el tipo y la fila "Nutricionistas".
- **Cambiar a lista de permitidos** cada lugar que hoy prohíbe por rol: `cobros/registrar`, `en-riesgo`, `morosos`, `socios/importar`, `solicitudes` y `server/actions/member-search.ts:28`. Buscá todos con `grep "role ==="` y `grep "viewer_role"`: ninguno puede quedar como lista de prohibidos.
- `getGymWritable` (`server/workspaces.ts`) hoy trata un error como "se puede escribir" (`writable !== false`): que un error cuente como **no** escribible. Para el nutricionista, el panel usa `my_nutrition_workspace`.
- Menú del panel para el nutricionista: solo **Nutrición**. `/panel/[slug]` (Inicio, que es el "Primeros pasos" del dueño) lo redirige a `/panel/[slug]/nutricion`.

**Terminado cuando**
- Un nutricionista no puede abrir ninguna pantalla ni llamar ninguna RPC de cobros, deudas, socios, apto, reportes, exportaciones, solicitudes, check-in ni equipo (escenarios en `check.mjs` y en `01_aislamiento.test.sql`).
- El nutricionista ve la foto de un socio con Nutrición y no la de uno sin Nutrición (`03_storage.test.sql`).
- No hay ningún `role === '<rol>'` usado para **prohibir** en `apps/app/src` (test o regla de lint).
- Sin sesión `aal2`, el nutricionista no ve nada (lo garantiza `has_gym_role`; escenario igual).

## T65 · Función del plan Max, acceso por socio y consentimiento

**Función del plan** (en tres lugares, si falta uno se rompe):
- `nutrition` en `FEATURES` de `apps/admin/src/lib/plan-features.ts`.
- La migración de T65 redefine `public.admin_set_plan_feature` (copiada entera de `20261111000019_rpc_admin_planes.sql`) para sumar `'nutrition'` a su lista fija. Sin esto, guardar las funciones de **cualquier** plan desde `/planes` en la Admin falla, porque recorre todo `FEATURES`.
- La misma migración inserta `('max','nutrition',true)`, `('free','nutrition',false)`, `('estandar','nutrition',false)` y `('plus','nutrition',false)` en `saas_plan_features` con `on conflict (plan_code, feature) do nothing`. El seed solo corre en local; sin esto, en staging y producción ningún gimnasio Max la tendría. Sumarlas también a `supabase/seed.sql`.

**Base**
- **No se agregan columnas a `gym_members`**: su RLS la lee todo el staff (`is_gym_staff`), y recepción y entrenador verían quién usa Nutrición. Tabla nueva `nutrition_members (gym_id, gym_member_id, enabled boolean not null default false, consent_at timestamptz, consent_user_id uuid, consent_version smallint, updated_at, primary key (gym_id, gym_member_id))`, con las reglas comunes.
- `set_member_nutrition(p_gym_id, p_gym_member_id, p_enabled)`: dueño o nutricionista, `gym_has_feature(p_gym_id, 'nutrition')` o `FEATURE_NOT_IN_PLAN`, `assert_gym_writable`, la ficha pertenece al gimnasio, está `active` y tiene cuenta. Auditado. Al activar, aviso `nutrition_enabled.v1`. **Apagar no borra nada ni toca el consentimiento**: oculta todo y frena los recordatorios.
- `give_my_nutrition_consent(p_gym_id, p_version)`: solo el propio socio, guarda fecha, `consent_user_id = auth.uid()` y versión.
- `withdraw_my_nutrition_consent(p_gym_id)` y `delete_my_log(...)`: solo exigen que el socio sea dueño de sus datos. **No** usan `assert_nutrition_access`, ni miran el plan ni `assert_gym_writable`: funcionan aunque el gimnasio esté en Plus o suspendido. Retirar pone el consentimiento en null y, en la misma transacción, borra el peso, el agua y los recordatorios de ese gimnasio. El plan y las notas quedan ocultos para todos hasta que el socio vuelva a dar el consentimiento.
- **El consentimiento es de la persona, no de la ficha.** `has_nutrition_access` exige `consent_user_id = gym_members.user_id`. Un trigger en `gym_members` (`after update of user_id`, cuando cambia o pasa a null) borra el peso, el agua, el plan, las comidas, los recordatorios y la fila de `nutrition_members` de esa ficha, y deja un audit sin contenido. Cubre las dos salidas: el usuario de auth se borra (`on delete set null`) o la ficha se vincula a otra cuenta (`resolve_join_request`). No hay flujo de "borrar mi cuenta" en el repo: este trigger es lo que cumple la promesa.

**Avisos**
- Los avisos de Nutrición se encolan con el helper que ya existe, `private.notify_user(user_id, gym_id, template, payload, dedupe, array['in_app','push'])`. **Nunca** por email (`notify_member` siempre agrega email, por eso no se usa). El payload lleva solo `gym_name` (y `slot` en el recordatorio).
- Registrar las plantillas en `packages/core/src/notifications/index.ts` (lo exige `index.test.ts`) y sus títulos en `TITLES` de `apps/app/src/app/(athlete)/avisos/page.tsx`: `nutrition_enabled.v1` "Tenés Nutrición en {gimnasio}", `nutrition_plan_updated.v1` "Tu nutricionista actualizó tu plan", `meal_reminder.v1` "Recordatorio de comida".

**Pantallas**
- Ficha del socio (dueño) y `/panel/[slug]/nutricion` (dueño y nutricionista): interruptor **"Nutrición"**, con el texto "Si cobrás este servicio aparte, registralo como siempre en Cobros" (solo para el dueño). En la lista de Nutrición, botón **"Sumar socio"** que usa `search_members_for_nutrition`.
- Socio: en `/g/[slug]`, si tiene Nutrición activa, una tarjeta **"Nutrición"** debajo del carnet que lleva a `/g/[slug]/nutricion`. Si no la tiene, no se muestra nada. La primera vez, la pantalla de consentimiento. En `/perfil`, "Dejar de usar Nutrición en {gimnasio}", visible siempre que haya consentimiento dado, **sin importar el plan**.
- Sumar a la tabla de rutas de `05_PANTALLAS_Y_FLUJOS.md`: `/g/[slug]/nutricion` y `/recetas` (deportista con acceso), `/panel/[slug]/nutricion`, `/[id]` y `/recetas` (dueño y nutricionista), y el rol Nutricionista.

**Terminado cuando**
- Un gimnasio Plus no puede activar Nutrición (`FEATURE_NOT_IN_PLAN`), ni siquiera llamando a la RPC directo. Desde la Admin se apaga y se prende `nutrition` en Max sin error.
- Recepción y entrenador leen 0 filas de `nutrition_members` (escenario).
- Sin consentimiento, ni el socio ni el staff ven registros (escenario).
- Pasar un gimnasio de Max a Plus oculta todo y no borra nada; volver a Max lo muestra igual. En Plus, el socio igual puede retirar el consentimiento y se borran su peso y su agua.
- Se borra la cuenta del socio y no queda nada de nutrición. La ficha se vincula a otra cuenta, que no ve nada y tiene que dar el consentimiento de nuevo (escenarios en `check.mjs`).
- Ningún aviso de Nutrición genera una entrega con `channel = 'email'` (test).

## T66 · Plan de comidas y metas del día

**Base**
- `nutrition_plans (id, gym_id, gym_member_id, title_encrypted, notes_encrypted, kcal_target integer, protein_g integer, carbs_g integer, fat_g integer, updated_by, updated_at)`: **un plan vigente por socio** (`unique (gym_id, gym_member_id)`). Las metas son opcionales y con rangos (`kcal_target between 500 and 10000`, gramos `between 0 and 1000`).
- `nutrition_plan_meals (id, gym_id, plan_id, slot text check (slot in ('breakfast','mid_morning','lunch','snack','dinner','other')), position smallint, content_encrypted text)`.
- `save_nutrition_plan(p_gym_id, p_gym_member_id, p_plan jsonb)`: dueño o nutricionista, `assert_nutrition_access`, `assert_gym_writable`, reemplaza el plan completo en una transacción con `for update` sobre el plan, como mucho 12 comidas, auditado sin el contenido. El cifrado se hace en el Server Action antes de llamar a la RPC.
- `get_nutrition_plan(p_gym_id, p_gym_member_id)`: el propio socio, o dueño/nutricionista de ese gimnasio, con `has_nutrition_access`. El descifrado es en el servidor.
- Al guardar, aviso `nutrition_plan_updated.v1` (sin contenido).

**Pantallas**
- Staff: `/panel/[slug]/nutricion` (lista de socios con Nutrición: foto, nombre, `#0184`, fecha del último cambio del plan) y `/panel/[slug]/nutricion/[id]` (editor del plan por comida, metas del día y notas).
- Socio: `/g/[slug]/nutricion` con las comidas del día en tarjetas (al estilo "Nutrition Card" del Figma) y las metas (kcal y macros) con número + texto, nunca solo color.
- Formulario con React Hook Form + un esquema Zod en `packages/core`.

**Terminado cuando**
- Un nutricionista de otro gimnasio no puede leer ni escribir el plan (escenario).
- En la base, el contenido del plan es ilegible, y no aparece en `public.audit_logs` ni en el payload de los avisos (test).
- Un texto de 2001 caracteres o 13 comidas se rechazan (test del esquema Zod y de la RPC).
- Un cifrado mal formado cargado llamando a la RPC directo se rechaza, y si igual hubiera uno, la pantalla no se cae.

## T67 · Registro de agua y peso

**Base**
- `member_water_logs (id, gym_id, gym_member_id, logged_on date, ml integer check (ml between 1 and 3000), created_at)`.
- `member_weight_logs (id, gym_id, gym_member_id, logged_on date, weight_encrypted text, created_at)`: un registro por día (`unique (gym_id, gym_member_id, logged_on)`; volver a registrar el mismo día lo reemplaza).
- `log_my_water(p_gym_id, p_ml)` y `log_my_weight(p_gym_id, p_weight_encrypted)`: solo el propio socio, `assert_nutrition_access`, `rate_limit` 60 por hora. La fecha la pone la base en la zona del gimnasio (no la manda el celular). `delete_my_log` va en T65 (sin chequeo de plan).
- `get_nutrition_progress(p_gym_id, p_gym_member_id, p_days)`: el socio o dueño/nutricionista, con `has_nutrition_access`. `p_days` entre 7 y 365. El agua se suma por día **en SQL**.

**Pantallas**
- Socio: en `/g/[slug]/nutricion`, "Agua de hoy" con botones de +250 ml y +500 ml, y "Mi peso" para registrar el del día.
- Progreso del peso (socio y staff): gráfico simple en SVG hecho a mano con una tabla accesible al lado. Sin Chart.js ni librerías nuevas.

**Terminado cuando**
- Un socio no puede registrar ni leer datos de otro socio (escenario).
- 0 ml y 3001 ml se rechazan en la base; 19 kg y 401 kg, en el esquema Zod (test unitario).
- `log_my_weight` llamado directo con `'v1:x:y:z:w'` no rompe la pantalla de progreso.
- El peso es ilegible en la base y no aparece en logs ni en Sentry.

## T68 · Recetario del gimnasio

**Base**
- `gym_recipes (id, gym_id, title, summary, ingredients, steps, kcal integer, protein_g, carbs_g, fat_g, image_path, published boolean, created_by, updated_at)`. No son datos de salud: van en claro. Largos: título 3–80, resumen ≤ 200, ingredientes y pasos ≤ 4000.
- Foto opcional: **reusar** la validación de imágenes del logo y la landing (`inspectJpeg`, `toSquareJpeg`; 300 KB, sin EXIF).
- **Migración aparte** con el bucket `gym-recipes` (como avatars y logos): `public = false`, `file_size_limit 307200`, `allowed_mime_types ['image/jpeg']`, ruta `{gym_id}/{uuid}.jpg`. Políticas en `storage.objects`, siguiendo el bucket privado `medical` de `20261110000009_cron_storage.sql`:
  - insert y delete: `private.has_gym_role(private.try_uuid((storage.foldername(name))[1]), array['owner','nutritionist'])` y `gym_has_feature(..., 'nutrition')`.
  - select: un helper booleano nuevo, `private.can_view_recipe_image(p_gym_id uuid)` (dueño, nutricionista o socio con acceso). Las políticas no pueden usar un `assert_*` porque lanza error. El helper se suma a la lista de `apply_grants` redefiniendo el procedure en la misma migración.
  - Se sirve con URL firmada. La app borra el archivo con la sesión del usuario, como con avatars.
- `save_recipe(...)`, `delete_recipe(...)`: dueño o nutricionista, plan con `nutrition`, `assert_gym_writable`, auditado. Como mucho 300 recetas por gimnasio.
- `list_recipes(p_gym_id)`: dueño o nutricionista, y socios con acceso. Al socio, solo las publicadas.

**Pantallas**
- Staff: `/panel/[slug]/nutricion/recetas` (lista, alta, edición, publicar/ocultar).
- Socio: `/g/[slug]/nutricion/recetas` y el detalle de cada receta, con kcal y macros.

**Terminado cuando**
- Un socio sin acceso, o de otro gimnasio, no ve las recetas ni firma la URL de la foto (`03_storage.test.sql`; PGlite no tiene Storage).
- La foto con EXIF o mayor a 300 KB se rechaza (reusa los tests existentes).

## T69 · Recordatorios de comidas

**Base**
- `nutrition_reminders (id, gym_id, gym_member_id, slot, local_time time, enabled boolean)`: como mucho 6 por socio, horario en la zona del gimnasio.
- Nueva migración con `private.job_meal_reminders()` (patrón `job_start`/`job_finish` de `20261110000008_tareas_programadas.sql`) y `select cron.schedule('gymbros-meal-reminders', '*/5 * * * *', $$select private.job_meal_reminders()$$);`. El cron que ya existe solo **despacha** la bandeja de salida; este **encola**.
- Encola con `private.notify_user(user_id, gym_id, 'meal_reminder.v1', jsonb_build_object('gym_name', ..., 'slot', ...), 'meal_reminder:' || reminder_id || ':' || fecha_local, array['in_app','push'])`: la clave de dedupe evita mandarlo dos veces el mismo día. Solo para socios con `has_nutrition_access`.
- En la app dice "Es hora de tu {comida}". El push dice solo **"Tenés un aviso nuevo"**. Nunca por email.
- Se apagan uno por uno con `nutrition_reminders.enabled`. Si el socio tiene `push_enabled = false`, el push no sale (ya lo respeta el worker).

**Pantallas**
- Socio: en `/g/[slug]/nutricion`, "Recordatorios" con un horario por comida y un interruptor.

**Terminado cuando**
- Un recordatorio no se manda dos veces el mismo día aunque el cron corra dos veces (escenario de concurrencia).
- Si el gimnasio sale de Max, le apagan Nutrición o el socio retira el consentimiento, los recordatorios dejan de salir.
- El payload del aviso no lleva datos de salud y no genera entregas por email (test).

---

## Al terminar cada tarea

`pnpm lint && pnpm typecheck && pnpm test && node tools/db/check.mjs && pnpm db:types:local`, commit en español, `git push`, y que el CI quede en verde (corre las migraciones en Supabase real). Probado a 375 px y 1280 px, navegable con teclado y con contraste AA. En el reporte, decí qué no pudiste verificar sin Supabase local (Storage, URLs firmadas, cron).
