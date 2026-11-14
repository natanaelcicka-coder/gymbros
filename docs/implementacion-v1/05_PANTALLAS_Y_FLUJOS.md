# 05 · Pantallas, rutas y flujos

> Tono: **español rioplatense, voseo, claro y corto**. Sin tecnicismos para el usuario ("verificación en dos pasos", no "TOTP").
> Diseño: shadcn/ui + Tailwind v4, tokens de `packages/ui` (negro + lima) hasta que haya marca, con tema **Claro por defecto** y **Oscuro / Automático** a elección (§1, «En el celular»). **Mobile-first** para el deportista; el panel y la Admin funcionan **como app en el celular** (debajo de 768 px, §1, «En el celular») y en **tablet y escritorio** quedan como siempre; **pantalla completa** para el kiosco.
> Estados obligatorios en cada pantalla con datos: **cargando** (skeleton), **vacío** (con la acción siguiente), **error** (mensaje de `toUserError` + reintentar).

---

## 1. Mapa de rutas

### GymBrOS App (`apps/app`)

| Ruta                                                      | Quién                                                      | Contenido                                                                                              |
| --------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `/`                                                       | público                                                    | Portada mínima: qué es, "Ingresar", "Soy dueño de un gimnasio" (→ `/signup?next=/panel/nuevo`)         |
| `/login` · `/signup` · `/forgot-password`                 | público                                                    | Email y contraseña + "Continuar con Google"; en `/login`, "Entrar con llave de acceso" (§2.8)          |
| `/auth/callback` · `/auth/confirm` · `/auth/reset`        | público                                                    | Route Handlers / nueva contraseña                                                                      |
| `/legal/terminos` · `/legal/privacidad`                   | público                                                    | Textos del abogado (provisorios con aviso "Borrador")                                                  |
| `/onboarding`                                             | logueado                                                   | Nombre, mayor de 18, términos, teléfono                                                                |
| `/seguridad/mfa`                                          | logueado                                                   | Activar o verificar la verificación en dos pasos                                                       |
| `/inicio`                                                 | deportista                                                 | Sus gimnasios con semáforo y próxima cuota. Vacío: "Pedile a tu gimnasio el link o el QR para sumarte" |
| `/g/[slug]`                                               | deportista                                                 | Membresías, próxima cuota, historial, **Cómo pagar**                                                   |
| `/carnet`                                                 | deportista                                                 | Carnet del socio con la pantalla siempre prendida; en el celular es la pestaña del centro              |
| `/cuotas`                                                 | deportista                                                 | Todas sus cuotas, de todos sus gimnasios                                                               |
| `/avisos`                                                 | todos                                                      | Bandeja de avisos                                                                                      |
| `/perfil`                                                 | todos                                                      | Nombre, teléfono, avisos (push, email y motivación), seguridad, sesiones, **Apariencia** (tema)        |
| `/i/[token]`                                              | deportista                                                 | Aceptar la invitación personal                                                                         |
| `/j/[token]`                                              | deportista                                                 | Pedir ingreso a un gimnasio (QR genérico)                                                              |
| `/c/[token]`                                              | deportista                                                 | Resultado del check-in                                                                                 |
| `/equipo/aceptar/[token]`                                 | staff                                                      | Aceptar la invitación al equipo                                                                        |
| `/panel`                                                  | staff                                                      | Elegir gimnasio (o redirige si hay uno solo)                                                           |
| `/panel/nuevo`                                            | logueado (código si ya activó el MFA)                      | Crear gimnasio                                                                                         |
| `/panel/[slug]`                                           | staff                                                      | **Hoy** (inicio del panel)                                                                             |
| `/panel/[slug]/socios` · `/nuevo` · `/importar` · `/[id]` | dueño, recepción (entrenador: solo lista y ficha reducida) | Socios, con filtro por semáforo (`?filtro=`, §1, «En el celular»)                                      |
| `/panel/[slug]/cobros/registrar`                          | dueño, recepción                                           | Registrar cobro; sin `?socio=`, el buscador "¿A quién le cobrás?"                                      |
| `/panel/[slug]/morosos` · `/en-riesgo`                    | dueño, recepción                                           | Listas para actuar                                                                                     |
| `/panel/[slug]/checkin`                                   | dueño, recepción                                           | Kiosco con el QR rotativo                                                                              |
| `/panel/[slug]/solicitudes`                               | dueño, recepción                                           | Solicitudes de ingreso + QR del gimnasio                                                               |
| `/panel/[slug]/planes`                                    | dueño                                                      | Planes, precios y aumentos                                                                             |
| `/panel/[slug]/reportes`                                  | dueño                                                      | Números del período + exportar                                                                         |
| `/panel/[slug]/reportes/informe`                          | dueño (Max)                                                | Informe al dueño: frecuencia, recibirlo en mi email y últimos envíos                                   |
| `/panel/[slug]/alertas`                                   | dueño (Max)                                                | Alertas de caja de los últimos 90 días y umbrales                                                      |
| `/panel/[slug]/avisos-automaticos`                        | dueño (Max)                                                | Reglas "Socio que no viene" y "Socio nuevo que todavía no vino", y el aviso de cuota (solo lectura)    |
| `/panel/[slug]/equipo`                                    | dueño                                                      | Staff e invitaciones                                                                                   |
| `/panel/[slug]/configuracion`                             | dueño                                                      | Datos, cómo pagan los socios, recargos, sucursales                                                     |
| `/panel/[slug]/plan-gymbros`                              | dueño                                                      | Plan SaaS, uso, **Elegí tu plan**, código de promoción y facturas de GymBrOS                           |
| `/panel/[slug]/que-construimos`                           | dueño (Max)                                                | Votar qué construimos después (3 votos por trimestre)                                                  |
| `/panel/[slug]/mas`                                       | staff (celular)                                            | **Más**: lo que no es pestaña, tus gimnasios y tu cuenta (§1, «En el celular»)                         |

