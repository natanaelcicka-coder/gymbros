# GymBrOS en el celular como app (plan de diseño, 13/11/2026)

> Dirección visual: tema oscuro de la marca (tokens `.dark` de `packages/ui/src/styles.css`) + lima, inspirado en `referencias-mobile/`. Maqueta: artifact "GymBrOS en el celular". Las decisiones abiertas del dueño están en §8.


Base: la propuesta ganadora, "barra inferior + header compacto + ajustes de PWA (cambio mínimo)", con los injertos del juez. Todo lo nuevo vale **solo debajo de `md` (768 px)**. Desde `md`, el escritorio y la tablet quedan como hoy.

Revisé en el repo, antes de escribir:
- El `NAV` del panel (`apps/app/src/app/(business)/panel/[slug]/layout.tsx:28-41`) tiene 13 ítems con `roles`.
- `GROUPS` vive en `apps/admin/src/components/admin-nav.tsx`, que es un archivo `'use client'`. Tiene 13 ítems y ningún campo de rol.
- Los roles de la Admin son `superadmin`, `finance`, `support`, `content_editor`, `content_reviewer` y `readonly` (`apps/admin/src/app/(admin)/layout.tsx:5-12`).
- `signOut` y `signOutEverywhere` ya existen en `apps/app/src/server/actions/auth.ts`.

---

## 1. Principios

- **Una sola gramática de app en las tres superficies.** Arriba va un header sticky y compacto, abajo una barra fija de 3 a 5 pestañas según el rol, y el resto del menú en la pantalla **"Más"**. "Más" es una ruta y un Server Component, sin JS y sin `<dialog>`, así que funciona con el atrás del sistema.
- **El escritorio no cambia.** El chrome nuevo lleva `md:hidden` y el viejo pasa a `hidden md:flex`. La barra lateral, `PanelNav` y `AdminNav` siguen igual desde `md`.
- **Una sola fuente de verdad para el menú.** `NAV` (panel) y `GROUPS` (Admin) suman un campo (`tab`, y en la Admin también `roles`). No se crea ninguna lista nueva. El filtro por rol sigue en el servidor y la barra cliente recibe los ítems ya filtrados.
- **Cero dependencias nuevas.** En la App, `lucide-react`; en la Admin, SVG a mano en `status-icons.tsx`. Además, CSS y `env(safe-area-inset-*)`. `packages/ui` no suma `next` ni `@gymbros/core`.
- **La tarea diaria a uno o dos toques.** Recepción tiene Cobrar en el centro, y Cobrar sin socio pasa a ser un buscador. El socio tiene Carnet a un toque y el dueño tiene Morosos.
- **Los toques son de 44 px en el celular, de una vez y para todo.** Lo resuelven los tamaños de `Button` e `Input` en `packages/ui`, más una regla de 16 px en los campos para que iOS no haga zoom.
- **Las tablas pasan a tarjetas solo donde duele** (Socios, Morosos, En riesgo y Gimnasios de la Admin). Lo que es de PC sigue deslizable y se alcanza desde "Más".

---

## 2. Esqueleto común

### 2.1 Componentes nuevos o compartidos

| Pieza | Path | Qué hace |
|---|---|---|
| `activeTab` | `packages/core/src/nav.ts` + `nav.test.ts`, exportado en `packages/core/src/index.ts` | Función pura `(pathname, items) => index`. Inicio usa coincidencia exacta; el resto, prefijo (`startsWith(href + '/')` o igual). Si nada coincide, devuelve el ítem marcado `rest` ("Más"), y si no hay ninguno, `-1`. Tiene ramas, así que lleva su test en vitest. Las dos apps ya dependen de core. |
| `TabBar` (App) | `apps/app/src/components/tab-bar.tsx` (nuevo, `'use client'`) | Ver las props abajo. Lo usan el layout `(athlete)` y el layout del panel. |
| `AdminTabBar` | `apps/admin/src/components/admin-tab-bar.tsx` (nuevo, `'use client'`) | La misma estructura y las mismas clases que `TabBar`, sin ítem central y con los íconos de `status-icons.tsx`. Usa `activeTab` de core. No se comparte con la App: las apps no comparten código fuera de `packages/`. |
| Pantalla "Más" del panel | `apps/app/src/app/(business)/panel/[slug]/mas/page.tsx` (nuevo) | Server Component. Filas `min-h-14` con ícono, texto y chevron, agrupadas bajo `<h2>`. Detalle en §4. |
| Pantalla "Más" de la Admin | `apps/admin/src/app/(admin)/mas/page.tsx` (nuevo) | Server Component con los 3 grupos y sus `<h2>`. Detalle en §5. |
| Menú del panel | `apps/app/src/app/(business)/panel/[slug]/nav.ts` (nuevo; `NAV` sale de `layout.tsx`) | `{ href, label, roles, icon, tab?: Role[], center?: true }`. Lo leen `layout.tsx` (con `PanelNav` de escritorio y `TabBar`) y `mas/page.tsx`. |
| Menú de la Admin | `apps/admin/src/components/admin-nav-items.ts` (nuevo; `GROUPS` sale de `admin-nav.tsx`) | Hace falta mudarlo porque un `const` exportado desde un archivo `'use client'` no se puede leer desde el Server Component de `/mas`. Suma `icon`, `tab?: PlatformRole[]` y `roles?: PlatformRole[]` (este último filtra solo en el celular, en la barra y en "Más"). |
| `unreadCount()` | `apps/app/src/components/notification-bell.tsx` | La consulta de avisos sin leer (con RLS) se extrae a `export async function unreadCount()`. La campanita la sigue usando, y además suma `min-h-11 min-w-11`. |
| Skeletons | `apps/app/src/app/(athlete)/loading.tsx`, `apps/app/src/app/(business)/panel/[slug]/loading.tsx`, `apps/admin/src/app/(admin)/loading.tsx` (nuevo) | Reemplazan el "Cargando…" plano. Son bloques `bg-muted motion-safe:animate-pulse` con `role="status"` y "Cargando…" en `sr-only`. Copian el patrón de `apps/admin/src/app/(admin)/estado/loading.tsx`. Como el layout queda montado, la barra no salta al navegar. |

