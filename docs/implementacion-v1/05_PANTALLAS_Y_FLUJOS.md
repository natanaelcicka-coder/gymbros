# 05 · Pantallas, rutas y flujos

> Tono: **español rioplatense, voseo, claro y corto**. Sin tecnicismos para el usuario ("verificación en dos pasos", no "TOTP").
> Diseño: shadcn/ui + Tailwind v4, tokens de `packages/ui` (negro + lima) hasta que haya marca, con tema **Claro por defecto** y **Oscuro / Automático** a elección (§1, «En el celular»). **Mobile-first** para el deportista; el panel y la Admin funcionan **como app en el celular** (debajo de 768 px, §1, «En el celular») y en **tablet y escritorio** quedan como siempre; **pantalla completa** para el kiosco.
> Estados obligatorios en cada pantalla con datos: **cargando** (skeleton), **vacío** (con la acción siguiente), **error** (mensaje de `toUserError` + reintentar).

---

## 1. Mapa de rutas

### GymBrOS App (`apps/app`)

| Ruta                                                      | Quién                                                      | Contenido                                                                                                                                                                                                   |
| --------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                       | público                                                    | Portada mínima: qué es, "Ingresar", "Soy dueño de un gimnasio" (→ `/signup?next=/panel/nuevo`)                                                                                                              |
| `/login` · `/signup` · `/forgot-password`                 | público                                                    | Email y contraseña + "Continuar con Google"                                                                                                                                                                 |
| `/auth/callback` · `/auth/confirm` · `/auth/reset`        | público                                                    | Route Handlers / nueva contraseña                                                                                                                                                                           |
| `/legal/terminos` · `/legal/privacidad`                   | público                                                    | Textos del abogado (provisorios con aviso "Borrador")                                                                                                                                                       |
| `/onboarding`                                             | logueado                                                   | Nombre, mayor de 18, términos, teléfono y **Tu figura** (Femenino / Masculino, para Mi progreso; ayuda: "Lo usamos para armar tu figura 3D en Mi progreso. Solo lo ves vos y no se puede cambiar después."). Al dueño que sigue a crear su gimnasio (`next=/panel/nuevo`) no se le pide: la elige al abrir Mi progreso |
| `/seguridad/mfa`                                          | logueado                                                   | Activar o verificar la verificación en dos pasos                                                                                                                                                            |
| `/inicio`                                                 | deportista                                                 | Sus gimnasios con semáforo y próxima cuota. Accesos rápidos: Mis cuotas · **Mi progreso** · Cómo renovar · Otro gimnasio. Vacío: "Pedile a tu gimnasio el link o el QR para sumarte"                        |
| `/g/[slug]`                                               | deportista                                                 | Membresías, próxima cuota, historial, **Cómo pagar**                                                                                                                                                        |
| `/carnet`                                                 | deportista                                                 | Carnet del socio con la pantalla siempre prendida; en el celular es la pestaña del centro                                                                                                                   |
| `/cuotas`                                                 | deportista                                                 | Todas sus cuotas, de todos sus gimnasios                                                                                                                                                                    |
| `/progreso`                                               | todos (cada uno ve solo lo suyo)                           | **Mi progreso**: medidas corporales, figura 3D, estimaciones e historial (§2.8). No es pestaña: se entra por Inicio y por Perfil                                                                            |
| `/progreso/recordatorio.ics`                              | logueado                                                   | Route Handler: descarga `mis-medidas.ics` con el recordatorio de volver a medirse (sin datos personales)                                                                                                    |
| `/avisos`                                                 | todos                                                      | Bandeja de avisos                                                                                                                                                                                           |
| `/perfil`                                                 | todos                                                      | Entrada a **Mi progreso**, nombre, teléfono, avisos (push, email y motivación), seguridad, sesiones, **Apariencia** (tema)                                                                                  |
| `/i/[token]`                                              | deportista                                                 | Aceptar la invitación personal                                                                                                                                                                              |
| `/j/[token]`                                              | deportista                                                 | Pedir ingreso a un gimnasio (QR genérico)                                                                                                                                                                   |
| `/c/[token]`                                              | deportista                                                 | Resultado del check-in                                                                                                                                                                                      |
| `/equipo/aceptar/[token]`                                 | staff                                                      | Aceptar la invitación al equipo                                                                                                                                                                             |
| `/panel`                                                  | staff                                                      | Elegir gimnasio (o redirige si hay uno solo)                                                                                                                                                                |
| `/panel/nuevo`                                            | logueado (código si ya activó el MFA)                      | Crear gimnasio                                                                                                                                                                                              |
| `/panel/[slug]`                                           | staff                                                      | **Hoy** (inicio del panel)                                                                                                                                                                                  |
| `/panel/[slug]/socios` · `/nuevo` · `/importar` · `/[id]` | dueño, recepción (entrenador: solo lista y ficha reducida) | Socios, con filtro por semáforo (`?filtro=`, §1, «En el celular»)                                                                                                                                           |
| `/panel/[slug]/cobros/registrar`                          | dueño, recepción                                           | Registrar cobro; sin `?socio=`, el buscador "¿A quién le cobrás?"                                                                                                                                           |
| `/panel/[slug]/morosos` · `/en-riesgo`                    | dueño, recepción                                           | Listas para actuar                                                                                                                                                                                          |
| `/panel/[slug]/checkin`                                   | dueño, recepción                                           | Kiosco con el QR rotativo                                                                                                                                                                                   |
| `/panel/[slug]/solicitudes`                               | dueño, recepción                                           | Solicitudes de ingreso + QR del gimnasio                                                                                                                                                                    |
| `/panel/[slug]/planes`                                    | dueño                                                      | Planes, precios y aumentos                                                                                                                                                                                  |
| `/panel/[slug]/reportes`                                  | dueño                                                      | Números del período + exportar                                                                                                                                                                              |
| `/panel/[slug]/reportes/informe`                          | dueño (Max)                                                | Informe al dueño: frecuencia, recibirlo en mi email y últimos envíos                                                                                                                                        |
| `/panel/[slug]/alertas`                                   | dueño (Max)                                                | Alertas de caja de los últimos 90 días y umbrales                                                                                                                                                           |
| `/panel/[slug]/avisos-automaticos`                        | dueño (Max)                                                | Reglas "Socio que no viene" y "Socio nuevo que todavía no vino", y el aviso de cuota (solo lectura)                                                                                                         |
| `/panel/[slug]/equipo`                                    | dueño                                                      | Staff e invitaciones                                                                                                                                                                                        |
| `/panel/[slug]/configuracion`                             | dueño                                                      | Datos, cómo pagan los socios, recargos, sucursales                                                                                                                                                          |
| `/panel/[slug]/plan-gymbros`                              | dueño                                                      | Plan SaaS, uso, **Elegí tu plan**, código de promoción y facturas de GymBrOS                                                                                                                                |
| `/panel/[slug]/que-construimos`                           | dueño (Max)                                                | Votar qué construimos después (3 votos por trimestre)                                                                                                                                                       |
| `/panel/[slug]/mas`                                       | staff (celular)                                            | **Más**: lo que no es pestaña, tus gimnasios y tu cuenta (§1, «En el celular»)                                                                                                                              |