### GymBrOS Admin (`apps/admin`)

`/login` · `/mfa` · `/` (dashboard) · `/gimnasios` · `/gimnasios/[id]` · `/facturacion` · `/planes` · `/votos` · `/usuarios` · `/auditoria` · `/emergencia` · `/equipo` · `/estado` · `/operacion` · `/configuracion` · `/mas` (solo en el celular)

`/estado` muestra de un vistazo si todo anda: semáforo general, chequeos (base, app pública, tareas programadas, cola de avisos, Sentry), errores por hora de las últimas 24 h y los errores sin resolver de Sentry.

`/configuracion` (menú Sistema, todos los roles; en el celular está en "Más"): título **Configuración**, "Tu cuenta en la Admin.". Es todo lo de la propia cuenta: quien entra solo por la Admin no tiene perfil en la App. Secciones, en este orden:

- **Cuenta** (solo lectura): **Email** de la sesión y **Rol** (Superadmin, Finanzas, Soporte, Contenido, Revisión o Solo lectura).
- **Apariencia:** el selector **Tema** (Claro / Oscuro / Automático), el mismo de "Más".
- **Segundo factor:** "El código de 6 números de tu app de autenticación.", estado **Activo** (ícono + texto), "Lo activaste el dd/mm/aaaa. Te pedimos el código cada vez que entrás y en las acciones delicadas." y "Desde acá no se quita ni se cambia: sin el segundo factor no se entra a la Admin.". No tiene botones.
- **Llaves de acceso:** §2.8.
- **Contraseña:** "La que escribís para entrar con tu email. Para cambiarla te pedimos un código nuevo. Tus llaves de acceso siguen funcionando." Campos **Contraseña nueva** ("Al menos 10 caracteres."), **Repetí la contraseña** y **Código de tu app** (6 números, siempre uno nuevo) + **Cambiar contraseña**. Al terminar, `role="status"`: "Contraseña cambiada.". Errores: "Las contraseñas no coinciden.", "La contraseña necesita al menos 10 caracteres.", "El código no es válido o venció. Probá de nuevo.", "Esa ya es tu contraseña. Elegí otra.", "Esa contraseña es muy fácil de adivinar. Elegí otra de al menos 10 caracteres.", "Por seguridad, cerrá sesión, volvé a entrar y probá de nuevo.", "Demasiados intentos. Esperá un momento y probá de nuevo." y, para el resto, "No pudimos cambiar la contraseña. Probá de nuevo con un código nuevo.". No quita las llaves de acceso.
- **Sesiones:** "Si dejaste la cuenta abierta en otro dispositivo o lo perdiste, cerrá todas las sesiones. En los otros dispositivos puede tardar hasta una hora en cortarse. Después vas a tener que volver a entrar." (El pase ya emitido en otro dispositivo sigue sirviendo hasta que vence, `jwt_expiry` = 1 h; el corte inmediato es una tarea aparte, de base.) Botón **Cerrar sesión en todos los dispositivos**, que confirma con "¿Cerrás la sesión en todos los dispositivos? En este también vas a tener que volver a entrar." y lleva a `/login`; si falla: "No pudimos cerrar las sesiones. Probá de nuevo.". En el celular también está **Salir** (en escritorio ya está en la barra lateral).

Todas con `noindex`, sin scripts de terceros y con la barra superior en **color distinto** a la app (por ejemplo, rojo oscuro) y la leyenda "ADMIN", para no confundirlas nunca. Fuera de producción, **todas** las pantallas de la Admin (el login y `/mfa` incluidos) llevan arriba el cartel **"STAGING · entorno de prueba"** (en desarrollo local, "LOCAL · entorno de prueba"), con texto además de color, y el título de la pestaña empieza con "[STAGING] " o "[LOCAL] ". En producción el cartel no aparece nunca.

### En el celular (debajo de 768 px)

El panel y la Admin funcionan **como app en el celular**, igual que la parte del socio: header compacto arriba, una **barra de pestañas fija abajo** (3 a 5 según el rol) y el resto del menú en la pantalla **Más**. Desde 768 px (tablet y escritorio) **no cambia nada**: la barra lateral, el menú de la Admin con sus 3 grupos, las tablas y los tamaños quedan como siempre. Detalle de diseño en `08_MOBILE_COMO_APP.md`.

**Pestañas por rol** (la del medio, entre corchetes, va en un círculo lima):

| Quién                                          | Pestañas                                           |
| ---------------------------------------------- | -------------------------------------------------- |
| Socio                                          | Inicio · Cuotas · **[Carnet]** · Avisos · Perfil   |
| Staff sin membresía (en `/avisos` y `/perfil`) | Panel · Avisos · Perfil                            |
| Dueño                                          | Inicio · Socios · **[Cobrar]** · Morosos · Más     |
| Recepción                                      | Inicio · Socios · **[Cobrar]** · Solicitudes · Más |
| Entrenador                                     | Inicio · Socios · Más                              |
| Admin: superadmin y soporte                    | Inicio · Gimnasios · Altas · Estado · Más          |
| Admin: finanzas, contenido y solo lectura      | Inicio · Gimnasios · Altas · Facturación · Más     |