**Props de `TabBar` (App).**
`items: { href: string; label: string; icon: ReactNode; badge?: { count: number; srText: string }; center?: boolean; rest?: boolean }[]` y `hideOn?: string[]`.

`icon` llega como elemento ya renderizado por el servidor, por ejemplo `<Users className="size-5" aria-hidden />`.

Cómo se arma:
- `<nav aria-label="Principal">`, `fixed inset-x-0 bottom-0 z-40 md:hidden print:hidden` y `pb-[env(safe-area-inset-bottom)]`.
- Adentro, un `<ul>` con `grid auto-cols-fr grid-flow-col`, y cada pestaña es un `Link` de `min-h-14` con el ícono y el texto (`text-[0.7rem]`) siempre visibles.
- Pestaña activa: `aria-current="page"`, una píldora detrás del ícono y `font-semibold`. No depende solo del color.
- Ítem `center`: un círculo lima `size-12` con el ícono negro, levantado `-mt-4` y con la etiqueta visible debajo.
- Badge: el número visible en una píldora, más `srText` en `sr-only` (por ejemplo, "3 sin leer").
- Va después de `<main>` en el DOM, con un espaciador `aria-hidden` `md:hidden` de `h-[var(--tab-bar-h)]`.
- Si el pathname empieza con algo de `hideOn`, devuelve `null` (ni barra ni espaciador).
- Foco con `focus-visible:ring-2 ring-ring`, y `ring-brand` sobre el negro.
- Variantes: clara para el socio (`bg-card` con borde arriba) y oscura para el panel (`bg-[#0b0b0b]`, activa en lima, `white/70` para las inactivas).

### 2.2 Base visual (`packages/ui`)

- `button.tsx`: `default h-11 md:h-9`, `sm h-10 md:h-8`, `lg h-11 md:h-10`, `icon size-11 md:size-9`. `sm` queda en 40 px a propósito, para que las filas densas no se corten. Las acciones críticas usan `default`.
- `input.tsx`: `h-11 md:h-9` (ya tiene `text-base md:text-sm`).
- `styles.css`:
  - `:root { --tab-bar-h: calc(3.5rem + env(safe-area-inset-bottom)); }` es el único número mágico que usan las barras sticky de abajo.
  - `html { -webkit-tap-highlight-color: transparent }` y `a, button, summary, label { touch-action: manipulation }`.
  - Fuera de `@layer`, para que le gane a `text-sm`: `@media (max-width: 767px) { input, select, textarea { font-size: 16px } }`. Así no hay zoom de iOS en los campos hechos a mano del panel y la Admin.
  - **No** va `overscroll-behavior: none`, para no matar el pull-to-refresh nativo.

### 2.3 Safe-area, viewport y PWA

- **`apps/app/src/app/layout.tsx`**:
  - `viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#0b0b0b' }`. El zoom no se bloquea.
  - `metadata.appleWebApp = { capable: true, title: 'GymBrOS', statusBarStyle: 'default' }`. Con `'default'` iOS reserva la barra de estado, así las pantallas viejas (landing, login, onboarding, `/i`, `/j`) no quedan debajo del notch.
