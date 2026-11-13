**Qué hace este repo:** GymBrOS es un sistema para gimnasios de Argentina. Tiene dos partes. La app (`apps/app`) la usan los socios desde el celular y el personal del gimnasio desde la tablet o la PC. La Admin (`apps/admin`) es la herramienta interna del equipo de GymBrOS. Casi toda la lógica vive en la base de datos (Supabase/Postgres): cada escritura pasa por una "RPC" (una función guardada en la base que revisa permisos, valida y guarda), y las reglas "RLS" deciden qué filas puede leer cada usuario. Para la carga supuse un piloto: decenas a cientos de gimnasios, cada uno con 1 a 10 personas de personal y cientos de socios, picos de ingresos y cobros en recepción al mismo tiempo, y tareas automáticas diarias (avisos, recargos, fin de prueba).

### Hay que arreglar

1. **Cualquiera puede quedarse con la ficha de otro socio usando su nombre** (`supabase/migrations/20261111000004_rpc_invitaciones.sql:L127-133`)
   - **Qué es:** Cuando alguien pide entrar al gimnasio desde el buscador, la recepción puede "Vincular" ese pedido con una ficha que ya existía (por ejemplo, una importada de una planilla) y que todavía no tiene cuenta.
   - **Problema:** Un desconocido pide entrar con el nombre "Juan Pérez" y sin teléfono. La pantalla Solicitudes le sugiere a la recepción la ficha de "Juan Pérez", y la recepción toca Vincular. La base solo revisa que la ficha sea del gimnasio y no tenga cuenta; no compara el teléfono. Desde ese momento el desconocido ve las cuotas, los pagos, los ingresos y el apto médico (incluido el archivo) del Juan Pérez real. El pedido llega por internet, así que la recepción no tiene a la persona delante.
   - **Arreglo:** Una migración nueva (un archivo SQL que cambia la base) que redefina `resolve_join_request`: si la ficha tiene teléfono y el teléfono del pedido es distinto o no está, que falle con `CONTACT_MISMATCH`. Sumar ese código a `apps/app/src/lib/errors.ts`, con un texto que mande a usar el link personal de la ficha, y un test. Límite: una ficha sin teléfono se sigue vinculando solo por el nombre.
   - **Si no lo hacemos:** Un error de recepción, que la propia pantalla induce, le muestra datos de salud y de plata de un socio a un extraño. Una vez que los leyó, no hay vuelta atrás.

2. **Reintentar un cobro con otro monto dice "Cobro registrado" pero queda guardado el monto viejo** (`supabase/migrations/20261110000007_rpc_referencia.sql:L426-427`, y `apps/app/src/app/(business)/panel/[slug]/cobros/registrar/payment-form.tsx:L33-42`)
   - **Qué es:** El formulario de cobro usa una "clave de idempotencia", un número que identifica el envío para que apretar dos veces no cobre dos veces. Si la base ya tiene un pago con esa clave, devuelve ese pago sin mirar nada más.
   - **Problema:** La recepción escribe 1500 cuando quería 15000. El pago se guarda, pero se corta el wifi antes de la respuesta y aparece "Sin conexión. Probá de nuevo". Corrigen a 15000 y confirman. La base encuentra el pago de 1500 con la misma clave y la pantalla dice "Listo. Cobro registrado.". Quedan guardados 1500, el socio figura debiendo 13500 y el kiosco le marca la cuota vencida. Si cambian el medio de pago pasa lo mismo.
   - **Arreglo:** En `register_payment` (migración nueva), cuando la clave ya existe, comparar socio, monto y medio. Si algo cambió, fallar con `IDEMPOTENCY_MISMATCH` y el mensaje "Ese cobro ya se registró con otro monto: revisá la ficha y anulalo si estaba mal". Sumar un test.
   - **Si no lo hacemos:** Los días con cortes de red quedan cobros con montos equivocados sin que nadie se entere: deuda falsa y discusiones con el socio.