### GymBrOS Admin (`apps/admin`)

`/login` · `/mfa` · `/` (dashboard) · `/gimnasios` · `/gimnasios/[id]` · `/facturacion` · `/planes` · `/votos` · `/usuarios` · `/auditoria` · `/emergencia` · `/equipo` · `/estado` · `/operacion` · `/modelo-3d` · `/mas` (solo en el celular)

`/modelo-3d` (menú Sistema → **Modelo 3D**, todo el equipo) es la vista previa de **Mi progreso** con datos de ejemplo: el mismo visor, los mismos cálculos y los mismos controles de la app (medidas y **Ajustá tu figura**), con estado local. **Volver a los valores de ejemplo** y cambiar Femenino / Masculino también vuelven los ajustes de forma a normal. No lee ni guarda nada (04 T60).

`/estado` muestra de un vistazo si todo anda: semáforo general, chequeos (base, app pública, tareas programadas, cola de avisos, Sentry), errores por hora de las últimas 24 h y los errores sin resolver de Sentry.

Todas con `noindex`, sin scripts de terceros y con la barra superior en **color distinto** a la app (por ejemplo, rojo oscuro) y la leyenda "ADMIN", para no confundirlas nunca.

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

**Tema:** "Tema: Claro / Oscuro / Automático" en `/perfil` (sección **Apariencia**) y en **Más** del panel y de la Admin. **Por defecto, Claro**; Automático sigue al celular. Se guarda en la cookie `gb-theme` (sin datos personales) y el color de la barra del sistema sigue al tema.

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
- **Banner del panel** (ícono + texto, en este orden): suspendido → solo lectura por exceso → aviso por exceso (7 días) → prueba por vencer (≤ 7 días, solo al dueño). El dueño ve el link **Elegí tu plan**; recepción y entrenador ven "Avisale al dueño del gimnasio.". En solo lectura se puede ver, exportar y dar de baja socios; Socios y Cobrar dicen "solo lectura" en vez de "suspendido".
- **Función fuera del plan** (`<PlanGate>`, `src/components/plan-gate.tsx`): va en lugar del control, no es un error (ícono + texto, sin `role="alert"`). "**Disponible en el plan {plan}.** {función} no está incluido en tu plan {plan actual}." El dueño ve **Ver planes** (→ `/plan-gymbros`); recepción y entrenador, "Pedile al dueño del gimnasio que cambie de plan.". Si ningún plan la tiene: "Esta función no está disponible en ningún plan por ahora.". La pantalla pregunta con `getGymPlan` (`my_gym_plan`) y `canUse(plan, código)`. Bajar de plan no borra nada: lo ya cargado se sigue viendo, solo se frena crear cosas nuevas. Lo usan Configuración → Sedes (`multi_branch`), Socios e Importar planilla (`member_import`), Planes → Aumento programado (`scheduled_price_increases`), la ficha del socio → Apto físico (`medical_clearance`; el estado y "Ver archivo" se siguen viendo) y Reportes (`csv_export`).
- **Límites del plan (P1):** Reportes muestra "Te quedan N exportaciones hoy." / "Exportaciones sin tope." y, al tope, el texto de `EXPORT_LIMIT_REACHED` en lugar de los links. Equipo muestra la barra "{n} de {max} personas del equipo (cuentan las invitaciones pendientes)" (o "{n} personas · sin tope"), el aviso desde el 90 % y, al tope, "Llegaste al límite de {max} personas del equipo del plan {plan}. Elegí un plan más grande para sumar más." con **Ver planes** en lugar del formulario. Plan GymBrOS suma las barras de Equipo y de Exportaciones de hoy (esta, si hay CSV con tope). Sin CSV en el plan, el banner dice "Podés ver tus datos" en vez de "ver y exportar"; en solo lectura por exceso Free igual exporta (atajo a confirmar con el dueño). El carnet de Free termina con "Hecho con GymBrOS" (texto, sin link).
- **Acceso anticipado y votos (P2):** una función en beta (`plan.features[code].beta`) lleva `<BetaBadge>` ("Beta"). Para un Max fuera del grupo beta, `PlanGate` dice "**Función en prueba.** {función} está en prueba con un grupo de gimnasios. Te avisamos cuando esté disponible para tu plan." (sin **Ver planes**). **Qué construimos** (`/que-construimos`, solo el dueño; el ítem del menú aparece solo si el plan tiene `roadmap_votes`; por la URL sin la función sale `PlanGate`): "Votá las ideas que más te sirven. Tenés 3 votos por trimestre. Los votos nos guían, pero no son un compromiso: no prometemos fechas ni que todas se construyan.", cada idea con **Votar** o "Votada" (ícono, deshabilitado), "Te quedan {n} de 3 votos este trimestre." (en 0 suma "Ya usaste tus 3 votos de este trimestre. ¡Gracias!" y los botones quedan deshabilitados) y "¿Tenés otra idea? Escribinos" (`mailto:` a soporte con asunto, sin cuerpo). Admin: en la ficha de un gimnasio Max, formulario **Grupo beta** (checkbox, motivo y código TOTP); en Planes, **Funciones en beta** con "Poner en beta" / "Sacar del beta" (superadmin, con motivo; republica la landing); **Votos** (`/votos`, superadmin y soporte): selector de trimestre, tabla opción / estado / votos y formulario para crear o editar (solo superadmin), con "Cargá entre 5 y 8 opciones. Cada gimnasio Max tiene 3 votos por trimestre."
- **Informe al dueño (P3):** Reportes suma en la tarjeta Vencido "{n} % de los socios activos" y, al pie, la tarjeta **Informe al dueño**: con la función, "Estos mismos números te llegan por email cada semana o cada mes." y el link **Configurar el informe**; sin ella, `PlanGate` (`owner_report`). **Informe** (`/reportes/informe`, solo el dueño): "Llega a las 9 de la mañana con los mismos números de Reportes. El asunto no lleva montos y el email no incluye nombres de socios.", **Frecuencia** (Semanal, los lunes / Mensual, el día 1 / No enviar; vale para el gimnasio), **Recibirlo en mi email** ("Cada dueño elige si lo recibe. Si apagaste los avisos por email en tu perfil, no te llega.") y **Últimos informes** (los 6 últimos: tipo, período, fecha y ✓ "Enviado", sin cifras). Email `owner_report.v1`: asunto "Tu informe semanal/mensual de {gimnasio}" (sin montos), cobrado, pendiente y vencido hoy, morosidad, altas, bajas, asistencias y socios activos con "+N %" / "-N %" o "sin dato anterior", **Ver en el panel** y cómo darse de baja (pide iniciar sesión). Admin → Operación suma las tareas "Informe al dueño" y "Ciclo del plan".
- **Alertas de caja (P4):** **Alertas** (`/alertas`, solo el dueño; el ítem del menú aparece solo si el plan tiene `cash_alerts`; por la URL sin la función sale `PlanGate`; en beta, `BetaBadge`): "Son patrones para revisar, no acusaciones: puede haber una buena razón. Hablalo con tu equipo. Las alertas no bloquean nada.", la lista de los últimos 90 días con ícono, texto y fecha ("{Nombre} anuló {n} cobros en {días} días.", "Una cuota de {socio} tiene descuentos por el {n} %. El último lo cargó {Nombre}.", "{Nombre} anuló un cobro {n} días después de registrarlo ({socio})."; el socio lleva link a su ficha), vacía "No hay nada para revisar." con ícono, y **Umbrales** ("Anulaciones de una misma persona" n "en" días "días", "Descuentos de más del (%)", "Anulaciones hechas más de" días "días después del cobro", **Guardar umbrales**). Aviso `cash_alert.v1` ("Hay un patrón para revisar") en la app y push, sin email ni nombres; en `/avisos` suma el link **Ver alertas**. Admin → Operación suma la tarea "Alertas de caja". Que el gimnasio le informe a su personal va en la revisión legal (tarea del dueño).
- **Proyección de ingresos (P5):** Reportes suma la tarjeta **Proyección del mes** (siempre del mes en curso, aunque se mire otro rango; sin la función, `PlanGate`; en beta, `BetaBadge`): "Emitido del mes: {$} · Cobrado hasta hoy: {$} · Pendiente: {$}."; con 3 meses cerrados con cuotas, "**Estimación: entre {min} y {max}.**" + "Es una estimación, no una promesa." y `<details>` **Cómo la calculamos** (pendiente, las tres tasas "{r1} %, {r2} % y {r3} %", mínimo con la peor y máximo con la mejor); sin esa historia, "Todavía no hay suficiente historia para estimar. Necesitamos 3 meses cerrados con cuotas."; con una importación en los últimos 4 meses, "Importaste socios hace poco: la estimación puede no ser confiable hasta que pasen unos meses." El informe semanal (`owner_report.v1`) suma "Estimación de este mes: entre {$min} y {$max} (no es una promesa)." si hay rango. La Admin no la ve. La landing la saca sola de "Próximamente" al republicar.
- **Avisos automáticos (P6):** **Avisos automáticos** (`/avisos-automaticos`, solo el dueño; el ítem del menú aparece solo si el plan tiene `auto_rules`; por la URL sin la función sale `PlanGate`; en beta, `BetaBadge`): "Salen solos por la campanita, el email y el celular. Cada socio recibe como mucho uno por semana, solo de 9 a 21, y nunca si su plan está en pausa o dado de baja. El socio puede apagarlos desde su perfil." Tarjetas **Socio que no viene** ("Avisar a los" n "días sin venir", 14 por defecto) y **Socio nuevo que todavía no vino** ("Avisar a los" n "días del alta, si todavía no vino", 7), cada una con **Activada** (apagada hasta que el dueño la prende), **Mensaje** ("Podés usar {nombre} y {dias}. No escribas montos, datos de salud ni links."), "Así lo ve el socio:" con el nombre Martina y **Guardar**; y **La cuota vence en N días** ("Siempre activo: es un aviso de cuenta y el socio no lo puede apagar. Hoy sale {n} días antes. Cambialo en Configuración."). La ficha del socio (dueño y recepción) suma **Avisos automáticos enviados** (los 10 últimos: fecha y "Te esperamos" o "Bienvenida", sin el texto; solo si hay). `/perfil` suma "Avisos para motivarte a venir (por ejemplo, si hace días que no venís)" con "Los recordatorios de tus cuotas te llegan siempre." `/avisos` muestra el mensaje del dueño debajo del título ("Te esperamos en el gimnasio" / "Te damos la bienvenida"). Emails `auto_inactive.v1` ("Te esperamos en {gimnasio}") y `auto_welcome.v1` ("Bienvenida a {gimnasio}") con el mensaje y **Abrir la app**. Admin → Operación suma la tarea "Avisos automáticos" (solo cantidades).
- **Landing → Precios:** cada plan muestra lo incluido (sale de la base al publicar: la base común en Free, "Todo lo de {plan anterior}", equipo, exportaciones y las funciones nuevas) y, si hay, **Próximamente** sin fechas (se edita en Admin → Landing, por plan; lo que ya está incluido sale solo). Admin → Planes avisa si la landing publicada no coincide con los planes.