- La pestaña activa lleva `aria-current="page"` y se marca con una píldora y negrita, no solo con color. Avisos (socio) y Solicitudes (recepción) llevan el número visible y la palabra para el lector de pantalla ("3 sin leer", "2 pendientes").
- **Más** queda marcada en cualquier ruta que no es pestaña (por ejemplo, `/planes`).
- La barra no aparece en `/c/[token]`, en el kiosco (`/checkin`, que en el celular ocupa toda la pantalla y tiene **Salir**) ni en `/landing` de la Admin.
- El staff sin membresía que abre `/inicio` va a `/panel`; el staff que además es socio tiene las pestañas del socio y la tarjeta "Abrir el panel" en Inicio.
- Las barras solo esconden ítems: cada página y cada RPC siguen siendo la autorización real.

**Más** (`/panel/[slug]/mas` y `/mas` de la Admin):

- Panel: una tarjeta con el gimnasio y el rol; **Gimnasio** (los ítems del menú del rol que no son pestaña, en el orden de la barra lateral, filtrados por plan como siempre; Solicitudes con "N pendientes" para el dueño); **Tus gimnasios** (solo si hay más de uno; el actual con ✓ "Activo"); **Tu cuenta**: Mi perfil, Avisos, "Ver como socio" (solo si es socio), **Tema** y **Cerrar sesión**. El entrenador no tiene la sección Gimnasio.
- Admin: **Emergencia** primero (solo superadmin, "Acceso por tiempo limitado"), después **Negocio**, **Personas** y **Sistema** con lo que no es pestaña (Estado y Operación solo para superadmin y soporte), y **Tu cuenta** con **Tema** y **Salir**. La leyenda "ADMIN" y el rol se ven siempre en la barra de arriba.

**Tema:** "Tema: Claro / Oscuro / Automático" en `/perfil` (sección **Apariencia**), en **Más** del panel y de la Admin y en `/configuracion` de la Admin. **Por defecto, Claro**; Automático sigue al celular. Se guarda en la cookie `gb-theme` (sin datos personales) y el color de la barra del sistema sigue al tema.

**Socios:** arriba de la lista, las pastillas **Todos · Al día · Vence pronto · Vencida** (ícono + texto, como el semáforo) filtran por el estado de acceso en la base (`search_gym_members` con `p_filter`), así la paginación no pierde socios; viajan en la URL como `?filtro=green|yellow|red`. En el celular la lista son tarjetas (nombre, número, semáforo y deuda; la deuda no la ve el entrenador) e "Importar planilla" queda solo en escritorio. Morosos y En riesgo también pasan a tarjetas, sin teléfono (sigue detrás de "Ver completo" en la ficha).

**Cobrar:** sin socio elegido, `/cobros/registrar` muestra "¿A quién le cobrás?" con el buscador enfocado; cada resultado lleva a `?socio=<uuid>` (nada de texto buscado en la URL). Con socio, el monto va grande, los medios de pago en una grilla de botones con su radio visible y **Confirmar cobro** queda fijo arriba de la barra. **Registrar otro** vuelve al buscador. En la ficha del socio, **Check-in manual** y **Cobrar** quedan fijos abajo.

**Toques:** botones y campos de 44 px y campos con letra de 16 px en el celular (sin zoom en iPhone); en escritorio, los tamaños de siempre.

---

## 2. Flujos principales

### 2.1 Primer ingreso del dueño

El segundo factor es obligatorio a los 14 días del alta en cada gimnasio (o apenas lo activa); antes, el panel muestra el aviso "Nos tomamos muy en serio la seguridad y la protección de tus datos. Por eso, protegé tu cuenta: activá el segundo factor. Es obligatorio desde el dd/mm." con "Activar ahora" (`/seguridad/mfa?next=<página actual>`), más visible con 3 días o menos.

`/` → "Soy dueño" → `/empezar` → `/signup` → email de confirmación → `/onboarding` → `/panel/nuevo` → `/panel/[slug]` con **Primeros pasos**:

1. Crear tu primer plan.
2. Cargar socios (de a uno o con planilla).
3. Contar cómo te pagan (alias o CBU).
4. Poner el QR de check-in en una tablet.

Cada paso se tilda solo cuando está hecho.

### 2.2 Recepción: llega un socio a pagar (≤ 4 toques)

Panel → buscador siempre visible arriba ("Buscar socio por nombre o teléfono") → resultado con semáforo y deuda → **Cobrar** → monto sugerido (la deuda total) → medio (botones grandes: Efectivo, Transferencia, Mercado Pago del gimnasio, Tarjeta, Otro) → **Confirmar cobro** → "Listo. Cobro registrado" + comprobante + "Registrar otro".

En el celular: pestaña **Cobrar** → "¿A quién le cobrás?" (buscador enfocado) → socio → monto → medio → **Confirmar cobro**; "Registrar otro" vuelve al buscador.

Si se corta la conexión y la recepción reintenta, el mismo envío no se cobra dos veces. Si el reintento llega con otro monto, otro medio u otro socio, no se registra nada nuevo y dice "Ese cobro ya se registró con otros datos. Revisá la ficha del socio y anulalo si estaba mal." (`IDEMPOTENCY_MISMATCH`).

### 2.3 Check-in

Tablet en la recepción con `/panel/[slug]/checkin` → el socio escanea el QR con la cámara del celular → se abre `/c/<token>`:

- **Verde** "¡Bienvenido, Juan!" (ícono ✓, "Al día");
- **Amarillo** "Tu cuota vence el 10/12" (ícono !, "Vence pronto");
- **Rojo** "Pasá por la recepción. Tu cuota está vencida o no tenés un plan activo." (ícono ✕): el rojo también es sin plan o plan en pausa.