3. **Pausar un plan cuando la cuota de ese mes ya está paga se la cobra igual** (`supabase/migrations/20261116000001_arreglos_auditoria_integral.sql:L273-305`)
   - **Qué es:** `pause_membership` pausa el plan de un socio y anula las cuotas de los meses pausados, pero solo las que no tienen ningún pago.
   - **Problema:** La cuota de diciembre se emite el 24/11 (7 días antes). El socio la paga el 28/11 y el 29/11 pide pausar todo diciembre por vacaciones. Como la cuota tiene un pago, no se anula. El socio paga un mes que no usa, y la plata tampoco queda como saldo a favor. Si el pago fue parcial es peor: figura debiendo un mes pausado. La pantalla no avisa nada y la recepción cree que salió bien. Los documentos dicen que los meses pausados no se cobran.
   - **Arreglo:** En `pause_membership` (migración nueva), antes de guardar: si en el rango pausado hay una cuota con pagos, fallar con `INVOICE_HAS_PAYMENTS` (el código y su mensaje ya existen). Así la recepción primero anula el pago, después pausa y, si lo vuelve a cargar, queda como saldo a favor. Sumar un test.
   - **Si no lo hacemos:** Cada socio que paga por adelantado y después pausa paga un mes de más, y nadie se entera hasta que reclama.

4. **Hacer superadmin a alguien o abrir un acceso de emergencia no pide el código del celular** (`apps/admin/src/server/actions/team.ts:L16-45`, y `apps/admin/src/server/actions/emergency.ts:L15-49`)
   - **Qué es:** En la Admin, cambiar el precio o el plan de un gimnasio pide de nuevo el código de la app de autenticación (TOTP: el número de 6 dígitos que cambia cada 30 segundos). Dar el rol de superadmin (el permiso máximo) y abrir un acceso para ver teléfonos no lo piden.
   - **Problema:** Alguien usa una sesión de la Admin que quedó abierta en una compu, o una sesión robada, entra a /equipo, se da superadmin y después revela teléfonos en /emergencia, todo sin el código. Para ponerle un descuento a un gimnasio, en cambio, sí se lo pide. La protección está en lo menos grave y falta en lo más grave.
   - **Arreglo:** Mover `reauthenticate()` de `gyms.ts` a un archivo solo de servidor (por ejemplo `src/server/reauth.ts`) y llamarla al principio de `setPlatformStaffAction` y `openGrantAction`, con el campo `codigo` en los formularios.
   - **Si no lo hacemos:** Con una sesión abierta, cualquiera se adueña de la plataforma y lee teléfonos. El registro de auditoría lo muestra, pero recién después.

5. **Un link de gymbros.ar puede mandar a cualquier otra página** (`apps/app/src/proxy.ts:L41-45`)
   - **Qué es:** El proxy (el código que corre antes de cada página) manda lo que llega a www.gymbros.ar al dominio de la app, armando la dirección nueva con `new URL(path, app)`.
   - **Problema:** Con `https://www.gymbros.ar//sitio-falso.com/login` (dos barras), la dirección nueva queda `https://sitio-falso.com/login`: lo probé con node. Es un "redirect abierto", un link con la marca que en realidad lleva a una página trucha, ideal para robar contraseñas. No pude confirmar si Vercel limpia las dos barras antes de que corra el proxy.
   - **Arreglo:** Una línea: `return new URL(app.origin + path + url.search);`. Sumar ese caso en `proxy.test.ts`.
   - **Si no lo hacemos:** Si Vercel no lo limpia, cualquiera puede armar links de gymbros.ar que llevan a su página.

6. **Los pagos que registra la Admin quedan con fecha del día anterior a las 21:00** (`apps/admin/src/server/actions/billing.ts:L90`)
   - **Qué es:** Cuando GymBrOS registra que un gimnasio le pagó, manda la fecha sola ("2026-11-13"), sin hora.
   - **Problema:** La base trabaja en hora UTC (3 horas más que Argentina) y toma esa fecha como las 00:00 UTC, o sea, las 21:00 del 12/11 en Argentina. El dueño del gimnasio ve en "Plan GymBrOS" que pagó el 12/11 a las 21:00 cuando pagó el 13. Pasa con todos los pagos, aunque se deje la fecha vacía. No hay test de este archivo.
   - **Arreglo:** Usar el mismo cálculo que el cobro de la app (mediodía de Argentina, sin pasarse de ahora): `new Date(Math.min(Date.parse(\`${fecha}T12:00:00-03:00\`), Date.now())).toISOString()`, y sumar `billing.test.ts` con ese caso.
   - **Si no lo hacemos:** Cada comprobante muestra un día antes de lo real, y eso confunde las conciliaciones y los reclamos.