- **themeColor por superficie** (`export const viewport` anidado):
  - `(athlete)/layout.tsx`: `'#f4f4f1'`.
  - `(athlete)/carnet/page.tsx`: `'#c8f032'`.
  - Panel y Admin: `'#0b0b0b'`, el de la raíz, sin override.
- **Safe-area**: todo header sticky lleva `pt-[env(safe-area-inset-top)]` y toda barra de abajo `pb-[env(safe-area-inset-bottom)]`. Con `'default'` valen 0 arriba, pero quedan listos.
- **`min-h-screen` pasa a `min-h-dvh`** en los layouts del panel y la Admin (`md:h-screen` pasa a `md:h-dvh`), en `/c/[token]` y en el kiosco.
- **Manifest de la App** (`apps/app/src/app/manifest.ts`):
  - Suma `id: '/'`, `background_color: '#f4f4f1'` y `shortcuts`: `{ name: 'Mi carnet', url: '/carnet' }` y `{ name: 'Panel', url: '/panel' }`, sin datos personales.
  - `start_url` sigue en `/inicio`.
- **Admin**:
  - `apps/admin/src/app/layout.tsx` solo suma `viewportFit: 'cover'`.
  - **No** lleva `appleWebApp.capable` ni manifest en esta etapa: los dos hacen que iOS la abra en standalone, y eso depende de probar Cloudflare Access dentro de una PWA (ver §8).
- **Service worker**: `apps/app/public/sw.js` no cambia. Sigue solo con push, sin fetch handler, sin caché y sin fallback offline (AGENTS §6).
- **View Transitions**: no entran en esta etapa.

### 2.4 Qué NO cambia en escritorio (desde `md`)

- La barra lateral negra, `PanelNav`, `AdminNav` con sus 3 grupos, el header del panel con las píldoras de gimnasio, "Mi perfil" y la campanita.
- La campanita flotante del socio.
- Las tablas (todas quedan en `hidden md:block`).
- Las alturas `h-9`/`h-8` de botones e inputs.
- El orden de las secciones de la Admin.
- Los `print:hidden` se mantienen, y las barras nuevas también los llevan (por el cartel A4 del QR).

---

## 3. Socio (`apps/app/src/app/(athlete)/**`)

### 3.1 Pestañas

El socio (con gimnasio o sin gimnasio, sin staff) tiene 5 pestañas, sin "Más":

1. **Inicio** (`/inicio`, `House`)
2. **Carnet** (`/carnet`, `IdCard`), **al centro, en lima**
3. **Cuotas** (`/cuotas`, `Receipt`)
4. **Avisos** (`/avisos`, `Bell`), con badge `unreadCount()` y "sin leer" en sr-only
5. **Perfil** (`/perfil`, `CircleUser`)

Orden visual: Inicio · Cuotas · **[Carnet]** · Avisos · Perfil, para que el ítem central quede en el medio.

El **staff sin membresía** (`getActiveGym()` nulo y `getWorkspaces().staff.length > 0`) tiene **Panel** (`/panel`, `LayoutDashboard`) · Avisos · Perfil.

El **staff que además es socio** tiene las pestañas del socio, más el acceso al panel en Inicio y en Perfil (ver abajo).

La barra se esconde con `hideOn={['/c/']}`. `/i` y `/j` ya están fuera de `(athlete)`.

### 3.2 Layout y header

- `(athlete)/layout.tsx`:
  - la campanita flotante pasa a `hidden md:block`, porque en el celular la reemplaza la pestaña Avisos;
  - monta `<TabBar>` con los ítems armados en el servidor;
  - suma `export const viewport = { themeColor: '#f4f4f1' }`.
- `gym-bar.tsx`:
  - el padding derecho pasa de `pr-20 sm:pr-36` a `pr-4 md:pr-36`, lo que le da unos 70 px más al nombre del gimnasio;
  - suma `pt-[env(safe-area-inset-top)]`;
  - la variante prominent pasa a `min-h-16`.
- `/avisos`, `/perfil` y `/buscar` no suman header: con la barra dejan de ser callejones. Sus links "← Inicio" pasan a `inline-flex min-h-11`.

### 3.3 Pantalla por pantalla