La tablet muestra lo mismo en grande durante 6 segundos. Si el socio no tiene app, la recepción busca su nombre y toca **Check-in manual**.

### 2.4 El socio se suma a la app

- **Con invitación personal:** la recepción toca "Invitar a la app" en la ficha → QR en pantalla (o link por email) → el socio lo escanea → se registra → "Vas a vincularte a Gym X como Juan Pérez" → **Aceptar** → `/g/gym-x`.
- **Con el QR del gimnasio** (cartel en la pared): `/j/<token>` → se registra → "Pedir ingreso a Gym X" (+ casilla "Compartir mi teléfono") → la recepción lo aprueba en `/solicitudes`, vinculándolo a su ficha si ya existía. Si esa ficha tiene teléfono, solo se vincula si el pedido compartió el mismo; si no, falla con `CONTACT_MISMATCH` y la recepción usa **Invitar a la app** desde la ficha (el pedido llega por internet: el nombre solo no prueba quién es).

### 2.5 Aumento de precios

`/planes` → **Programar aumento** → elegir planes → 8% → desde el 01/12 → redondear a $100 → vista previa (tabla antes y después) → **Confirmar y avisar a los socios** → los socios con esos planes reciben email, push y aviso en la app.

### 2.6 Socio moroso

`/morosos` → lista ordenada por días de atraso → **Copiar aviso** → el texto queda en el portapapeles para pegarlo en WhatsApp o donde use el gimnasio:

> "Hola Juan, te escribimos de Gym X. Tenés la cuota vencida desde el 05/11. Podés pagar por transferencia al alias GYMX.PAGOS o en la recepción. ¡Gracias!"

Al lado, **Cobrar** abre el flujo 2.2.

### 2.7 Plan GymBrOS: promociones, prueba y límite (Fase 2)