### Conviene arreglar

7. **Los tests de la base fallan todas las noches entre las 21 y las 24** (`supabase/tests/10_mfa_con_gracia.test.sql:L33`, también `09_borrar_plan.test.sql:L14-15` y `13_matriz_y_limites.test.sql:L111`)
   - **Qué es:** CI (la verificación automática que corre en cada subida de código) ejecuta los tests de la base, que están en pgTAP. Esos tests usan "la fecha de hoy" en UTC, mientras que las funciones usan la fecha de Argentina.
   - **Problema:** Un push a las 22:00 de Argentina: en UTC ya es mañana, entonces `create_gym_plan(..., current_date)` falla porque la fecha "es futura", y CI queda en rojo sin que haya ningún error real. `tools/db/check.mjs:L17` ya arregla esto mismo para su propia herramienta.
   - **Arreglo:** Agregar `set timezone = 'America/Argentina/Buenos_Aires';` después de `begin;` en cada `supabase/tests/*.test.sql`.
   - **Si no lo hacemos:** CI falla de noche, la gente se acostumbra a volver a correrlo y deja de creerle cuando falla en serio.

8. **Cambiar el teléfono deja al personal con 2FA afuera del panel** (`apps/app/src/server/actions/profile.ts:L101-130`)
   - **Qué es:** Para cambiar el teléfono se pide la contraseña, y se la verifica iniciando sesión de nuevo con la misma sesión del usuario (L117).
   - **Problema:** Ese nuevo inicio de sesión reemplaza la sesión que ya tenía el segundo factor (2FA: la contraseña más el código del celular) por una que solo tiene contraseña. Un dueño con 2FA cambia su teléfono en /perfil y el panel lo manda a poner el código de nuevo; mientras tanto, las acciones del panel fallan. No hay test.
   - **Arreglo:** Verificar la contraseña con un cliente aparte que no guarda cookies: `createServerClient(url, key, { cookies: { getAll: () => [], setAll: () => {} } })` (`@supabase/ssr`, ya instalado). Sumar un test: con la contraseña mala no se cambia nada.
   - **Si no lo hacemos:** Un recepcionista que cambia su teléfono queda frenado en plena atención hasta encontrar el celular con el autenticador.

9. **La pantalla Solicitudes hace cientos de consultas cuando hay muchos pedidos** (`apps/app/src/app/(business)/panel/[slug]/solicitudes/page.tsx:L22-60`)
   - **Qué es:** Trae todos los pedidos pendientes, sin tope, y por cada uno hace hasta 3 búsquedas de fichas parecidas.
   - **Problema:** Un gimnasio pega el QR de "Sumar socios" y en una semana junta 150 pedidos: cada vez que se abre la página salen unas 450 consultas. Además, cada aprobación vuelve a cargar la página, así que aprobar los 150 de a uno suma unas 30.000 consultas.
   - **Arreglo:** `.limit(20)` en la consulta de pedidos (los más viejos primero), mostrar "Mostrando 20 de N" y calcular las sugerencias solo para esos 20.
   - **Si no lo hacemos:** Justo la semana del lanzamiento del QR, la pantalla anda lenta o se corta y carga la base de todos los gimnasios.

10. **El inicio del panel cuenta todos los ingresos solo para saber si hay alguno** (`apps/app/src/app/(business)/panel/[slug]/page.tsx:L17-25`)
    - **Qué es:** "Primeros pasos" cuenta todos los check-ins del gimnasio solo para marcar un paso como hecho.
    - **Problema:** Un gimnasio de 300 socios junta unos 45.000 ingresos por año, y la regla de permisos se evalúa para cada uno. Cada vez que alguien del personal entra al panel, la base revisa 45.000 filas para contestar "sí, hay alguno". Al tercer año son 150.000.
    - **Arreglo:** `.select('id').eq('gym_id', …).limit(1)` y fijarse si volvió algo (lo mismo para `gym_join_requests`).
    - **Si no lo hacemos:** La página de entrada se vuelve más lenta cada mes y gasta la base en cada inicio de sesión.

