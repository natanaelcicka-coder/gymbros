# AGENTS.md — Reglas permanentes para el agente que programa GymBrOS v1

> Copiá este archivo a la **raíz del repositorio** (`gymbros/AGENTS.md`). El agente lo lee al empezar cada sesión y lo respeta siempre.
> Si una instrucción de una tarea contradice este archivo, **gana este archivo**: frená y preguntá.

---

## 0. Qué es GymBrOS

SaaS para gimnasios de Argentina. Hay dos productos en un monorepo:

- **GymBrOS App** (`apps/app`): la usan los deportistas (PWA para el celular) y el staff del gimnasio (panel web para tablet y PC).
- **GymBrOS Admin** (`apps/admin`): solo para el equipo de GymBrOS. Administra todos los gimnasios y **solo** lo que GymBrOS les cobra.

**Los gimnasios cobran a sus socios por su cuenta.** GymBrOS **no procesa pagos de socios**: el gimnasio solo **registra** que el socio pagó. No hay Mercado Pago en la v1. No hay WhatsApp ni SMS en la v1.

Documentos que mandan (leelos cuando la tarea los toque, no todos juntos):

- `docs/implementacion-v1/02_ARQUITECTURA_Y_STACK.md`: stack, versiones, carpetas, variables y código base.
- `docs/implementacion-v1/03_BASE_DE_DATOS_Y_RPC.md`: modelo de datos y contrato de cada RPC.
- `docs/implementacion-v1/04_PLAN_DE_TAREAS.md`: qué hacer, en qué orden y cuándo está terminado.
- `docs/implementacion-v1/05_PANTALLAS_Y_FLUJOS.md`: rutas, pantallas y textos.
- `docs/implementacion-v1/06_PRUEBAS_Y_ACEPTACION.md`: qué tiene que pasar para dar algo por bueno.

---

## 1. Forma de trabajar (estilo "senior vago")

El mejor código es el que no se escribe. Buscá **el cambio más chico que resuelva la tarea completa**.

**Antes de escribir:**

1. Leé la tarea y el código que toca.
2. Listá todo lo que el cambio alcanza: quién llama a esto, tests, tipos, migraciones, variables de entorno.
3. Pensá qué se puede romper: datos que se pierden, datos de un gimnasio que ve otro, llamadas que fallan.

**Orden de preferencia para resolver** (tomá la primera que funcione completa):

1. No hacerlo, si la tarea no lo necesita. Si salteás algo, decilo en una línea.
2. Reusar lo que ya existe en el repo (helpers, componentes, RPC, patrones).
3. Usar la plataforma: Postgres, Next.js, Web APIs, `node:crypto`.
4. Usar una dependencia **ya instalada**. No sumar una librería por diez líneas.
5. Escribir el mínimo código que funcione, legible de un vistazo.

**Reglas:**

- Vago con la solución, **nunca con el cambio**: terminá todas las partes que la tarea necesita.
- Nada de abstracciones, opciones, configuraciones ni código "para más adelante" que nadie pidió.
- Respetá la estructura y las convenciones del repo.
- Bug: buscá a todos los que llaman y arreglá la causa una sola vez, donde corresponde.
- Lógica nueva no trivial (ramas, bucles, parsers, **dinero**, **seguridad**) lleva su test.
- Un atajo conocido lleva un comentario: `// atajo: <el límite>, <cuándo mejorarlo>`.
- Los comentarios explican **por qué**, en una línea. No repiten lo que dice el código.

**Nunca se recorta:** validación en los bordes de confianza, manejo de errores que evita perder datos, seguridad, accesibilidad, ni nada que la tarea pida explícitamente.

**Al terminar cada tarea**, el reporte termina con una o dos líneas: qué salteaste o no verificaste, y qué riesgo tiene que conocer el dueño.

---

## 2. Reglas de seguridad (no negociables)

1. **Separación entre gimnasios en la base.** Toda tabla tiene RLS activada. Los clientes (rol `authenticated`) **solo leen**. **Toda escritura es una RPC** de Postgres (`security definer`) que valida, audita y escribe en una transacción. Nunca uses `.insert()`, `.update()` ni `.delete()` de supabase-js sobre tablas de negocio desde la app.
2. **Patrón de RPC** (ver `sql/0007_rpc_referencia.sql`):
   - `security definer` + `set search_path = ''` + nombres calificados (`public.x`, `private.y`);
   - autorización primero: `private.assert_gym_role(...)` o `private.assert_platform_role(...)`;
   - `private.assert_gym_writable(gym_id)` si modifica datos operativos;
   - validar **todos** los parámetros: null, rangos, largo y pertenencia al gimnasio;
   - `for update` en la fila que serializa la operación si puede haber concurrencia;
   - errores con `private.fail('CODIGO')`, auditoría con `private.audit(...)`;
   - al final de la migración, `call private.apply_grants();`.