| Ruta | Cambio |
|---|---|
| `/inicio` | Si el staff no tiene membresía, `redirect('/panel')` (así la PWA, con `start_url /inicio`, lo deja en su panel). Si tiene staff y además es socio, va primera la tarjeta "Abrir el panel de {gimnasio}" (`/panel/{slug}`, o `/panel` si tiene varios), con el estilo `ACTION` que ya existe. El resto no cambia. El botón del estado vacío "Buscar mi gimnasio" pasa a `min-h-11`. |
| `/carnet` | La píldora "Volver" del pie pasa a `hidden md:inline-flex`: la salida es la barra y así el carnet entra en 375×667. Sin campanita encima. Lleva themeColor lima. `MemberCard` y `KeepScreenOn` no cambian. |
| `/cuotas` | Sin cambios de estructura en esta etapa, más allá de los tamaños globales. Para que los montos no se partan, se suma `whitespace-nowrap` al monto. |
| `/avisos` | "Marcar todo como leído" pasa a `size="default"` (44 px). "← Inicio" pasa a `min-h-11`. |
| `/perfil` | El link "← Panel" del staff pasa a una fila `min-h-11` que dice "Ir al panel". Los botones `sm` de `AvatarForm` llegan a 40 px gracias al cambio global. Las casillas de `PreferencesForm` pasan a filas-label `min-h-11` con casilla `size-5`. |
| `/buscar` | El input lleva `type="search"`, `enterKeyHint="search"` y `autoFocus`; el resto, con el cambio global. "Volver" y "Ya sos socio: ver tu carnet" pasan a `min-h-11`. |
| `/g/[slug]` | Sin cambios en esta etapa (tamaños globales). |
| `/c/[token]` | `min-h-screen` pasa a `min-h-dvh`. Sin barra y sin campanita en el celular. "Ver mis cuotas" e "Ir a mi inicio" pasan a `inline-flex min-h-11` (hoy miden unos 20 px). |
| `loading.tsx` | Skeleton (§2.1). |

---

## 4. Staff (`apps/app/src/app/(business)/panel/[slug]/**`)

### 4.1 Chrome del panel en el celular (`layout.tsx`)

- `<aside>` negro: `hidden md:flex`.
- `PanelNav`: se borran el `useEffect` de auto-scroll y las clases de la fila móvil, que quedan como código muerto.
- `<header>`: `sticky top-0 z-30 md:static` con `pt-[calc(0.75rem+env(safe-area-inset-top))]` y fondo negro en el celular. Muestra:
  - el nombre del gimnasio (`line-clamp-1 font-bold`);
  - la píldora lima del rol;
  - la campanita de 44 px.

  Las píldoras de gimnasios y "Mi perfil" pasan a `hidden md:flex`: en el celular viven en "Más".
- Banner del plan: igual. Explica por qué fallan las escrituras.
- `mfa-banner.tsx`: en el celular, **un renglón** con el ícono, "Activá la verificación en dos pasos" y el link "Activalo" (`min-h-11`). El texto largo va dentro de un `<details>` "Por qué te lo pedimos". La versión urgente se ve completa. **Nunca se esconde** (AGENTS §2.8).
- `<TabBar>` oscura con `hideOn={[`/panel/${slug}/checkin`]}`.

### 4.2 Pestañas por rol

Salen de `NAV`: `tab` y `center` se agregan en `nav.ts`.

| Rol | Pestañas |
|---|---|
| **owner** | Inicio (`House`) · Socios (`Users`) · **[Cobrar]** (`Banknote`, centro lima) · Morosos (`AlertTriangle`) · Más (`Menu`) |
| **reception** | Inicio · Socios · **[Cobrar]** · Solicitudes (`Inbox`, badge con el número y "pendientes" en sr-only) · Más |
| **trainer** | Inicio · Socios · Más (sin centro: no ve plata) |

Detalles:
- Para el dueño, Reportes queda en "Más". Si el dueño prefiere Reportes en lugar de Morosos, se cambia una línea en `nav.ts`.
- El badge de Solicitudes es un `count` con `head: true` sobre las solicitudes pendientes, con RLS, calculado en el layout solo para recepción.
- "Más" es un ítem fijo con `rest: true` y `href: /panel/{slug}/mas`. Queda activo en `/mas` y en cualquier ruta que no sea pestaña (por ejemplo, en `/planes` se marca "Más").

### 4.3 "Más" (`/panel/[slug]/mas`)

Arriba, una tarjeta con el nombre del gimnasio y el rol. Después:

- **Gimnasio**: los ítems de `NAV` del rol que no son pestaña, en el orden de `NAV`.
  - owner: Solicitudes, Sumar socios, En riesgo, Planes, Plan GymBrOS, Reportes, Check-in, Equipo, Configuración.
  - reception: Sumar socios, En riesgo, Check-in.
  - trainer: la sección no aparece.
- **Tus gimnasios** (solo si hay más de uno): cada gimnasio como fila, con el actual marcado con el ícono `Check`, el texto "Activo" y `aria-current`.
- **Tu cuenta**: Mi perfil (`/perfil`), Avisos (`/avisos`), "Ver como socio" (`/inicio`, solo si es socio) y "Cerrar sesión" (`<form action={signOut}>`, una fila-botón `min-h-14` con texto destructive).

