# 08 · Carnet del socio y @usuario del gimnasio (T60–T63)

> Pedido del dueño de producto del 10/11/2026. Va **después** de los arreglos 1–13 de la revisión externa.
> Rigen `AGENTS.md` y el resto del paquete: escrituras solo por RPC, `security definer` + `search_path = ''`,
> `assert_gym_role`, `assert_gym_writable`, `private.fail`, `private.audit`, `rate_limit` y `apply_grants()`.
> Una migración por tarea; ninguna edita una migración anterior.

## Decisiones ya tomadas

| Tema | Decisión |
|---|---|
| Número de socio | Correlativo **por gimnasio** (#0001, #0002…), lo asigna la base. La planilla de importación puede traer su propio número y se respeta. |
| Foto de perfil | **Opcional**. La sube solo el socio, para su cuenta (sirve en todos sus gimnasios). La ven él y el staff de los gimnasios donde es socio. |
| "Socio desde" | Fecha de la **primera membresía** en ese gimnasio (`min(start_date)`); si no tiene ninguna, la fecha de alta de la ficha. |
| @usuario del gimnasio | Es el `slug` que ya existe (`^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$`), mostrado como `@slug`. |
| Buscador | Los gimnasios **aparecen por defecto**; el dueño puede ocultarse. Solo muestra nombre, @, ciudad y logo. |
| Unirse desde el buscador | Crea una **solicitud** que el gimnasio aprueba en `/solicitudes`, igual que el link de unión. El dueño puede apagar las solicitudes desde el buscador. |
| QR en el carnet | **No**. El check-in sigue siendo con el QR rotativo del kiosco. El carnet tiene un botón "Hacer check-in" que abre la cámara. |

---

## T60 · Número de socio y "socio desde"

**Base**
- `gym_members.member_number integer` con `check (member_number > 0)` y `unique (gym_id, member_number)`.
- Contador por gimnasio (`gyms.next_member_number integer not null default 1`, o una tabla privada): se toma con `select … for update` sobre la fila del gimnasio para que dos altas simultáneas no repitan número.
- Asignarlo en **todos** los lugares que insertan en `gym_members` (hoy: `rpc_referencia.sql:250`, `rpc_invitaciones.sql:135`, `import_members.sql:151`). Un helper `private.next_member_number(p_gym_id)` evita repetir la lógica.
- Backfill de las fichas existentes por `created_at, id`, y el contador queda en `max + 1`.
- Importación: columna opcional **"N° de socio"** (entero positivo, única dentro del archivo y del gimnasio; si choca, error por fila en la vista previa). Al confirmar, el contador queda en `greatest(contador, max + 1)`.
- `set_member_number(p_gym_id, p_gym_member_id, p_number, p_reason)`: solo dueño, motivo de 3+ caracteres, `MEMBER_NUMBER_TAKEN` si está ocupado, auditado.
- `search_gym_members`: si la búsqueda es `#123` o un número, busca por `member_number` exacto.
- "Socio desde": se calcula en SQL en las RPC que lo devuelven. No hace falta guardarlo.

**Pantallas**: el N° de socio en la lista y en la ficha (formato `#0184`, con 4 dígitos mínimo), editable por el dueño desde la ficha.

**Terminado cuando**
- Dos altas concurrentes en el mismo gimnasio nunca repiten número (escenario en `check.mjs`).
- Los números son por gimnasio: el #1 existe en cada uno.
- Importar con y sin columna de número funciona; un número repetido corta en la vista previa.
- Otro gimnasio no puede leer ni cambiar números ajenos.

## T61 · Foto de perfil

**Almacenamiento**
- Bucket **privado** `avatars`, ruta `{user_id}/{uuid}.jpg`, `file_size_limit` 300 KB, `allowed_mime_types` `image/jpeg`.
- Política de escritura: solo en la carpeta propia (`(storage.foldername(name))[1] = auth.uid()::text`). Sin `update`: cambiar la foto es subir una nueva y borrar la anterior.
- Lectura: el propio usuario, o staff (`private.has_gym_role`, cualquier rol) de un gimnasio donde ese usuario tenga una ficha **activa** (`20261209010003`: con la ficha archivada se ven las iniciales). Se sirve con **URL firmada de 10 minutos** generada en el servidor. Nunca una URL pública.
- `profiles.avatar_path text` + `set_my_avatar(p_path)` (valida que la ruta empiece con `auth.uid()`) y `clear_my_avatar()`. Al borrar la cuenta se borra el archivo.

**Privacidad (no negociable)**
- En el navegador: recorte cuadrado y re-codificado con `<canvas>` a JPEG de 512×512 como máximo. Eso borra los metadatos (las fotos del celular pueden traer la ubicación GPS).
- En el servidor (la validación del navegador se puede saltear): **magic bytes** de JPEG, tamaño ≤ 300 KB, dimensiones ≤ 1024 px leídas del marcador SOF, y **se le sacan los metadatos** con `stripJpegMetadata` (lista blanca: queda solo lo necesario para decodificar, JFIF sin miniatura, Adobe e ICC; se descartan Exif, XMP, IPTC, COM y lo pegado después del EOI) antes de validar con `inspectJpeg`, que rechaza si igual quedara Exif o XMP. Hace falta porque el canvas de Safari agrega un EXIF propio. La limpieza cubre el camino de la app (`uploadAvatarAction`, `uploadLogoAction`): la política de Storage todavía deja que el propio usuario suba directo a su carpeta. Sin dependencias nuevas: es leer marcadores JPEG, como el chequeo del apto físico. Con tests.
- La foto **no** va al kiosco público del check-in: va en la lista de "últimos ingresos" que ve la recepción y en la ficha del socio.
- Agregar en `/legal/privacidad` (provisorio) y en `docs/SEGURIDAD_Y_DATOS.md`: qué se guarda, quién la ve, que es opcional y cómo se borra.

**Pantallas**: `/perfil` → subir, cambiar y quitar foto (con vista previa del recorte). Ficha del socio y "últimos ingresos" → miniatura redonda, o las iniciales si no tiene foto.

**Terminado cuando**
- Un usuario no puede subir en la carpeta de otro ni leer la foto de alguien que no es socio de su gimnasio (escenarios).
- Un JPEG con EXIF se guarda sin el EXIF; un PNG renombrado y un archivo de 2 MB se rechazan (tests unitarios).
- La URL de la foto vence a los 10 minutos.

## T62 · @usuario del gimnasio, logo y buscador

**Base**
- `gyms.city text` (2–60), `gyms.logo_path text`, `gyms.listed boolean not null default true`, `gyms.join_from_search boolean not null default true`, `gyms.slug_changed_at timestamptz`.
- Logo: bucket **público** `gym-logos` (es información del negocio), ruta `{gym_id}/{uuid}.jpg`, 300 KB, misma validación de imagen que T61. Sube, lista y borra solo el dueño, hasta 3 archivos por carpeta (`20261208000014`); la política de lectura (`20261209010001`) es la que le deja borrar el logo anterior, porque Postgres solo borra lo que la sesión puede leer.
- `set_gym_handle(p_gym_id, p_handle)`: solo dueño, `assert_gym_writable`, mismo regex, **lista de reservados** (`admin`, `gymbros`, `soporte`, `api`, `panel`, `login`, `legal`, `buscar`, `g`, `c`, `i`, `j`…), como mucho **una vez cada 30 días**, auditado.
- `gym_slug_aliases (slug unique, gym_id, created_at)`: el @ viejo redirige 90 días y nadie más lo puede tomar en ese tiempo (evita que otro se haga pasar por el gimnasio). `/panel/[slug]` y `/g/[slug]` resuelven el alias y redirigen.
- `update_gym_public_profile(p_gym_id, p_city, p_listed, p_join_from_search)`: solo dueño.
- `search_gyms(p_query)`: solo `authenticated`, `rate_limit` 30 por minuto por usuario, consulta de 2 a 40 caracteres, escapar `%` y `_` del `ilike`. Solo gimnasios `active` y `listed`. Devuelve **como máximo 20**: `name`, `slug`, `city` y `logo_url`. Primero el @ exacto, después nombre o @ que empiecen con la consulta, después los que la contienen. **Nada de socios, cantidades ni datos del dueño.**
- `request_join_by_handle(p_slug, p_share_phone)`: misma lógica que `request_join` (reusala, no la copies), con `NOT_ACCEPTING` si el gimnasio apagó `join_from_search`, una sola solicitud pendiente por persona y gimnasio, y `rate_limit`.

**Pantallas**
- Deportista: `/buscar` (buscador con resultados en tarjeta: logo, nombre, @, ciudad, botón "Pedir unirme").
- Dueño, en `/configuracion`: @usuario (con aviso "lo podés cambiar una vez cada 30 días"), ciudad, logo, "Aparecer en el buscador" y "Recibir solicitudes desde el buscador".

**Terminado cuando**
- La búsqueda nunca devuelve gimnasios ocultos, suspendidos ni datos de socios (escenarios).
- `%`, `_` y textos de 1 o 41 caracteres no rompen ni devuelven todo.
- Un @ cambiado redirige; el viejo no se puede registrar por 90 días; los reservados se rechazan.
- El tope de búsquedas corta a la búsqueda 31 del minuto.

## T63 · Carnet del socio

- `get_my_member_card(p_gym_id)`: solo el propio socio. Devuelve: nombre del gimnasio, `slug`, `logo_url`, `member_number`, `display_name`, URL firmada de la foto, `member_since`, estado de acceso (verde/amarillo/rojo, el mismo cálculo del semáforo), nombre del plan y próximo vencimiento.
- **Un solo componente** `apps/app/src/components/member-card.tsx`, usado en `/g/[slug]` y en `/inicio` (un carnet por gimnasio). Muestra: foto (o iniciales), nombre, `#0184`, gimnasio y `@slug`, "Socio desde marzo 2024 · 1 año y 8 meses", plan, estado con ícono + texto, y el botón **"Hacer check-in"**.
- Usá solo los componentes y tokens de `@gymbros/ui`. La estética final del carnet (identidad "Volt") la ajusta el dueño en un solo lugar: no repartas estilos del carnet por otras pantallas.
- La antigüedad se arma desde la fecha que da la base ("1 año y 8 meses", "3 meses", "Desde hoy"), con tests de los bordes (fin de mes, años bisiestos).

**Terminado cuando**
- Un socio ve solo su propio carnet (pedir el de otro → `FORBIDDEN`).
- Sin foto, sin plan o con la cuota vencida, el carnet se ve bien y lo dice con texto.
- Probado a 375 px y 1280 px, navegable con teclado y con contraste AA.

---

## Al terminar cada tarea

`pnpm lint && pnpm typecheck && pnpm test && node tools/db/check.mjs && pnpm db:types:local`, commit en español, `git push`, y que el CI quede en verde (corre las migraciones en Supabase real). En el reporte, decí qué no pudiste verificar sin Supabase local (Storage, URLs firmadas).