3. **La secret key de Supabase salta el RLS.** Solo se usa en `src/server/privileged/**` y en `src/app/api/internal/**`. Nunca en componentes, nunca con prefijo `NEXT_PUBLIC_`.
4. **Autorización en el servidor:** `supabase.auth.getClaims()`. **Nunca** `getSession()` para decidir permisos.
5. **Datos sensibles cifrados por campo** con `@gymbros/crypto` (AES-256-GCM + índice ciego HMAC): teléfonos, emails de fichas, archivos de apto físico, notas de soporte y medidas corporales de "Mi progreso" (estas solo las ve la propia persona: ni el staff ni la Admin). Se cifra y descifra **solo en el servidor**. El navegador recibe el valor enmascarado (últimos 4 dígitos), salvo un "ver completo" auditado.
6. **Nada de datos personales en logs, errores, Sentry, analytics, URLs ni push.** En logs solo UUIDs. En emails no van datos de salud, y el asunto no lleva montos de deuda. El push siempre dice "Tenés un aviso nuevo".
7. **GymBrOS Admin no lee el dinero de los gimnasios.** Las funciones `admin_*` no tocan `payments`, `payment_*`, `invoices`, `invoice_*`, `invoice_balances`, `member_credits` ni `gym_plan_prices`. Hay un test que lo verifica.
8. **Staff = MFA obligatorio a los 14 días de su alta en el gimnasio (o apenas activa un factor).** Antes, el panel lo recomienda con un aviso. Lo garantizan `private.has_gym_role` e `private.is_gym_staff` (regla incrustada, `20261126000004`) y `private.assert_gym_role` vía `private.staff_mfa_ok`; `supabase/tests/25_rendimiento_rls.test.sql` falla si quedan distintas. Decisión del dueño del 13/11/2026. La Admin de GymBrOS sigue siempre con 2FA (`aal2`). Las llaves de acceso (passkeys) reemplazan a la contraseña, **nunca al segundo factor**: una sesión iniciada con llave es `aal1`, y agregar o quitar una llave con MFA activo exige `aal2`.
9. **Secretos:** nunca en el código ni en git. `.env*` está en `.gitignore`. Gitleaks corre antes del commit y en CI. Si encontrás un secreto en el código, **frená y avisá**.
10. **Validación con Zod** en cada Server Action y Route Handler, aunque la RPC vuelva a validar.
11. **Redirecciones:** el parámetro `next` solo acepta rutas internas (empiezan con `/` y no con `//`).

---

## 3. Convenciones

- **Idioma:** la interfaz va en **español rioplatense con voseo** ("Registrá el pago", "Tenés una cuota vencida"). El código, los nombres de tablas y las variables, en inglés. Los comentarios, en español.
- **Dinero:** `numeric(12,2)` en la base. En TypeScript los montos viajan como **string** y no se hacen cuentas de plata en JavaScript: las hace Postgres. Se muestran con `Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' })`.
- **Fechas:** `timestamptz` en UTC. Las fechas de negocio (vencimientos) son `date` en la zona horaria del gimnasio (`America/Argentina/Buenos_Aires`). Se muestran como `dd/mm/aaaa`.
- **Errores de RPC:** se traducen con `toUserError()` de `src/lib/errors.ts`. Si agregás un código nuevo, agregalo ahí también.
- **Formularios:** React Hook Form + Zod. Un esquema Zod por formulario, en `packages/core`, compartido entre el cliente y la Server Action.
- **Componentes:** shadcn/ui en `packages/ui`. Server Components por defecto; `'use client'` solo donde hace falta interactividad.
- **Semáforo de acceso:** nunca solo color. Siempre ícono + texto ("Al día", "Vence pronto", "Vencida / sin plan").
- **Migraciones:** una por tarea, con nombre descriptivo, en `supabase/migrations/`. Nunca se edita una migración ya aplicada en staging o producción: se crea otra.
- **Commits:** chicos, uno por tarea o subtarea, en español: `feat(cobros): registrar pago con imputación FIFO`.

---

## 4. Definición de terminado (cada tarea)

Una tarea está terminada cuando **todo** esto es cierto:

- [ ] Cumple los criterios de aceptación de la tarea en `04_PLAN_DE_TAREAS.md`.
- [ ] `pnpm lint`, `pnpm typecheck` y `pnpm test` pasan.
- [ ] Si tocó la base: `supabase db reset` aplica todo desde cero y `supabase test db` pasa, incluidos los tests de acceso cruzado.
- [ ] Si tocó la base: `pnpm db:types` (PGlite, el mismo generador que verifica el CI) regeneró los tipos y quedaron commiteados.
- [ ] Si tocó una pantalla: probada en 375 px (celular) y en 1280 px; navegable con teclado; sin errores en la consola.
- [ ] No hay datos personales en logs nuevos.
- [ ] El reporte final dice qué se salteó o no se verificó.

---

## 5. Cuándo frenar y preguntar (no adivines)

- La tarea pide algo que choca con las reglas de seguridad de §2.
- Hace falta una cuenta, una clave, un dominio o un pago (eso lo hace el dueño: `07_TAREAS_HUMANAS.md`).
- Hay que cambiar una migración ya aplicada en staging o producción.
- Una decisión de producto no está escrita en los documentos.
- Un test de acceso cruzado falla y no sabés por qué.
- Pensás sumar una dependencia que no está en la lista de `02_ARQUITECTURA_Y_STACK.md`.

---

## 6. Prohibido

- Drizzle, Prisma o cualquier conexión directa a Postgres desde la app (saltean el RLS).
- `middleware.ts`: en Next.js 16 se llama `proxy.ts`.
- Las claves `anon` y `service_role` (legacy, se dan de baja a fines de 2026). Se usan `sb_publishable_…` y `sb_secret_…`.
- TypeScript 7.x: se usa 5.9.x hasta que Next.js lo soporte oficialmente.
- Food Scanner, Chart.js o cualquier pantalla de demo de un template.
- Guardar en caché del service worker páginas o respuestas con datos personales.
- Mercado Pago, WhatsApp, SMS, NextAuth, Clerk, Auth0, Stripe y Firebase en la v1.
- Mostrar el mensaje crudo de un error de Postgres al usuario.