- **Código de promoción:** campo opcional "Código de promoción (opcional)" en `/panel/nuevo`; se precarga desde `/empezar?codigo=X` (viaja en el `next` como `?codigo=`). Un código inválido, vencido o agotado frena el alta con su mensaje. Si el canje falla después de crear el gimnasio, va a `/plan-gymbros?promo=error&codigo=X&motivo=PROMO_…` con el código ya escrito y el motivo ("No pudimos aplicar el código del alta: …"; sin motivo conocido, "No pudimos aplicar el código. Probá de nuevo acá."). En Plan GymBrOS hay un formulario **"¿Tenés un código de promoción?"**.
- **Elegí tu plan** (`/plan-gymbros`): una tarjeta por plan (socios, sedes, precio por mes; "Tu plan" en el actual). Si no le alcanza, el botón queda deshabilitado con el motivo ("Tenés 40 socios activos: este plan permite 10."). Antes de cambiar pide confirmación ("¿Pasás al plan Estándar por $ 50.000 por mes? El equipo de GymBrOS te manda la factura."). El cambio es inmediato; la factura la emite el equipo a mano.
- **Banner del panel** (ícono + texto, en este orden): suspendido → solo lectura por exceso → aviso por exceso (7 días) → prueba por vencer (≤ 7 días, solo al dueño) → cortesía (todo el tiempo que dura, solo al dueño). El dueño ve el link **Elegí tu plan** (en el de cortesía, solo si hoy supera su plan propio); recepción y entrenador ven "Avisale al dueño del gimnasio.". En solo lectura se puede ver, exportar y dar de baja socios; Socios y Cobrar dicen "solo lectura" en vez de "suspendido".
- **Cortesía, lo que ve el gimnasio:** el equipo de GymBrOS le puede regalar a un gimnasio que ya eligió plan (no en prueba) el plan más completo (hoy Max) hasta una fecha. Mientras dura no se le cobra nada; al terminar vuelve solo a su plan y no se borra nada. Menú, `PlanGate` y barras de uso muestran el plan regalado sin tocarlos (salen de `my_gym_plan`); recepción y entrenadores ven las funciones habilitadas, pero no el cartel ni Plan GymBrOS. **Cartel del panel** (ícono de regalo + texto; se muestra si `my_gym_access.courtesy_until` no es null: la base decide si está vigente, la App no compara fechas): "Tenés el plan {plan} de cortesía hasta el {dd/mm/aaaa}, sin cargo. Después seguís en tu plan {plan propio}."; si su plan propio ya es el mismo, "Tu plan {plan} es sin cargo hasta el {dd/mm/aaaa}, de cortesía."; si hoy tiene más socios que su plan propio suma " Hoy tenés {n} socios activos y tu plan {plan propio} permite {m}: elegí un plan más grande antes de esa fecha para no quedar en solo lectura." y el link **Elegí tu plan**. **Plan GymBrOS:** "Tu plan" sigue mostrando el plan propio y, en lugar del precio, "sin cargo hasta el {dd/mm/aaaa}"; debajo, "Cortesía: tenés el plan {plan} hasta el {dd/mm/aaaa}, sin cargo. Después seguís en tu plan {plan propio}."; Socios activos usa el límite del plan regalado ("130 socios · sin límite"); Elegí tu plan, facturas y pagos no cambian (puede cambiar su plan propio cuando quiera: la cortesía sigue). **Avisos a los dueños** (campanita, email y push genérico; sin montos; el botón lleva a Plan GymBrOS): `courtesy_granted.v1`, al darla o cambiarle la fecha — asunto y título "Tenés una cortesía de GymBrOS", "{gimnasio} tiene el plan {plan} sin cargo hasta el {dd/mm/aaaa}." / "Después sigue en su plan {plan propio}. No tenés que hacer nada.", **Ver mi plan**; `courtesy_ending.v1`, 3 días antes del fin — asunto "Tu cortesía de GymBrOS termina en 3 días", título "Tu cortesía termina pronto", "La cortesía del plan {plan} en {gimnasio} termina el {dd/mm/aaaa}. Después sigue en su plan {plan propio}." y, solo si hoy supera su plan propio, "Hoy tiene {n} socios activos y ese plan permite {m}: elegí un plan más grande para no quedar en solo lectura.", **Elegí tu plan**. No hay aviso al terminar ni al quitarla: si quedó pasado del límite corre el aviso por exceso de siempre (7 días y después solo lectura). Durante la cortesía no se canjean códigos de promoción ("Ya tenés una promoción activa. Vas a poder usar otra cuando termine.").
- **Cortesía, Admin:** en la ficha del gimnasio (`/gimnasios/[id]`), panel **Acciones**, formulario **Cortesía** después de Precio especial. Solo superadmin, y solo si el gimnasio está activo y no está en prueba (o ya tiene una cortesía vigente, para poder quitarla). Ayuda: "Le regala el plan más completo hasta el final del día que elijas. Mientras dura no se le cobra nada; después sigue solo en su plan." Campos: **Hasta (vacío = quitar la cortesía)** (fecha desde hoy y hasta un año; precargada si hay una vigente) y **Código de tu app**. **No pide motivo** (queda auditado igual, acción `admin.gym_courtesy`); la descripción del panel dice "Cada acción queda auditada y pide el código de tu app: son cambios sobre el servicio que le cobramos al gimnasio. La cortesía no pide motivo." Botón **Guardar cortesía** / "Guardando…". Al guardar: "Cortesía guardada: tiene el plan {plan} hasta el {dd/mm/aaaa}. No se le cobra mientras dure." y, si ya había facturas no anuladas que tocan esas fechas, " Ojo: ya tiene {n} factura(s) emitida(s) que tocan esas fechas; no se anulan solas."; al quitar: "Se quitó la cortesía. Ya está de nuevo en su plan." (efecto inmediato, sin aviso al gimnasio). Errores: "Elegí una fecha entre hoy y dentro de un año.", "Ese gimnasio está suspendido o cerrado." y "Ese gimnasio está en prueba. La cortesía es para cuando ya eligió su plan.". Tarjeta **Suscripción a GymBrOS:** fila **Cortesía** después de Descuento ("Plan {plan} hasta el {dd/mm/aaaa} (desde el {dd/mm/aaaa})" / "Terminó el {dd/mm/aaaa}" / "—"); con la cortesía vigente, Precio mensual dice "{precio} (sin cargo hasta el {dd/mm/aaaa})" (en el tile, "Sin cargo hasta el {dd/mm/aaaa} por la cortesía"), Socios activos y Activos con plan usan el límite y el nombre del plan regalado y, si hoy supera su plan propio, sale el aviso "Cuando termine la cortesía queda pasado del límite: tiene {n} socios activos y su plan {plan} permite {m}.". Grupo beta sigue saliendo solo si su plan **propio** es Max. **Tablero:** chip "{n} en cortesía" al lado de "{n} en prueba"; la ayuda de Ingreso mensual (MRR) dice "Lo que GymBrOS cobra por mes en planes activos. Los gimnasios en cortesía no suman." **Facturación:** una factura sin monto cuyo período toca una cortesía (vigente o ya pasada) no se emite: "Ese período toca una cortesía y no se cobra. Si igual querés emitir la factura, escribí el monto a mano (puede ser 0)."; con el monto escrito a mano se emite. La lista de gimnasios no cambia de pantalla (el medidor de socios usa el límite del plan regalado).
- **Función fuera del plan** (`<PlanGate>`, `src/components/plan-gate.tsx`): va en lugar del control, no es un error (ícono + texto, sin `role="alert"`). "**Disponible en el plan {plan}.** {función} no está incluido en tu plan {plan actual}." El dueño ve **Ver planes** (→ `/plan-gymbros`); recepción y entrenador, "Pedile al dueño del gimnasio que cambie de plan.". Si ningún plan la tiene: "Esta función no está disponible en ningún plan por ahora.". La pantalla pregunta con `getGymPlan` (`my_gym_plan`) y `canUse(plan, código)`. Bajar de plan no borra nada: lo ya cargado se sigue viendo, solo se frena crear cosas nuevas. Lo usan Configuración → Sedes (`multi_branch`), Socios e Importar planilla (`member_import`), Planes → Aumento programado (`scheduled_price_increases`), la ficha del socio → Apto físico (`medical_clearance`; el estado y "Ver archivo" se siguen viendo) y Reportes (`csv_export`).
- **Límites del plan (P1):** Reportes muestra "Te quedan N exportaciones hoy." / "Exportaciones sin tope." y, al tope, el texto de `EXPORT_LIMIT_REACHED` en lugar de los links. Equipo muestra la barra "{n} de {max} personas del equipo (cuentan las invitaciones pendientes)" (o "{n} personas · sin tope"), el aviso desde el 90 % y, al tope, "Llegaste al límite de {max} personas del equipo del plan {plan}. Elegí un plan más grande para sumar más." con **Ver planes** en lugar del formulario. Plan GymBrOS suma las barras de Equipo y de Exportaciones de hoy (esta, si hay CSV con tope). Sin CSV en el plan, el banner dice "Podés ver tus datos" en vez de "ver y exportar"; en solo lectura por exceso Free igual exporta (atajo a confirmar con el dueño). El carnet de Free termina con "Hecho con GymBrOS" (texto, sin link).
- **Acceso anticipado y votos (P2):** una función en beta (`plan.features[code].beta`) lleva `<BetaBadge>` ("Beta"). Para un Max fuera del grupo beta, `PlanGate` dice "**Función en prueba.** {función} está en prueba con un grupo de gimnasios. Te avisamos cuando esté disponible para tu plan." (sin **Ver planes**). **Qué construimos** (`/que-construimos`, solo el dueño; el ítem del menú aparece solo si el plan tiene `roadmap_votes`; por la URL sin la función sale `PlanGate`): "Votá las ideas que más te sirven. Tenés 3 votos por trimestre. Los votos nos guían, pero no son un compromiso: no prometemos fechas ni que todas se construyan.", cada idea con **Votar** o "Votada" (ícono, deshabilitado), "Te quedan {n} de 3 votos este trimestre." (en 0 suma "Ya usaste tus 3 votos de este trimestre. ¡Gracias!" y los botones quedan deshabilitados) y "¿Tenés otra idea? Escribinos" (`mailto:` a soporte con asunto, sin cuerpo). Admin: en la ficha de un gimnasio Max, formulario **Grupo beta** (checkbox, motivo y código TOTP); en Planes, **Funciones en beta** con "Poner en beta" / "Sacar del beta" (superadmin, sin motivo; solo "Poner en beta" pide confirmación: "¿Ponés «{función}» en beta? Solo la van a ver los gimnasios Max del grupo beta; al resto se le saca."; republica la landing); **Votos** (`/votos`, superadmin y soporte): selector de trimestre, tabla opción / estado / votos y formulario para crear o editar (solo superadmin), con "Cargá entre 5 y 8 opciones. Cada gimnasio Max tiene 3 votos por trimestre."
- **Informe al dueño (P3):** Reportes suma en la tarjeta Vencido "{n} % de los socios activos" y, al pie, la tarjeta **Informe al dueño**: con la función, "Estos mismos números te llegan por email cada semana o cada mes." y el link **Configurar el informe**; sin ella, `PlanGate` (`owner_report`). **Informe** (`/reportes/informe`, solo el dueño): "Llega a las 9 de la mañana con los mismos números de Reportes. El asunto no lleva montos y el email no incluye nombres de socios.", **Frecuencia** (Semanal, los lunes / Mensual, el día 1 / No enviar; vale para el gimnasio), **Recibirlo en mi email** ("Cada dueño elige si lo recibe. Si apagaste los avisos por email en tu perfil, no te llega.") y **Últimos informes** (los 6 últimos: tipo, período, fecha y ✓ "Enviado", sin cifras). Email `owner_report.v1`: asunto "Tu informe semanal/mensual de {gimnasio}" (sin montos), cobrado, pendiente y vencido hoy, morosidad, altas, bajas, asistencias y socios activos con "+N %" / "-N %" o "sin dato anterior", **Ver en el panel** y cómo darse de baja (pide iniciar sesión). Admin → Operación suma las tareas "Informe al dueño" y "Ciclo del plan".
- **Alertas de caja (P4):** **Alertas** (`/alertas`, solo el dueño; el ítem del menú aparece solo si el plan tiene `cash_alerts`; por la URL sin la función sale `PlanGate`; en beta, `BetaBadge`): "Son patrones para revisar, no acusaciones: puede haber una buena razón. Hablalo con tu equipo. Las alertas no bloquean nada.", la lista de los últimos 90 días con ícono, texto y fecha ("{Nombre} anuló {n} cobros en {días} días.", "Una cuota de {socio} tiene descuentos por el {n} %. El último lo cargó {Nombre}.", "{Nombre} anuló un cobro {n} días después de registrarlo ({socio})."; el socio lleva link a su ficha), vacía "No hay nada para revisar." con ícono, y **Umbrales** ("Anulaciones de una misma persona" n "en" días "días", "Descuentos de más del (%)", "Anulaciones hechas más de" días "días después del cobro", **Guardar umbrales**). Aviso `cash_alert.v1` ("Hay un patrón para revisar") en la app y push, sin email ni nombres; en `/avisos` suma el link **Ver alertas**. Admin → Operación suma la tarea "Alertas de caja". Que el gimnasio le informe a su personal va en la revisión legal (tarea del dueño).
- **Proyección de ingresos (P5):** Reportes suma la tarjeta **Proyección del mes** (siempre del mes en curso, aunque se mire otro rango; sin la función, `PlanGate`; en beta, `BetaBadge`): "Emitido del mes: {$} · Cobrado hasta hoy: {$} · Pendiente: {$}."; con 3 meses cerrados con cuotas, "**Estimación: entre {min} y {max}.**" + "Es una estimación, no una promesa." y `<details>` **Cómo la calculamos** (pendiente, las tres tasas "{r1} %, {r2} % y {r3} %", mínimo con la peor y máximo con la mejor); sin esa historia, "Todavía no hay suficiente historia para estimar. Necesitamos 3 meses cerrados con cuotas."; con una importación en los últimos 4 meses, "Importaste socios hace poco: la estimación puede no ser confiable hasta que pasen unos meses." El informe semanal (`owner_report.v1`) suma "Estimación de este mes: entre {$min} y {$max} (no es una promesa)." si hay rango. La Admin no la ve. La landing la saca sola de "Próximamente" al republicar.
- **Avisos automáticos (P6):** **Avisos automáticos** (`/avisos-automaticos`, solo el dueño; el ítem del menú aparece solo si el plan tiene `auto_rules`; por la URL sin la función sale `PlanGate`; en beta, `BetaBadge`): "Salen solos por la campanita, el email y el celular. Cada socio recibe como mucho uno por semana, solo de 9 a 21, y nunca si su plan está en pausa o dado de baja. El socio puede apagarlos desde su perfil." Tarjetas **Socio que no viene** ("Avisar a los" n "días sin venir", 14 por defecto) y **Socio nuevo que todavía no vino** ("Avisar a los" n "días del alta, si todavía no vino", 7), cada una con **Activada** (apagada hasta que el dueño la prende), **Mensaje** ("Podés usar {nombre} y {dias}. No escribas montos, datos de salud ni links."), "Así lo ve el socio:" con el nombre Martina y **Guardar**; y **La cuota vence en N días** ("Siempre activo: es un aviso de cuenta y el socio no lo puede apagar. Hoy sale {n} días antes. Cambialo en Configuración."). La ficha del socio (dueño y recepción) suma **Avisos automáticos enviados** (los 10 últimos: fecha y "Te esperamos" o "Bienvenida", sin el texto; solo si hay). `/perfil` suma "Avisos para motivarte a venir (por ejemplo, si hace días que no venís)" con "Los recordatorios de tus cuotas te llegan siempre." `/avisos` muestra el mensaje del dueño debajo del título ("Te esperamos en el gimnasio" / "Te damos la bienvenida"). Emails `auto_inactive.v1` ("Te esperamos en {gimnasio}") y `auto_welcome.v1` ("Bienvenida a {gimnasio}") con el mensaje y **Abrir la app**. Admin → Operación suma la tarea "Avisos automáticos" (solo cantidades).
- **Landing → Precios:** cada plan muestra lo incluido (sale de la base al publicar: la base común en Free, "Todo lo de {plan anterior}", equipo, exportaciones y las funciones nuevas) y, si hay, **Próximamente** sin fechas (se edita en Admin → Landing, por plan; lo que ya está incluido sale solo). Dice "Todo lo de {plan anterior}" solo si el plan tiene todas las funciones del anterior; si le falta alguna, lista todo lo que incluye (así se ve lo que se quitó). Lo publicado se ve en la landing en **hasta un minuto**, a la primera recarga. Admin → Planes avisa si la landing publicada no coincide con los planes.
- **Admin → Planes** (`/planes`, edita solo el superadmin): **Funciones incluidas**, **Límites y precio** y **Funciones en beta** se guardan por separado y **ninguno pide motivo** (en la auditoría queda "Cambio desde Planes (sin motivo)"; el resto de la Admin lo sigue pidiendo, salvo la **Cortesía** de la ficha del gimnasio). Bajo **Precio por mes**: "Escribilo sin $ ni coma de miles: 60000 o 60.000. Vale para las facturas que emitas desde ahora: las ya emitidas no cambian y los gimnasios con precio especial siguen con el suyo." Al guardar: "Plan guardado: {monto} por mes. La landing lo muestra en hasta un minuto." (el monto como quedó guardado, por ejemplo "$ 60.000,00") / "Funciones guardadas. La landing lo muestra en hasta un minuto." / "La función quedó en beta." o "La función salió del beta." + "La landing lo muestra en hasta un minuto."; si la landing no se pudo republicar, "…pero la landing no se actualizó. Publicala desde «Landing»." Un error ("Precio inválido…") no borra lo tipeado.