### 4.4 Pantallas que cambian

| Pantalla | Cambio |
|---|---|
| **Socios** (`socios/page.tsx`, `member-table.tsx`) | La lista pasa a `<ul className="md:hidden">` y la tabla a `hidden md:block`. Cada fila es un `Link` entero `min-h-16` con `Avatar`, nombre y `#número`, `AccessBadge` (ícono y texto) y la deuda con `formatMoney` y `whitespace-nowrap`. La deuda no aparece para el entrenador, igual que en la tabla. El `MemberSearch` lleva `autoFocus`. "Importar planilla" pasa a `hidden md:inline-flex`. La paginación pasa a botones `outline` (44 px). |
| **Ficha** (`socios/[id]/page.tsx`) | La fila Cobrar + Check-in manual pasa a una barra `sticky bottom-[var(--tab-bar-h)] md:static z-20 bg-background`, con los dos botones a ancho completo en `grid-cols-2`. Cobrar es solo para owner y reception (ya es así). El resto, con los tamaños globales. La tabla de cuotas con formularios en la celda queda deslizable (ver §8). |
| **Cobrar** (`cobros/registrar/page.tsx`, `payment-form.tsx`, `socios/member-search.tsx`) | **Sin `?socio=`**, en lugar del callejón "Primero elegí al socio", se ve `<MemberSearch pick="cobrar" slug={slug} autoFocus />` con el título "¿A quién le cobrás?". Con `pick`, cada resultado linkea a `/panel/{slug}/cobros/registrar?socio=<uuid>`, que es el mismo UUID que viaja hoy. Siguen la Server Action, el debounce de 300 ms y nada de texto en la URL (unas 15 líneas). **Con socio**: el medio de pago pasa a `grid grid-cols-2 gap-2` de `<label>` `min-h-12` con borde, el radio nativo `size-5` visible y el texto, con `has-[:checked]:border-primary` y `font-semibold`; no es solo color, el radio marcado se ve. "Confirmar cobro" va en un contenedor `sticky bottom-[var(--tab-bar-h)] md:static` dentro del form. "Registrar otro" vuelve a `/cobros/registrar` sin socio, con el buscador enfocado. |
| **Morosos** (`morosos/page.tsx`) | Lista `md:hidden` con tarjetas: nombre (link a la ficha), total adeudado `nowrap` y debajo `CopyNotice` y "Cobrar" (`h-11`) en `grid-cols-2`. La tabla queda en `hidden md:block`. Enviar por WhatsApp no entra (§2.6, lo decide el dueño). |
| **En riesgo** (`en-riesgo/page.tsx`) | Lista `md:hidden`: la fila es un link a la ficha con nombre, plan y "Última visita dd/mm/aaaa". El teléfono queda en la ficha, detrás del reveal auditado. |
| **Check-in** (`checkin/kiosk.tsx`) | En el celular, el kiosco es `max-md:fixed max-md:inset-0 z-50`, así tapa el chrome sin mover rutas, con un link "Salir" de 44 px a `/panel/{slug}`. El botón "Pantalla completa" se muestra solo si `document.fullscreenEnabled` (en el iPhone no existe). Usa `min-h-dvh`. |
| **Configuración** (`configuracion/forms.tsx`) | `grid-cols-2` pasa a `grid-cols-1 sm:grid-cols-2` (líneas 117 y 172). |
| **Inicio, Solicitudes, Sumar socios, Planes, Plan GymBrOS, Reportes, Equipo, Importar** | Sin cambios propios: les alcanza con los tamaños globales y la regla de 16 px. |

---

## 5. Admin (`apps/admin/src/app/(admin)/**`)

### 5.1 Chrome en el celular (`(admin)/layout.tsx`)

- El `<aside>` hace de app bar en el celular: `sticky top-0 z-30 md:static` con `pt-[env(safe-area-inset-top)]`. Muestra el logo, la leyenda **"ADMIN"** siempre visible (se saca `hidden md:inline`; en el celular va en mayúsculas, `font-bold` y con tracking, como pide 05 §1) y la píldora del rol.
- El botón "Salir" de 32 px pasa a `hidden md:inline-flex`: en el celular vive en "Más".
- `AdminNav`: el `<nav>` pasa a `hidden md:block`, y se borran el `useEffect` de scroll y las clases `contents`. Importa `GROUPS` de `admin-nav-items.ts`.
- Al final va `<AdminTabBar role={platformRole} />` con `hideOn={['/landing']}`, para no chocar con la barra "Publicar".
- `<main>` y el contenedor pasan de `min-h-screen` a `min-h-dvh`.
- Color: sigue `#0b0b0b`. El "rojo oscuro" de 05 §1 espera la decisión del dueño.