### 2.8 Mi progreso (`/progreso`)

Las medidas son de la **persona**, no del gimnasio: solo ella las carga y las ve (ni el staff ni la Admin leen nada), van cifradas por campo y no dependen del plan. La pantalla tiene tres estados:

1. **Sin figura elegida** (quien ya tenía cuenta o entró como dueño): tarjeta **Elegí tu figura** ("Con eso armamos tu figura 3D y estimamos tu grasa y tu músculo. Solo lo ves vos. Una vez elegida no se puede cambiar.") con dos botones grandes, **Femenino** y **Masculino**. Como la figura no se cambia después (decisión del dueño del 14/11/2026), tocar uno pide confirmación en dos pasos: "Elegiste Femenino. Después no se puede cambiar." → **Confirmar** / **Volver** (el foco va a **Confirmar**; **Volver** lo devuelve al botón elegido). Si la figura ya estaba elegida (por ejemplo, desde otra pestaña): "Tu figura ya quedó elegida y no se puede cambiar.".
2. **Sin consentimiento vigente:** tarjeta **Antes de empezar** con el texto "Tus medidas son tuyas. Se guardan cifradas y solo vos las ves: ni tu gimnasio ni el equipo de GymBrOS las ven en sus paneles. Las usamos para armar tu figura 3D y mostrarte tu evolución. Podés borrar una medición o dejar de usar Mi progreso cuando quieras; en ese momento se borran todas. El IMC, la grasa y el músculo que te mostramos son una estimación a partir de tus medidas, no un resultado clínico comprobado: para un valor preciso, consultá a un nutricionista." y el botón **Acepto y empiezo**. Si cambia el texto, sube `BODY_CONSENT_VERSION` y se vuelve a pedir. A quien ya tenía mediciones de la versión anterior, debajo del botón se le avisa cuántas tiene ("Ya tenés N mediciones guardadas. Si no querés seguir, podés borrarlas ahora.") y se le ofrece **Dejar de usar Mi progreso y borrar mis medidas**: borrar lo propio no exige aceptar el texto nuevo.
3. **Principal** (en escritorio, la figura a la izquierda y los datos a la derecha):
   - Cartel lima "Toca actualizar tus medidas para registrar tu avance" con el enlace **Cargar mis medidas**, solo si ya pasó el intervalo desde la última medición. Se calcula al abrir la pantalla: no hay cron ni push.
   - **Figura 3D** (Three.js, cargada con `next/dynamic` solo en esta pantalla), con **Frente / Perfil / Espalda** y la comparación **Solo actual / Superpuesto / Lado a lado** contra el estado inicial (la primera medición guardada). Sin mediciones, la comparación está deshabilitada y lo dice. **Qué cambia en el modelo** es una fila de pastillas (una por medida) pegada a la figura: al tocar una, resalta su zona y dice cuál es. Si el navegador no tiene WebGL, o el visor no carga o falla, un texto lo avisa ("No pudimos mostrar la figura 3D en este navegador…") y el resto funciona igual. En el celular la figura es más baja y queda fija arriba mientras se cargan las medidas, con el IMC y la grasa encima (arriba a la izquierda, para no tapar los pies; no van durante la comparación, donde arriba están la leyenda y los rótulos), para ver el cambio al mover cada control. En **Superpuesto** el contorno del estado inicial marca solo la silueta del cuerpo: en la cabeza, las manos y los pies, solo el borde de afuera. La pastilla **Peso** dice "Todo el cuerpo: no tiene una zona propia" (no resalta nada).
   - **Tus números:** IMC con su categoría (ícono + texto), grasa estimada (% y kg), músculo estimado (kg y %) y masa magra estimada. **Regla del dueño (14/11/2026): estos números van SIEMPRE con el aviso `BODY_ESTIMATE_NOTICE` de `@gymbros/core` a la vista** ("Estos números son una estimación a partir de tus medidas. No son un resultado clínico comprobado: para un valor preciso, consultá a un nutricionista."): en Tus números, debajo del historial, en el consentimiento y en la vista previa de la Admin; sobre la figura del celular llevan "(estimado)". Cambian en vivo al mover los controles, sin guardar. Sin ninguna medición guardada los valores son de ejemplo: lo dice un aviso ("Son valores de ejemplo. Cargá tus medidas y guardalas para ver los tuyos.") y el IMC muestra "Valor de ejemplo" en vez de la categoría.
   - **Mis medidas:** altura, peso, cuello, pecho, brazo, panza y espalda, cada una con deslizador, campo numérico y cómo medirse; **Ajustá tu figura** (el punto que sigue); **Fecha de la medición** (hoy por defecto, sirve para cargar una vieja), **Nota (opcional)** (280) y **Guardar medición** (en el celular, fijo arriba de la barra de pestañas). Una medición por día: si ya hay una con esa fecha y guardar la cambiaría (una medida o un ajuste de forma), avisa que la reemplaza. El resultado ("Medición guardada." o el error) sale pegado al botón. Al guardar, la nota se vacía y la fecha vuelve a hoy; si el guardado falla, lo escrito queda.
   - **Ajustá tu figura** (pedido del dueño del 14/11/2026; dentro del formulario de Mis medidas, después de las siete medidas): "Estos ajustes solo cambian cómo se ve tu figura. No cambian tus medidas ni tus números. Los de pecho y abdomen se notan mejor de perfil." Cuatro grupos, **Pecho**, **Abdomen**, **Brazos** y **Piernas**, cada uno con dos deslizadores, **Músculo** y **Grasa**, de cinco niveles: "Mucho menos", "Menos", "Normal" (lo que el modelo deduce solo de las medidas), "Más" y "Mucho más". Cada deslizador lleva las marcas "Menos" y "Más" en los extremos y el nivel elegido escrito al lado (el lector de pantalla lo escucha en el deslizador). Para el lector de pantalla cada deslizador se llama con su zona ("Músculo de brazos", "Grasa de abdomen"), igual que en el error del servidor. **Volver a normal** pone los ocho en "Normal" (deshabilitado si ya lo están) y deja el foco en el título. Los ajustes se guardan con cada medición, dentro del mismo cifrado (03 §5.12): la pantalla arranca con los de la última medición guardada, y la comparación usa los de cada medición (el actual, los del borrador; el inicial, los de la primera medición; en la Admin el inicial va sin ajustes). En la figura, en pecho, abdomen y brazos el ajuste cambia la forma con el mismo perímetro medido (lo que mide el maniquí sigue siendo lo cargado); en las piernas, que no se miden, cambia el volumen, hasta un 12 % del contorno en los extremos. Más músculo llena y marca la forma (pectoral, abdomen plano con relieve, hombro y bíceps, cuádriceps y gemelos); menos la afina y la aplana. Más grasa la redondea y suaviza el relieve (panza hacia adelante y algo hacia abajo, costados, parte de atrás del brazo, muslos y rodillas); menos la deja más seca y definida. En la figura femenina la grasa del pecho cambia el volumen del busto de forma discreta. El músculo del abdomen cambia la silueta (bajo vientre más plano y flancos más llenos), no dibuja abdominales; en un cuerpo con mucha panza la forma casi no marca el relieve. Al enfocar o tocar un ajuste, su zona se resalta en la figura igual que con las medidas (brazos: del hombro a la muñeca; piernas: de la ingle al tobillo). En el celular la figura sigue fija arriba mientras se mueven. Componente `BodyShapeFields` de `@gymbros/ui`.
   - **Historial:** pastillas Peso · IMC · Panza · Brazo · Pecho · Grasa · Músculo, gráfico de línea y tabla de la más nueva a la más vieja con la diferencia contra la anterior (flecha + signo) y **Borrar** con confirmación ("¿Borrar la del dd/mm/aaaa?" → **Sí, borrar**). Al borrar, avisa "Borramos la medición del dd/mm/aaaa." y el foco va al título. Vacío: "Todavía no guardaste ninguna medición." Si alguna fila no se puede leer: "No pudimos leer N registros.", con la fecha de cada uno (hasta 5 a la vez) y su **Borrar**; volver a cargar la medición de ese día también lo reemplaza.
   - **Recordatorio:** **Cada mes / Cada 2 meses**, "Tu próximo control: dd/mm/aaaa" (vencido: "Tu control era el dd/mm/aaaa: ya te toca medirte.") y **Agregar a mi calendario** (descarga el `.ics`; si el día es 29, 30 o 31 aclara que en el calendario queda el 28).
   - **Ajustes:** solo **Dejar de usar Mi progreso y borrar mis medidas** (la figura no se cambia: no hay opción para eso) ("¿Seguro? Se borran todas tus mediciones y no se pueden recuperar." → **Sí, borrar todo**), que retira el consentimiento.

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