11. **El importador de socios usa elecciones de un archivo anterior** (`apps/app/src/app/(business)/panel/[slug]/socios/importar/import-wizard.tsx:L60, L65-78, L277-284`)
    - **Qué es:** Lo que se elige en cada fila de la vista previa ("Crear", "Omitir", "Vincular") se guarda por número de fila y nunca se borra.
    - **Problema:** En la planilla A ponés la fila 3 en "Omitir". Después subís la planilla B: la fila 3 dice "Crear", pero al confirmar se manda "Omitir", y ese socio de B no se carga. Solo aparece como "omitido" en el resumen.
    - **Arreglo:** Al llegar una vista previa nueva, `setDecisions({})` y un `key={importId}` en la tabla, para que se vuelva a armar desde cero.
    - **Si no lo hacemos:** En las importaciones con reintentos se pierden socios sin aviso. Se arregla volviendo a importar, pero solo si alguien lo nota.

12. **En "solo lectura" no se pueden cargar pagos, pero los recargos por mora se siguen sumando** (`supabase/migrations/20261120000001_arreglos_auditoria_2.sql:L188-214`)
    - **Qué es:** Si un gimnasio pasa 7 días con más socios de los que permite su plan, queda en solo lectura y no puede registrar pagos (eso es a propósito). La tarea diaria de recargos no mira ese estado.
    - **Problema:** Un socio paga en efectivo el día del vencimiento. La recepción no puede cargarlo y esa noche la tarea le suma el recargo. Cuando el gimnasio elige un plan y carga el pago con la fecha real, el recargo queda, y el dueño lo tiene que sacar a mano cuota por cuota.
    - **Arreglo:** En `job_apply_late_fees` (migración nueva), saltear los gimnasios bloqueados: `and private.gym_write_block(g.id) is null`, calculado una sola vez por gimnasio. Sumar un test.
    - **Si no lo hacemos:** Socios que pagaron a tiempo reciben recargos, y el dueño tiene que corregirlos a mano.

13. **El tope de personal del plan se esquiva con invitaciones pendientes** (`supabase/migrations/20261111000002_rpc_equipo.sql:L65-107`, y `20261122000001_promos_y_fin_de_prueba.sql:L425-431`)
    - **Qué es:** Al invitar se cuentan las personas activas más las invitaciones pendientes. Al bajar de plan solo se cuentan las activas, y al aceptar una invitación no se cuenta nada.
    - **Problema:** Un gimnasio en Plus tiene 2 personas activas e invita a 13 más. Después elige Estándar (tope 5) y la base lo deja, porque solo cuenta 2. Las 13 aceptan en los 7 días siguientes y quedan 15 personas pagando Estándar.
    - **Arreglo:** En `accept_staff_invite` (migración nueva): bloquear la fila del gimnasio, como hace `invite_staff`, y fallar con `STAFF_LIMIT_REACHED` si ya se llegó al tope. Sumar un test en `13_matriz_y_limites`.
    - **Si no lo hacemos:** Una fuga de ingresos chica: el equipo de un plan caro pagando uno barato.

14. **La "deuda vencida" de Reportes, la de Morosos y el semáforo no coinciden** (`supabase/migrations/20261122000005_mover_socios_de_plan.sql:L195-207`)
    - **Qué es:** Morosos no cuenta las cuotas de meses posteriores a una baja (las que quedaron vivas por un pago parcial). Reportes y el semáforo de acceso sí las cuentan.
    - **Problema:** Un socio da de baja un plan el 15/12, pero la cuota del 20/12 tenía un pago parcial y quedó viva. Morosos no lo muestra, Reportes suma ese saldo, y si el socio tiene otro plan activo el kiosco lo pone en rojo.
    - **Arreglo:** Copiar en `report_summary` y en `member_access_status` el mismo `not exists (… cancel_effective_date …)` que ya tiene `list_debtors`.
    - **Si no lo hacemos:** Totales que no cierran entre pantallas y algún socio frenado en la puerta por algo que el propio sistema no considera deuda.