### 5.2 Pestañas

| Rol | Pestañas |
|---|---|
| **superadmin**, **support** | Inicio (`HomeIcon`) · Gimnasios (`BuildingIcon`) · Altas (`UserPlusIcon`) · Estado (`ActivityIcon`) · Más (`MenuIcon`) |
| **finance**, **content_editor**, **content_reviewer**, **readonly** | Inicio · Gimnasios · Altas · Facturación (`ReceiptIcon`) · Más |

`status-icons.tsx` suma `HomeIcon`, `ActivityIcon`, `UserPlusIcon` y `MenuIcon`, con los trazos de Lucide y `aria-hidden`.

En `GROUPS` se agregan estos `roles` (solo filtran en el celular):
- Estado y Operación: `['superadmin','support']`.
- Emergencia: `['superadmin']`.

### 5.3 "Más" (`(admin)/mas/page.tsx`)

1. **Emergencia**, primera, solo para superadmin: fila con `ShieldIcon`, "Emergencia", el subtítulo "Acceso por tiempo limitado" y un borde `destructive` (ícono y texto, no solo color).
2. **Negocio**: los ítems del grupo que no son pestaña (Facturación si no es pestaña, Planes, Promociones, Landing).
3. **Personas**: Usuarios, Equipo, Auditoría.
4. **Sistema**: Operación (y Estado si no es pestaña), filtrados por `roles`.
5. **Salir**: el mismo `form POST /auth/logout`, como fila-botón `min-h-14`.

Las filas miden `min-h-14` y cada grupo lleva su `<h2>`: vuelve la jerarquía que hoy se pierde en el celular.

### 5.4 Pantallas que cambian

| Pantalla | Cambio |
|---|---|
| **Inicio** (`page.tsx`) | "Para revisar" lleva `order-first lg:order-none` dentro del grid que ya existe. |
| **Gimnasios** (`gimnasios/page.tsx`) | Lista `md:hidden` de tarjetas: un `Link` entero `min-h-16` con `GymCell`, `GymStatusPill`, `PlanChip` y `MembersMeter` (reusa `gym-pills.tsx`). El `TableCard` pasa a `hidden md:grid`. `SearchBar` sigue igual: el zoom lo arregla la regla de 16 px. |
| **Emergencia** (`emergencia/page.tsx`) | Si hay accesos vigentes, la sección va `order-first lg:order-none`, antes del formulario. "Cerrar ahora" llega a 40 px o más con el cambio global (pasarlo a `size="default"` para 44 px). |
| **Promociones** (`promociones/page.tsx`) | La lista va antes de "Nuevo código" en el celular (`order-*`). |
| **Landing** (`landing/landing-editor.tsx`) | No necesita cambios, porque la barra se esconde en `/landing`. |
| **Estado, Altas, Facturación, Planes, Equipo, Auditoría, Operación, Usuarios, ficha del gimnasio** | Sin cambios propios: tamaños globales y 16 px. Las tablas siguen deslizables. |
| **Login / MFA** | Sin cambios. |

---

## 6. Accesibilidad y seguridad

**Accesibilidad**

- Las barras son `<nav aria-label>` con `<ul>`. La pestaña activa lleva `aria-current="page"` y se distingue por la píldora y el peso, no solo por el color.
- Las etiquetas son texto visible y son el nombre accesible (WCAG 2.5.3), sin `aria-label` que las pise.
- Los badges muestran el número visible y la palabra en `sr-only` ("3 sin leer", "2 pendientes"). Nunca un punto de color solo.
- El foco es visible con `focus-visible:ring-2` (`ring-brand` sobre el negro).
- Las barras van después de `<main>` en el DOM, y "Saltar al contenido" sigue siendo el primer elemento.
- Toques de 44 px en el celular. Las filas de lista miden `min-h-14` o `min-h-16`. `sm` queda en 40 px solo en filas densas.
- Los campos miden 16 px en el celular, sin zoom de iOS.
- Los skeletons tienen `role="status"` y respetan `motion-safe`.
- Contraste: lima sobre negro y negro sobre lima. Las pestañas inactivas van en `white/70` sobre `#0b0b0b` (hay que verificar AA).
- El semáforo, en tarjetas y listas, siempre con `AccessBadge` o `StatusPill`: ícono y texto.

**Seguridad y privacidad**