### 2.8 Llaves de acceso

La llave (huella, cara o PIN del dispositivo) reemplaza a la contraseña, **nunca al código**: quien tiene la verificación en dos pasos lo sigue escribiendo, y la Admin lo pide siempre.

- **App, `/login`:** botón **Entrar con llave de acceso**, debajo de "Entrar con Google". No se muestra si el navegador no tiene llaves de acceso. Cerrar el cartel del navegador no muestra ningún error. Al entrar va a `next` o a su inicio; el staff con segundo factor cae en `/seguridad/mfa`.
- **App, `/perfil`:** sección **Llaves de acceso**, después de "Verificación en dos pasos": "Con una llave entrás con la huella, la cara o el PIN de tu dispositivo, sin escribir la contraseña. Si tenés la verificación en dos pasos, igual te vamos a pedir el código." Campo opcional **Nombre de la llave** (hasta 60 caracteres; vacío queda "Llave de acceso") y **Agregar llave de acceso**. Cada llave muestra su nombre, "Agregada el dd/mm/aaaa", "Último uso: dd/mm/aaaa" o "Sin usar todavía", y **Quitar** (nombre accesible "Quitar llave {nombre}"), que confirma con "¿Quitás la llave «{nombre}»? No vas a poder entrar más con ella.". Sin llaves: "Todavía no tenés llaves de acceso.". Al terminar, `role="status"`: "Llave de acceso agregada." / "Llave de acceso quitada.". Con segundo factor y la sesión sin el código: "Para agregar o quitar una llave de acceso primero tenés que ingresar el código de la verificación en dos pasos." con el link **Ingresar el código** (`/seguridad/mfa?next=/perfil`). Si el proyecto no las tiene activadas: "Las llaves de acceso todavía no están disponibles.".
- **Aviso al agregar una llave** (`passkey_added.v1`): en `/avisos`, "Se agregó una llave de acceso a tu cuenta", "Si no fuiste vos, quitala y cambiá tu contraseña." y el link **Ver mis llaves de acceso** (`/perfil`); el email lleva ese mismo asunto y el push dice lo de siempre.
- **Recuperar la contraseña:** al guardar la nueva en `/auth/reset` se quitan todas las llaves de la cuenta (cambiarla desde `/configuracion` de la Admin, con el código, no las quita). Si no se pudo, la contraseña queda cambiada igual y la persona llega a `/perfil?llaves=pendientes` con el aviso "Cambiamos tu contraseña, pero no pudimos quitar tus llaves de acceso. Quitalas desde Perfil." y los links **Ver mis llaves** y **Continuar**.
- **Admin, `/login`:** botón **Entrar con llave de acceso**, debajo del formulario, con "Después igual te pedimos el código del segundo factor. La llave se agrega acá adentro, en Configuración.". Entra con una llave de la cuenta (agregada en la Admin o en la App) y sigue en `/mfa`. Cualquier falla muestra un único mensaje genérico.
- **Admin, `/configuracion`** (§1), sección **Llaves de acceso** de la propia cuenta: "Con una llave entrás con la huella, la cara o el PIN de tu dispositivo, sin escribir la contraseña. Reemplaza a la contraseña, no al segundo factor: después igual te pedimos el código." La lista, **Quitar** (con su confirmación), "Todavía no tenés llaves de acceso." y los `role="status"` son los mismos de la App. Para agregar: **Nombre de la llave** (opcional, hasta 60) y **Código de tu app** (6 números, siempre uno nuevo) + **Agregar llave de acceso**. Quitar no pide código. Sin soporte: "Tu navegador no soporta llaves de acceso.". Si se cierra el cartel del navegador no hay error: `role="status"` "No se agregó ninguna llave. Para probar de nuevo, escribí un código nuevo.". Si el dispositivo ya tiene una: "Este dispositivo ya tiene una llave de acceso de tu cuenta.".
- **Admin, confirmar con la llave:** cada formulario que pide **Código de tu app** (acciones de `/gimnasios/[id]`, `/equipo`, `/emergencia` y la contraseña de `/configuracion`) muestra además **O confirmá con tu llave de acceso**. Primero revisa el resto del formulario (motivo, etc.); después pide la huella, la cara o el PIN y envía el formulario sin código. Agregar una llave nueva sigue pidiendo el código. Errores: "No pudimos confirmar con esa llave de acceso. Probá de nuevo o usá el código." (llave de otra cuenta, firma inválida o sin PIN/huella), "No pudimos usar la llave de acceso. Probá de nuevo o usá el código." y "Ahora no podemos usar la llave de acceso. Confirmá con el código.". Si se cierra el cartel del navegador no hay error. Sin soporte de llaves en el navegador, el botón no aparece.