15. **Los links de invitación llegan enteros a Sentry** (`packages/core/src/sentry.ts:L13-24`)
    - **Qué es:** Sentry es el servicio que junta los errores de la app. Antes de mandar un error se borra la parte de la dirección que va después del `?`, pero el resto queda.
    - **Problema:** Si falla la página `/i/<código>`, Sentry guarda el link completo. La invitación de socio dura 7 días y no compara el email, así que quien tenga acceso a Sentry puede abrir el link y quedarse con la ficha de ese socio.
    - **Arreglo:** En `withoutQuery`, tapar el código: `.replace(/\/(i|c|equipo\/aceptar)\/[^/]+/, '/$1/:token')`. Sumar un caso en `sentry.test.ts`.
    - **Si no lo hacemos:** Un link de invitación vigente queda a la vista de cualquiera con acceso a Sentry.

16. **Algunas acciones no validan sus datos con Zod (regla §2.10)** (`apps/app/src/server/actions/members.ts:L84-97`, y `staff.ts:L39-41`)
    - **Qué es:** Zod es la librería que revisa que los datos que llegan del navegador tengan la forma correcta. `revealPhoneAction`, que descifra el teléfono completo, y `acceptInviteAction` no la usan.
    - **Problema:** Si se llama `revealPhoneAction('x','y')` desde la consola, la base falla y el usuario ve "Algo salió mal" en lugar de "Revisá los datos". El token de invitación acepta cualquier largo. Hoy no se puede aprovechar porque la base vuelve a validar, pero rompe una regla de AGENTS.md justo en la acción más sensible.
    - **Arreglo:** Al principio de `revealPhoneAction`: `z.object({ gymId: z.uuid(), memberId: z.uuid() })`. En `acceptInviteAction`: `z.string().regex(/^[A-Za-z0-9_-]{32,128}$/)`.
    - **Si no lo hacemos:** La protección queda en una sola capa y los errores salen confusos.

17. **Kiosco de ingresos: se apaga la pantalla, saltea ingresos y consulta de más** (`apps/app/src/app/(business)/panel/[slug]/checkin/kiosk.tsx:L48-71`)
    - **Qué es:** La pantalla de la tablet de la entrada. Pide "no apagar la pantalla" solo al tocar "Pantalla completa", consulta los ingresos cada 2 segundos y muestra solo el último.
    - **Problema:** (a) Si nadie toca "Pantalla completa", o si alguien cambia de pestaña, la tablet se apaga y el QR deja de verse. El componente `KeepScreenOn` ya resuelve esto y hoy solo lo usa el carnet. (b) Si entran A, B y C en los mismos 6 segundos, se ve A y después C: B nunca aparece, aunque tenga la cuota vencida. (c) 200 gimnasios con la tablet prendida 14 horas son unas 5 millones de consultas por día en Vercel.
    - **Arreglo:** Poner `<KeepScreenOn />` dentro del kiosco y borrar las 3 líneas del wake lock. Subir el intervalo a 4-5 segundos. Para (b), mostrar el ingreso más viejo que todavía no se vio (`findLast`), aceptando cierto atraso en los picos.
    - **Si no lo hacemos:** La tablet se apaga en la recepción, se escapan socios con la cuota vencida y el costo crece con cada gimnasio.

### Si sobra tiempo

18. **La Admin muestra botones y pantallas a roles que no pueden usarlos** (`apps/admin/src/app/(admin)/gimnasios/[id]/page.tsx:L256-267`, `operacion/page.tsx:L33-60`, `planes/page.tsx:L23-31`)
    - **Qué es:** Formularios y pantallas que se muestran a todos los roles aunque la base después rechace a algunos.
    - **Problema:** Un usuario de solo lectura completa "Cambiar plan", pone el código del celular y recién ahí le dicen "Tu rol no puede hacer esta acción". Finanzas abre /operacion y ve un aviso rojo de "No pudimos leer", que parece una caída. En /planes, finanzas ve "la landing no coincide" aunque esté bien, porque no tiene permiso para leer la landing publicada.
    - **Arreglo:** Pasarle el rol a `GymActions` y mostrar cada formulario solo a quien lo puede usar. En /operacion, copiar el corte por rol de `estado/page.tsx:L56-65`. En /planes, calcular el aviso solo si `canEdit`.
    - **Si no lo hacemos:** Falsas alarmas y códigos gastados en acciones imposibles.