- La autorización sigue en el servidor: los layouts filtran `NAV` y `GROUPS` por rol, y la barra cliente solo recibe los ítems. Esconder un ítem en el celular no reemplaza el chequeo de cada página ni de la RPC.
- Sin datos personales en URLs. La búsqueda sigue por Server Action, y Cobrar usa `?socio=<uuid>`, igual que hoy. `/mas` y los shortcuts del manifest no llevan datos.
- Los badges usan consultas con RLS (`unreadCount`, solicitudes pendientes). No se loguea nada nuevo.
- El service worker no cambia: no hay caché de páginas ni respuestas.
- El MFA nunca se esconde: el banner solo se achica.
- No se suma ningún `tel:` nuevo (Emergencia y listas). Si se hace, va dentro del reveal auditado de 30 s y en otra tarea.
- El matcher de `apps/admin/src/proxy.ts` no cambia en esta etapa.
- CSP con nonce: las barras son Client Components normales, sin `<script>` inline.

---

## 7. Plan de implementación (commits chicos)

Cada fase pasa `pnpm lint`, `pnpm typecheck` y `pnpm test`, y se prueba **a 375 px y a 1280 px**, con teclado y la consola limpia. A 1280 px tiene que verse idéntico a hoy.

**F0. Base** — `feat(ui): tamaños táctiles en el celular y base de app`
- Archivos:
  - `packages/ui/src/components/button.tsx` e `input.tsx`;
  - `packages/ui/src/styles.css` (`--tab-bar-h`, tap highlight, `touch-action`, 16 px);
  - `packages/core/src/nav.ts` + `nav.test.ts` + `index.ts`;
  - `apps/app/src/app/layout.tsx` (viewport y appleWebApp);
  - `apps/app/src/app/manifest.ts`;
  - `apps/admin/src/app/layout.tsx` (viewportFit).
- Verificación:
  - test de `activeTab`: exacto, prefijo, `rest` y "sin coincidencia";
  - a 375 px, recorrer Solicitudes, Equipo, Planes, la ficha y Facturación buscando filas que se corten;
  - a 1280 px, botones e inputs siguen en 36 px.

**F1. Socio** — `feat(socio): barra inferior de app en el celular`
- Archivos:
  - `apps/app/src/components/tab-bar.tsx` (nuevo) y `notification-bell.tsx` (`unreadCount`);
  - `gym-bar.tsx`;
  - `(athlete)/layout.tsx` y `loading.tsx`;
  - `inicio/page.tsx` (redirect del staff sin membresía y tarjeta del panel);
  - `carnet/page.tsx`, `c/[token]/page.tsx`, `avisos/page.tsx`, `perfil/page.tsx` y `settings-forms.tsx`;
  - `buscar/page.tsx`.
- Verificación:
  - a 375×667 el carnet entra sin scroll;
  - `/c/x` sin barra;
  - badge de Avisos con lector de pantalla;
  - con tres cuentas (socio, staff sin membresía y staff socio), probar las pestañas correctas y que `/inicio` lleve al panel;
  - a 1280 px, la campanita flotante sigue.

**F2. Panel: chrome** — `feat(panel): barra inferior por rol y pantalla Más en el celular`
- Archivos:
  - `panel/[slug]/nav.ts` (nuevo), `layout.tsx`, `panel-nav.tsx`;
  - `mas/page.tsx` (nuevo), `mfa-banner.tsx`, `loading.tsx`;
  - `checkin/kiosk.tsx`;
  - `configuracion/forms.tsx`.
- Verificación:
  - con owner, reception y trainer, las pestañas y "Más" exactas de §4;
  - "Más" se marca activo en `/planes`;
  - en el kiosco a 375 px no se ve nada del chrome y "Salir" funciona;
  - en el iPhone no aparece el botón de pantalla completa;
  - MfaBanner visible en un renglón;
  - imprimir el cartel sin barras;
  - a 1280 px, la barra lateral idéntica.

**F3. Panel: tareas de mostrador** — `feat(panel): cobrar con buscador y listas en el celular`
- Archivos:
  - `socios/member-search.tsx` (`pick`), `cobros/registrar/page.tsx` y `payment-form.tsx`;
  - `socios/page.tsx` y `member-table.tsx`;
  - `socios/[id]/page.tsx`;
  - `morosos/page.tsx` y `en-riesgo/page.tsx`.
- Verificación:
  - recorrido de recepción: Cobrar → buscar → elegir → monto → medio → Confirmar → Registrar otro, con el teclado numérico abierto, sin que se tape "Confirmar cobro";
  - la URL solo lleva el UUID;
  - el entrenador no ve la deuda en la lista;
  - la barra de la ficha queda arriba de la barra de pestañas.

**F4. Admin** — `feat(admin): app bar con ADMIN, barra por rol y Más en el celular`
- Archivos:
  - `components/admin-nav-items.ts` (nuevo), `admin-nav.tsx`, `admin-tab-bar.tsx` (nuevo), `status-icons.tsx`;
  - `(admin)/layout.tsx`, `mas/page.tsx` (nuevo), `loading.tsx` (nuevo);
  - `page.tsx`, `gimnasios/page.tsx`, `emergencia/page.tsx`, `promociones/page.tsx`.
