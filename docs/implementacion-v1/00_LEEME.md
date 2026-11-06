# GymBrOS v1.0 — Paquete de instrucciones para DeepSeek

> Creado el 06/11/2026 a partir de `docs/PROPUESTA_v2.md`, `docs/SEGURIDAD_Y_DATOS.md`, `docs/ADMIN_PLATAFORMA.md` y `negocio/PLANES_Y_PRECIOS.md`.
> Objetivo: que un agente (DeepSeek en tu harness) construya la v1.0 **haciendo el trabajo pesado**, sin tener que adivinar decisiones de producto, de seguridad ni de arquitectura.

---

## Qué ya está hecho y probado

| Pieza                                                                                                                                                                          | Estado                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Esquema completo de la base** (`sql/0001`–`0009` + `seed.sql`): 40 tablas, RLS, permisos, helpers, RPC de cobros, check-in, invitaciones, avisos, Admin y tareas programadas | ✅ **58 escenarios en verde** en Postgres 17 (PGlite): aislamiento entre gimnasios, MFA, idempotencia, FIFO, anulación, límite del plan, check-in, recargos, tareas, Admin sin dinero de socios, RLS en todas las tablas |
| **Módulo de cifrado** (`codigo-referencia/packages/crypto`)                                                                                                                    | ✅ **9 tests en verde** (cifrado, alteración, rotación, archivos, teléfonos argentinos con y sin 9, emails)                                                                                                              |
| **Código base de Next.js 16** (sesión, `proxy.ts` con CSP, worker de avisos, PWA, Admin con Cloudflare Access)                                                                 | ✅ **Chequeo de tipos estricto sin errores** contra las versiones actuales de cada librería                                                                                                                              |
| Lo que falta (pantallas, el resto de las RPC, tests pgTAP, E2E)                                                                                                                | 📋 Especificado con contrato y criterios de aceptación, para que lo haga DeepSeek                                                                                                                                        |

---

## Archivos y orden de lectura

| Archivo                      | Para quién | Qué tiene                                                                                                                                                |
| ---------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `00_LEEME.md`                | vos        | Este archivo                                                                                                                                             |
| **`AGENTS.md`**              | DeepSeek   | Reglas permanentes: estilo de trabajo, seguridad, convenciones, definición de terminado, cuándo frenar y qué está prohibido. **Va en la raíz del repo.** |
| `01_PROMPTS_DEEPSEEK.md`     | vos        | Prompts listos para pegar: primera sesión, cada tarea, revisión, problemas y cierre de fase                                                              |
| `02_ARQUITECTURA_Y_STACK.md` | DeepSeek   | Stack con versiones verificadas, estructura del repo, variables de entorno y código base                                                                 |
| `03_BASE_DE_DATOS_Y_RPC.md`  | DeepSeek   | Modelo de datos, catálogo de errores y contrato de cada RPC que falta                                                                                    |
| `04_PLAN_DE_TAREAS.md`       | los dos    | 43 tareas en 4 fases, cada una con "Terminado cuando"                                                                                                    |
| `05_PANTALLAS_Y_FLUJOS.md`   | DeepSeek   | Rutas, flujos, textos exactos y reglas de interfaz                                                                                                       |
| `06_PRUEBAS_Y_ACEPTACION.md` | los dos    | Cómo se prueba y la matriz que tiene que estar en verde antes del piloto                                                                                 |
| `07_TAREAS_HUMANAS.md`       | **vos**    | Cuentas, claves, DNS y legales que el agente no puede hacer                                                                                              |
| `sql/`                       | DeepSeek   | Migraciones de referencia + `prueba-rapida/` (`npm install && node test.mjs`)                                                                            |
| `codigo-referencia/`         | DeepSeek   | Archivos para copiar tal cual al repo                                                                                                                    |

---

## Cómo arrancar (paso a paso)