---

## 3. Inicio del panel ("Hoy")

Tarjetas (sin gráficos):

- Ingresos de hoy (check-ins);
- Cobrado hoy (dueño y recepción);
- Cuotas que vencen hoy;
- Socios con cuota vencida;
- Aptos que vencen en 30 días;
- Solicitudes pendientes.

Debajo: los últimos 10 check-ins y los últimos 10 cobros. El entrenador solo ve los check-ins.

---

## 4. Textos clave (usar tal cual)

| Lugar                | Texto                                                                                                                                                      |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login, error         | "Email o contraseña incorrectos."                                                                                                                          |
| Recuperar            | "Si el email está registrado, te mandamos un link para crear una contraseña nueva."                                                                        |
| Onboarding, teléfono | "Tu teléfono es obligatorio. El gimnasio lo usa para contactarte; nunca lo compartimos con otros gimnasios."                                               |
| Mayor de edad        | "Soy mayor de 18 años." · Ayuda: "Por ahora la app es para mayores de edad. Si sos menor, el gimnasio te registra igual desde la recepción."               |
| MFA                  | "Verificación en dos pasos" · "Escribí el código de 6 números que muestra tu app de autenticación."                                                        |
| Llaves de acceso     | "Entrar con llave de acceso" · "Agregar llave de acceso" · "Llave de acceso agregada." · "Llave de acceso quitada." · "Todavía no tenés llaves de acceso." |
| Límite del plan      | "Llegaste al límite de {n} socios activos del plan {plan}. Los socios que ya tenés siguen funcionando normal. Para sumar más, pasate al plan {siguiente}." |
| Gimnasio suspendido  | "Tu gimnasio está suspendido en GymBrOS. Podés ver y exportar tus datos, pero no cargar cambios. Escribinos a {email}."                                    |
| Ver teléfono         | "Ver completo" (y debajo, chico: "Queda registrado quién lo vio")                                                                                          |
| Comprobante          | "Comprobante interno de GymBrOS. No es una factura."                                                                                                       |
| Push en iPhone       | "Para recibir avisos en iPhone, primero instalá la app: tocá Compartir y después 'Agregar a inicio'."                                                      |
| Semáforo             | Verde "Al día" · Amarillo "Vence pronto" · Rojo "Vencida o sin plan"                                                                                       |

---

## 5. Reglas de interfaz

- **Montos:** `$ 15.000,50` (formato es-AR). En los campos de monto se acepta "15000", "15.000" o "15000,50"; se normaliza con `toAmountString` en el servidor.
- **Fechas:** `dd/mm/aaaa`; las relativas solo como apoyo ("hace 3 días").
- **Teléfono enmascarado:** `+54 9 •••• ••56 78`, con los últimos 4 dígitos de `phone_hint`.
- **Confirmaciones:** acciones irreversibles (anular, dar de baja, suspender) con un diálogo que repite qué va a pasar y pide el motivo cuando corresponde.
- **Tablet y celular de recepción:** objetivos táctiles de 44 px o más (en el celular, también los campos, con letra de 16 px); el buscador con foco al entrar; el teclado numérico (`inputMode="decimal"`) en los montos.
- **Accesibilidad:** labels en todos los campos, foco visible, contraste AA, el semáforo nunca solo por color y `aria-live="polite"` en el kiosco y en los resultados de cobro.
- **Rendimiento:** listas paginadas (30 por página); búsqueda con debounce de 300 ms; nada de cargar todos los socios en el cliente.