19. **Acceso de emergencia: una opción que no hace nada y un mensaje engañoso** (`apps/admin/src/app/(admin)/emergencia/emergency-forms.tsx:L27-31`, y `emergency.ts:L20, L71-76`)
    - **Qué es:** El formulario ofrece el alcance "Ficha del gimnasio", que no habilita nada. Además, "Ver teléfono" traduce cualquier error como "no hay acceso vigente".
    - **Problema:** Un superadmin elige "Ficha del gimnasio": no puede ver nada nuevo, pero a los dueños les llega "soporte accedió a tus datos". Si busca a un socio sin teléfono, le dicen que no tiene acceso, abre otro y les llega otro aviso a los dueños.
    - **Arreglo:** Borrar la opción `gym_detail` del `<select>` y del `z.enum`. En `revealPhoneAction` usar `toUserError` con mensajes propios para `FORBIDDEN` y `NOT_FOUND`, y borrar el `if (!data)`, que nunca se cumple.
    - **Si no lo hacemos:** Avisos que asustan a los clientes sin motivo y accesos abiertos de más.

20. **Código de más** (`apps/app/src/server/workspaces.ts:L27-30`, `checkin.ts:L52-55`, `profile.ts:L71-72`, `packages/core/src/notifications/index.ts:L17-34`)
    - **Qué es:** Código que nadie usa o que está repetido.
    - **Problema:** `getGymWritable` no lo importa nadie (lo busqué en todo el repo). `issueTokenAction` valida un `gymId` que no usa. El mismo ayudante `field` está copiado en 14 archivos (dos veces en `profile.ts`). `fmtDate` y `fmtMoney` repiten `formatDate` y `formatMoney` del mismo paquete. Hoy nada de esto da un resultado incorrecto, pero si se corrige una copia, las otras quedan distintas.
    - **Arreglo:** Borrar `getGymWritable` y el `gymId` de `issueTokenAction` (y de su llamada en `kiosk.tsx`). Dejar un solo `field` en `apps/app/src/lib/form.ts`. En las notificaciones, importar `formatDate` y `formatMoney`.
    - **Si no lo hacemos:** Solo costo de mantenimiento.

Quedaron afuera 8 hallazgos más chicos: el aviso "tu prueba vence en 3 días", que se pierde con promos de 1 o 2 días (`20261122000001:L551`); un índice que le falta a la tabla de auditoría; la búsqueda de gimnasios que promete "dirección" y no la busca; montos sin formato de pesos en la vista previa del aumento; dos tests que faltan (pago a la mañana y signo del descuento); copias viejas de código en `docs/implementacion-v1/codigo-referencia`; y 5 funciones de la base sin pantalla (decisión pendiente DEC-19).

**Veredicto:** La base está bien protegida en general, pero hay tres fallas que tocan datos de socios o plata (vincular fichas por nombre, reintento de cobro y pausa con cuota paga) y dos de seguridad en la Admin y el proxy que conviene cerrar antes de sumar más gimnasios.

**Lean:** -45 líneas, -0 dependencias posibles.

**No revisado:** No se corrió ningún test ni la base. No se verificó si Vercel limpia las dos barras antes del proxy (de eso depende el hallazgo 5). Quedaron sin leer completas varias migraciones (operación y facturación de la Admin, avisos, apto, riesgo, alta del dueño, MFA con gracia), la mayoría de los tests pgTAP y e2e, `tools/db/*`, los componentes de `packages/ui` y varias pantallas del socio y del panel. Los cambios sin commitear de votos y acceso anticipado (`20261123000003`, `roadmap.ts`, `que-construimos/`) se estaban editando durante la auditoría y casi no se revisaron.