1. **Vos:** hacé H-01 (repo en GitHub) y H-02 (Docker Desktop). El resto de `07_TAREAS_HUMANAS.md` se va pidiendo a medida que lo necesite.
2. Creá la carpeta **vacía** `D:\Claude Code\GymBrOS\app` y abrila en tu harness de DeepSeek. No copies nada adentro todavía: el generador del monorepo (T00) necesita la carpeta vacía.
3. Pegá el **prompt de la primera sesión** (`01_PROMPTS_DEEPSEEK.md` §1). Ese prompt le indica dónde están estos documentos. Revisá que haya entendido; después decile "dale".
4. En la tarea T00, DeepSeek crea el monorepo en `app\gymbros` y copia esta carpeta a `gymbros\docs\implementacion-v1\` y `AGENTS.md` a la raíz de `gymbros`. Desde ahí trabaja siempre dentro de `gymbros`.
5. Para cada tarea, en orden: **prompt de tarea** (§2) → **revisión** (§3) → si está todo ✅, siguiente tarea.
6. Al final de cada fase: **cierre de fase** (§5). Si querés una segunda opinión, me pasás el resumen y lo reviso.

---

## Decisiones tomadas por defecto (cambialas cuando quieras)

Algunas decisiones estaban pendientes. Para que el agente no se trabe, el paquete asume esto:

| Tema                             | Por defecto                                                                              | Dónde se cambia                     |
| -------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------- |
| Funciones de cada plan           | **Todas habilitadas** en los 4 planes (las definís vos)                                  | Admin → `/planes`, o `sql/seed.sql` |
| Staff y sucursales por plan      | **Sin límite**                                                                           | Igual que arriba                    |
| Edad mínima para tener cuenta    | **18 años**. Los menores igual existen como ficha cargada por el gimnasio, sin cuenta.   | `upsert_my_profile` + textos        |
| MFA                              | Obligatorio para **todo** el staff (dueño, recepción y entrenador) y para la Admin       | `private.has_gym_role`              |
| Teléfono no verificado           | **No** bloquea la membresía (hay socios sin app); se verifica en persona en la recepción | `06` matriz #3                      |
| Proveedor de email               | **Resend**                                                                               | `02 §1`                             |
| Cobro de GymBrOS a los gimnasios | **Manual** desde la Admin (factura + pago registrado)                                    | v1.3: Mercado Pago                  |
| Un gimnasio Free por dueño       | Sí; el segundo gimnasio lo habilita el equipo                                            | `create_gym`                        |
| Gimnasio suspendido              | Solo lectura y exportación; los socios no hacen check-in                                 | `private.assert_gym_writable`       |
| Gráficos                         | **Ninguno** en la v1 (tablas y tarjetas)                                                 | v1.2                                |
| Colas                            | La tabla `notification_deliveries` hace de cola (sin pgmq)                               | `02 §5.6`                           |
| "Ver como" en la Admin           | **Fuera del piloto**, porque mostraría los cobros del gimnasio                           | `03 §5.10`                          |
| Template PWA verde oscuro        | Solo referencia visual, sin Food Scanner ni Chart.js, y con la licencia confirmada       | `02 §2`                             |

## De los links que pasaste, qué se usó

| Fuente                | Qué se tomó                                                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ponytail** (skill)  | Su filosofía, adaptada en `AGENTS.md` §1: el cambio más chico que resuelva todo, sin recortar seguridad, validación ni accesibilidad, y cerrar cada tarea diciendo qué no se verificó |
| **Vercel templates**  | _Turborepo & Next.js Starter_ (esqueleto del monorepo) y _Supabase Starter_ (referencia de las rutas de auth)                                                                         |
| **awesome-next.js**   | shadcn/ui y Zod, que ya estaban en el stack                                                                                                                                           |
| **awesome-templates** | Nada: los starters usan Stripe, NextAuth o Clerk, que chocan con Supabase y con "sin cobros en la app"                                                                                |

## Riesgos que tenés que conocer

- **Las claves de cifrado son irreemplazables.** Si se pierden, los teléfonos y emails de las fichas no se recuperan. Guardalas en un gestor de contraseñas **y** en Vercel.
- **iPhone:** el push funciona solo con la app instalada, y escanear el QR con la cámara abre Safari, que pide iniciar sesión una vez. Está documentado; en la v1.1 se puede sumar un escáner dentro de la app.
- **El paquete se probó en PGlite** (Postgres 17 en WASM) con una simulación de Supabase, no en un Supabase real. La tarea T02 lo confirma en Supabase local con pgTAP: si algo difiere, aparece ahí.
- **Versiones:** se verificaron el 06/11/2026. Si pasan meses, el agente tiene que respetar las **mayores** indicadas (sobre todo Next 16, TypeScript 5.9 y supabase-js 2).