- Verificación:
  - con superadmin, finance y readonly, las pestañas y "Más" de §5, y que nadie llegue a un "tu rol no puede";
  - ADMIN visible a 375 px;
  - sin barra en `/landing` y "Publicar" visible;
  - a 1280 px, la barra lateral con los 3 grupos idéntica.

**F5. Docs** — `docs(pantallas): el panel y la Admin funcionan como app en el celular`
- Archivo: `docs/implementacion-v1/05_PANTALLAS_Y_FLUJOS.md` §1, con las pestañas por rol, "Más" y Cobrar central. Hoy el doc dice "tablet y escritorio para el panel".

Esfuerzo estimado: entre 2,5 y 3 días de agente.

---

## 8. Riesgos y qué queda afuera

**Riesgos**

- Los tamaños globales de `Button` e `Input` y la regla de 16 px agrandan todo en el celular. Las filas densas (acciones de cuota, `PlanRowActions`, `PlanForm grid-cols-3` de la Admin) pueden pasar a dos renglones. Hay que revisarlo a 375 px en F0.
- "Confirmar cobro" sticky con el teclado de iOS: la barra fija de pestañas puede subir con el teclado y tapar el botón. Si pasa, la salida es esconder la barra mientras hay un input enfocado. Hay que verificarlo en un iPhone real.
- Los badges (avisos y solicitudes) se calculan en el layout. En Next, los layouts no se vuelven a renderizar en cada navegación del cliente, así que el número puede quedar viejo hasta un refresh, igual que la campanita de hoy.
- `hideOn` es una lista de rutas en el cliente (`/c/`, `/checkin`, `/landing`). Una pantalla nueva a pantalla completa tiene que sumarse ahí.
- Decisiones que tiene que tomar el dueño (AGENTS §5):
  - Morosos o Reportes como pestaña del dueño;
  - Cobrar como botón central;
  - el color distinto de la Admin (05 §1);
  - que el panel sea "app en el celular" cuando 05 §1 dice "tablet y escritorio".
- Las medidas en px del relevamiento están estimadas a partir de las clases de Tailwind. El panel y la Admin no se abrieron a 375 px (piden MFA y Access).

**Queda afuera** (son tareas aparte)

- El Inicio "Hoy" de 05 §3: necesita la RPC `panel_today`, porque `report_summary` es solo para el dueño.
- La Admin instalable (manifest, `appleWebApp.capable`, matcher del proxy): depende de un bypass de Cloudflare Access que configura el dueño y de probar Access en una PWA standalone de iOS.
- Hoja "Más" con `<dialog>`, confirmaciones con `<dialog>` en lugar de `window.confirm`, View Transitions y `statusBarStyle 'black-translucent'`.
- `/perfil` como subpantallas, sacar los links-ancla y los "Atajos" de `/inicio`, y las filas de cuota con semáforo en `/cuotas` y `/g/[slug]`.
- La tabla de cuotas de la ficha con formularios en la celda, Reportes en tiles, Facturación, Estado y Altas como listas, y la ficha del gimnasio con sub-header.
- Botones `tel:`, Enviar por WhatsApp desde Morosos, y el badge de accesos de emergencia abiertos.
- Fallback offline (v1.1).

No verifiqué en el navegador ni el alto real de la barra con safe-area en un iPhone SE. Tampoco confirmé que `(athlete)/layout.tsx` ya llame a `getWorkspaces` (si no, suma una consulta).
Riesgo principal: el cambio global de tamaños en `packages/ui` toca todas las pantallas del celular a la vez, así que F0 tiene que revisarse pantalla por pantalla a 375 px antes de seguir.
---

## 9. Decisiones del dueño (13/11/2026)

- **Tema claro y oscuro.** La app tiene los dos modos. **Por defecto, Claro** (decisión del dueño: la landing y el login tienen colores fijos sin revisar en oscuro). En Perfil (socio) y en "Más" (staff y Admin) hay una opción "Tema: Claro / Oscuro / Automático", guardada en la cookie `gb-theme` sin datos personales; Automático sigue al celular (`prefers-color-scheme`). Se apoya en los tokens `.dark` que ya existen. Reemplaza el themeColor fijo de §2.3: el color de la barra del sistema sigue al tema.
- **Pestaña del dueño:** Morosos. Reportes queda en "Más".
- **Filtros en Socios:** se suman las pastillas Todos / Al día / Vence pronto / Vencida, que filtran la lista que ya existe por el estado de acceso (ícono + texto, `aria-pressed`).
- **Cobrar** va como botón central lima para el dueño y recepción (como en la maqueta).
