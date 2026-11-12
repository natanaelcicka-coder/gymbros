# Dependencias y seguridad de la cadena de suministro

Fecha: 11/11/2026 · Rama auditada: `feat/landing` · Nada tocado en staging ni en producción.

> **Actualizado tras la segunda ronda, 11/11/2026.** La segunda ronda (ejecución del plan de mejoras) **tampoco actualizó ninguna dependencia**: `pnpm-lock.yaml` y los `package.json` siguen sin cambios (`git status`). Lo que cambia en este documento son los conteos de tests (§3 y §6.1), el estado de P2-18 y el origen del aviso de `getSession()`, que ya se ubicó (§2.2). La primera ronda está commiteada y subida (commits `2e064c2` a `17ea7e5`); la segunda está sin commitear. Los dos hallazgos nuevos de la segunda ronda, **P2-27** (la plataforma podía quedar sin superadmin activo) y **P3-63** (`toUserError`), los dos **Corregido**, no son de dependencias ni de cadena de suministro: están en `AUDITORIA-INTEGRAL.md`.

Documento hermano de `docs/auditorias/AUDITORIA-INTEGRAL.md`. Usa los mismos códigos de hallazgo (P1-xx, P2-xx, P3-xx).

**En esta auditoría no se actualizó ninguna dependencia.** `pnpm-lock.yaml` y todos los `package.json` están idénticos a `HEAD` (comprobado con `git status`). Todo lo que figura en §3 es una recomendación, no un cambio hecho.

Etiquetas:

- **Confirmado**: comprobado en el código vivo, el lockfile o una corrida real.
- **Probable**: sale de leer el código o la configuración; no se ejecutó.
- **Potencial**: riesgo que depende de algo que no se pudo comprobar.
- **Recomendación**: mejora sugerida, no un defecto.
- **Corregido** / **Corregido en parte** / **Pendiente**: estado del arreglo en el árbol de trabajo (sin commit).

Sobre la verificación de los hallazgos: los P1 y P2 pasaron por un verificador adversarial. **Los P3 no fueron verificados**, salvo los que el verificador bajó desde P2 (en este documento: P3-27, P3-55, P3-56 y P3-57). En el resto de los P3 la confianza es la del auditor que lo reportó.

---

## Resumen para el dueño

- **Una sola vulnerabilidad conocida** en las dependencias, de severidad moderada, en una herramienta de lint (`minimatch`). No llega al código que corre en producción. No tiene arreglo limpio hoy (ver §2.1).
- **Ningún secreto en el repo ni en el historial** (**Confirmado** por búsqueda manual; gitleaks no se corrió en esta máquina).
- Las versiones están ordenadas: Next, React y TypeScript fijos; el resto con el lockfile respetado en el CI. Hay 13 paquetes con parche o menor disponible, de bajo riesgo, y 5 con salto mayor que conviene planificar o no aplicar.
- Se endureció el CI (**Corregido**, P3-57), se crearon los `.env.example` (**Corregido**, P2-17) y se cerró el caso en que la Admin dejaba de validar la audiencia de Cloudflare Access (**Corregido**, P3-27). El CI modificado ya está subido con la primera ronda, pero **su resultado no se pudo consultar** (`gh` sin sesión): sigue sin confirmarse.
- Quedan del lado del dueño: instalar gitleaks y activar el hook en este clon (P3-56), no cargar la secret key de Supabase en el proyecto de la Admin (P3-30) y revisar los cinco PR de Dependabot pendientes.
- No se pudo verificar nada de GitHub (protección de ramas, secret scanning), Vercel, Cloudflare ni staging.

---

## 1. Inventario de versiones

Fuentes: los 7 `package.json` del monorepo, `pnpm-lock.yaml` (versión resuelta) y `pnpm outdated -r` del 11/11/2026 (`resultados.md`). "Al día" significa que el paquete no apareció en `pnpm outdated`.

### 1.1 Plataforma y herramientas base

| Herramienta | Declarado | Instalado / usado | Última disponible | Nota |
|---|---|---|---|---|
| Node.js | `engines.node: >=24` (`package.json:5-7`) | Local: v26.13.0. CI: 24 (`.github/workflows/ci.yml:26`) | no figura en las fuentes | La máquina local y el CI usan versiones mayores distintas. No hay `.nvmrc` ni `.node-version` |
| pnpm | `packageManager: pnpm@10.34.9` (`package.json:4`) | 10.34.9 vía `npx -y pnpm@10.34.9` | no figura en las fuentes | pnpm y corepack no están en el PATH de esta máquina |
| Turborepo (`turbo`) | `^2.11.0` | 2.11.10 | al día | |
| Supabase CLI (`supabase`) | `^3.0.0` | 3.0.0 (lockfile, local y CI: `ci.yml:43` y `:67`) | 3.1.0 | El CI la fija a mano: si sube en el lockfile hay que subirla también ahí |
| TypeScript | `5.9.3` exacto en los 7 paquetes | 5.9.3 | 7.0.2 | **No aplicar**: AGENTS.md §6 |
| Next.js | `16.4.5` exacto | 16.4.5 | 16.4.6 | |
| React / React DOM | `19.3.0` exacto | 19.3.0 | 19.3.1 | |
| Lockfile | `lockfileVersion: '9.0'` | | | Sin `overrides` ni `patchedDependencies` |

### 1.2 Raíz (`package.json`) — todo es de desarrollo

| Dependencia | Rango | Instalada | Última | Uso |
|---|---|---|---|---|
| `@axe-core/playwright` | 4.14.0 | 4.14.0 | al día | dev (E2E) |
| `@electric-sql/pglite` | 0.5.15 | 0.5.15 | 0.5.16 | dev (`tools/db`) |
| `@gymbros/crypto` | workspace:* | enlace local | — | dev (`tools/keys/rotate.mts`) |
| `@playwright/test` | 1.65.0 | 1.65.0 | al día | dev (E2E) |
| `@supabase/supabase-js` | ^2.119.0 | 2.119.0 | al día | dev (`tools/`, `e2e/`) |
| `jose` | ^6.2.15 | 6.2.15 | 6.2.17 | dev (`e2e/cf-access-falso.mjs`) |
| `otpauth` | 9.6.0 | 9.6.0 | al día | dev (E2E, TOTP) |
| `prettier` | ^3.6.2 | 3.9.10 | 3.10.0 | dev |
| `supabase` | ^3.0.0 | 3.0.0 | 3.1.0 | dev (CLI) |
| `turbo` | ^2.11.0 | 2.11.10 | al día | dev |
| `typescript` | 5.9.3 | 5.9.3 | 7.0.2 (no aplicar) | dev |

### 1.3 `apps/app` (GymBrOS App)

| Dependencia | Rango | Instalada | Última | Uso |
|---|---|---|---|---|
| `@supabase/ssr` | ^0.12.0 | 0.12.7 | al día | runtime |
| `@supabase/supabase-js` | ^2.119.0 | 2.119.0 | al día | runtime |
| `lucide-react` | ^0.552.0 | 0.552.0 | 1.72.0 (mayor) | runtime |
| `next` | 16.4.5 | 16.4.5 | 16.4.6 | runtime |
| `papaparse` | ^5.7.0 | 5.7.0 | al día | runtime (servidor) |
| `qrcode` | ^1.5.4 | 1.5.4 | al día | runtime (servidor) |
| `react`, `react-dom` | 19.3.0 | 19.3.0 | 19.3.1 | runtime |
| `resend` | ^6.37.0 | 6.37.0 | 6.38.0 | runtime (servidor) |
| `web-push` | ^4.0.0 | 4.0.0 | al día | runtime (servidor) |
| `zod` | ^4.6.7 | 4.6.7 | al día | runtime |
| `@gymbros/core`, `crypto`, `db`, `ui` | workspace:* | enlace local | — | runtime |
| `@gymbros/config` | workspace:* | enlace local | — | dev |
| `@tailwindcss/postcss` | ^4.3.4 | 4.3.4 | 4.3.5 | dev (build) |
| `tailwindcss` | ^4 | 4.3.4 | 4.3.5 | dev (build) |
| `@types/node` | ^24.9.0 | 24.19.2 | 26.x (mayor) | dev |
| `@types/papaparse` | ^5.5.2 | 5.5.2 | al día | dev |
| `@types/qrcode` | ^1.5.6 | 1.5.6 | al día | dev |
| `@types/react`, `@types/react-dom` | ^19 | 19.3.0 | al día | dev |
| `@types/web-push` | ^3.6.4 | 3.6.4 | al día | dev |
| `eslint` | ^9 | 9.39.5 | 10.x (mayor) | dev |
| `typescript` | 5.9.3 | 5.9.3 | 7.0.2 (no aplicar) | dev |
| `vitest` | ^5.1.0 | 5.1.0 | al día | dev |

### 1.4 `apps/admin` (GymBrOS Admin)

| Dependencia | Rango | Instalada | Última | Uso |
|---|---|---|---|---|
| `@supabase/ssr` | ^0.12.0 | 0.12.7 | al día | runtime |
| `@supabase/supabase-js` | ^2.119.0 | 2.119.0 | al día | runtime (peer de `@supabase/ssr`; ver §4) |
| `jose` | ^6.2.15 | 6.2.15 | 6.2.17 | runtime (verifica el token de Cloudflare Access) |
| `next` | 16.4.5 | 16.4.5 | 16.4.6 | runtime |
| `papaparse` | ^5.7.0 | 5.7.0 | al día | runtime (servidor) |
| `react`, `react-dom` | 19.3.0 | 19.3.0 | 19.3.1 | runtime |
| `zod` | ^4.6.7 | 4.6.7 | al día | runtime |
| `@gymbros/core`, `crypto`, `db`, `ui` | workspace:* | enlace local | — | runtime |
| `@gymbros/config` | workspace:* | enlace local | — | dev |
| `@tailwindcss/postcss` | ^4.3.4 | 4.3.4 | 4.3.5 | dev (build) |
| `tailwindcss` | ^4 | 4.3.4 | 4.3.5 | dev (build) |
| `@types/node` | ^24.9.0 | 24.19.2 | 26.x (mayor) | dev |
| `@types/papaparse` | ^5.5.2 | 5.5.2 | al día | dev |
| `@types/react`, `@types/react-dom` | ^19 | 19.3.0 | al día | dev |
| `eslint` | ^9 | 9.39.5 | 10.x (mayor) | dev |
| `typescript` | 5.9.3 | 5.9.3 | 7.0.2 (no aplicar) | dev |
| `vitest` | ^5.1.0 | 5.1.0 | al día | dev |

### 1.5 `packages/config`

Las cuatro están declaradas como `dependencies`, pero son herramientas de lint: no corren en producción.

| Dependencia | Rango | Instalada | Última | Uso |
|---|---|---|---|---|
| `@eslint/js` | ^9.39.0 | 9.39.5 | 10.x (mayor) | dev (lint) |
| `eslint` | ^9.39.5 | 9.39.5 | 10.x (mayor) | dev (lint) |
| `eslint-config-next` | 16.4.5 | 16.4.5 | 16.4.6 | dev (lint) |
| `typescript-eslint` | ^8.46.0 | 8.72.1 | 8.72.2 | dev (lint) |

### 1.6 `packages/core`

| Dependencia | Rango | Instalada | Última | Uso |
|---|---|---|---|---|
| `zod` | ^4.6.7 | 4.6.7 | al día | runtime |
| `@eslint/js` | ^9.39.0 | 9.39.5 | 10.x (mayor) | dev |
| `@gymbros/config` | workspace:* | enlace local | — | dev |
| `@types/node` | ^24.9.0 | 24.19.2 | 26.x (mayor) | dev |
| `eslint` | ^9.39.5 | 9.39.5 | 10.x (mayor) | dev |
| `typescript` | 5.9.3 | 5.9.3 | 7.0.2 (no aplicar) | dev |
| `typescript-eslint` | ^8.46.0 | 8.72.1 | 8.72.2 | dev |
| `vitest` | ^5.1.0 | 5.1.0 | al día | dev |

### 1.7 `packages/crypto`

| Dependencia | Rango | Instalada | Última | Uso |
|---|---|---|---|---|
| `libphonenumber-js` | ^1.13.15 | 1.13.15 | 1.13.16 | runtime (servidor) |
| `server-only` | ^0.0.1 | 0.0.1 | al día | runtime (servidor) |
| `@eslint/js` | ^9.39.0 | 9.39.5 | 10.x (mayor) | dev |
| `@gymbros/config` | workspace:* | enlace local | — | dev |
| `@types/node` | ^24.9.0 | 24.19.2 | 26.x (mayor) | dev |
| `eslint` | ^9.39.5 | 9.39.5 | 10.x (mayor) | dev |
| `typescript` | 5.9.3 | 5.9.3 | 7.0.2 (no aplicar) | dev |
| `typescript-eslint` | ^8.46.0 | 8.72.1 | 8.72.2 | dev |
| `vitest` | ^5.1.0 | 5.1.0 | al día | dev |

El cifrado en sí usa `node:crypto` (plataforma), no una librería externa.

### 1.8 `packages/db`

Sin dependencias de runtime.

| Dependencia | Rango | Instalada | Última | Uso |
|---|---|---|---|---|
| `@eslint/js` | ^9.39.0 | 9.39.5 | 10.x (mayor) | dev |
| `@gymbros/config` | workspace:* | enlace local | — | dev |
| `eslint` | ^9.39.5 | 9.39.5 | 10.x (mayor) | dev |
| `typescript` | 5.9.3 | 5.9.3 | 7.0.2 (no aplicar) | dev |
| `typescript-eslint` | ^8.46.0 | 8.72.1 | 8.72.2 | dev |

### 1.9 `packages/ui`

| Dependencia | Rango | Instalada | Última | Uso |
|---|---|---|---|---|
| `@radix-ui/react-label` | ^2.1.7 | 2.1.17 | al día | runtime |
| `@radix-ui/react-slot` | ^1.2.3 | 1.5.0 | al día | runtime |
| `class-variance-authority` | ^0.7.1 | 0.7.1 | al día | runtime |
| `clsx` | ^2.1.1 | 2.1.1 | al día | runtime |
| `tailwind-merge` | ^3.3.1 | 3.7.0 | al día | runtime |
| `react` | peer `^19`; dev 19.3.0 | 19.3.0 | 19.3.1 | peer / dev |
| `@eslint/js` | ^9.39.0 | 9.39.5 | 10.x (mayor) | dev |
| `@gymbros/config` | workspace:* | enlace local | — | dev |
| `@types/react` | ^19 | 19.3.0 | al día | dev |
| `eslint` | ^9 | 9.39.5 | 10.x (mayor) | dev |
| `typescript` | 5.9.3 | 5.9.3 | 7.0.2 (no aplicar) | dev |
| `typescript-eslint` | ^8.46.0 | 8.72.1 | 8.72.2 | dev |

### 1.10 Fuera del workspace

`docs/implementacion-v1/sql/prueba-rapida/package.json` declara `@electric-sql/pglite 0.5.15`. No está en `pnpm-workspace.yaml` ni en el lockfile: es material de referencia. `tools/db/check.mjs` sí depende de un archivo de esa carpeta (`stubs.sql`, P3-60 punto e).

---

## 2. Vulnerabilidades identificadas

### 2.1 Lo que reporta `pnpm audit`

| Dato | Valor |
|---|---|
| Resultado | 1 vulnerabilidad, severidad **moderada** (igual con `--prod` y sin él) |
| Paquete | `minimatch`, versiones `>=7.0.0 <11.0.1` |
| Aviso | GHSA-g3hv-75wg-m249 (las fuentes no traen un número de CVE) |
| Versión instalada afectada | `minimatch@10.2.6` (`pnpm-lock.yaml:2281`) |
| Ruta | `packages/config` > `eslint-config-next` > `eslint-plugin-import` > `@typescript-eslint/parser` > `typescript-estree` > `minimatch` |

**Alcance real — Confirmado:** `minimatch` solo entra por las herramientas de lint. No está en el código que se despliega ni en el bundle del navegador. Aparece también con `--prod` porque `packages/config` declara ESLint como `dependencies` y no como `devDependencies` (§1.5); es un detalle de clasificación, no una exposición.

En el lockfile hay una segunda copia, `minimatch@3.1.5`, que está fuera del rango afectado.

**El CI no falla por esto:** corta en severidad alta (`pnpm audit --prod --audit-level=high`, `.github/workflows/ci.yml:33`).

**Estado: Pendiente.** No hay arreglo limpio hoy: `@typescript-eslint/typescript-estree@8.72.1` pide `minimatch ^10.2.2` y la versión corregida es la 11.0.1, o sea un salto mayor fuera de ese rango (**Confirmado** leyendo el `package.json` instalado). Las fuentes no dicen si `typescript-eslint 8.72.2` lo resuelve. Ver §3.3.

### 2.2 Hallazgos de la auditoría sobre cadena de suministro, secretos, CI y dependencias

| Código | Qué es | Etiqueta | Estado | Verif. |
|---|---|---|---|---|
| P2-15 | La rotación de claves no recifraba `gym_join_requests.phone_encrypted`; al retirar la clave vieja esos teléfonos quedaban ilegibles | Confirmado | **Corregido** (`tools/keys/rotate.mts`). El script no se corrió contra la base | sí |
| P2-16 | El simulacro de restore daba "Recifrados: 0" sin descifrar nada: pasaba aunque las claves fueran incorrectas | Confirmado | **Corregido en parte**: se agregó el modo `--verify`, no corrido. Falta que el dueño defina frecuencia y dónde se registra | sí |
| P2-17 | No existía ningún `.env.example` y el `.gitignore` de cada app lo habría ignorado | Confirmado | **Corregido**: `apps/app/.env.example`, `apps/admin/.env.example`, sin valores reales | sí |
| P2-18 | Sin tests de Server Actions, Route Handlers ni de la Admin; 4 RPC sin ningún test de base | Confirmado | **Corregido en parte** (segunda ronda): escenarios de base para las RPC que faltaban, tests del worker de avisos, de `toUserError`, de `getMyGyms` y del apto, y 4 E2E nuevos. La mayoría de las Server Actions y la pantalla de error siguen sin test | sí |
| P3-27 | `jwtVerify` sin algoritmo fijado; si faltaba `CF_ACCESS_AUD`, `jose` 6.2.15 no validaba la audiencia del token de Cloudflare Access | Confirmado | **Corregido** (`apps/admin/src/proxy.ts:26-29`: falla cerrado y fija `RS256`). Sin test unitario; lo cubre el E2E 04, que pasó | sí |
| P3-30 | `SUPABASE_SECRET_KEY` está definida en el entorno local de la Admin aunque su código no la lee | Confirmado | **Pendiente** (tarea del dueño). El `.env.example` nuevo de la Admin no la incluye | no |
| P3-39 | El worker de avisos usa `EMAIL_FROM` y `VAPID_SUBJECT` sin validarlas | Probable | **Pendiente** | no |
| P3-41 | No hay monitoreo de errores: ningún paquete `@sentry/*` instalado | Confirmado | **Hecho en código** (11/11/2026, `@sentry/nextjs` 11.11.0 sin datos personales, ver 02 §5.5). Se activa cuando el dueño carga `NEXT_PUBLIC_SENTRY_DSN` en Vercel | no |
| P3-55 | Test en falso: la guardia JS de "las `admin_*` no leen dinero de socios" no podía fallar nunca | Confirmado | **Corregido** (`tools/db/check.mjs`). No se vio fallar el escenario con una función mala inyectada | sí |
| P3-56 | El hook de gitleaks no está activo en este clon y gitleaks no está instalado: el único control de secretos corre en el CI, después del push | Confirmado | **Pendiente** (lo hace el dueño) | sí |
| P3-57 | CI: acciones de terceros por tag mutable, sin permisos mínimos ni timeouts | Confirmado | **Corregido** (ver detalle abajo). **El CI no se corrió** | sí |
| P3-58 | `turbo.json` no declara variables de entorno: en un build de Vercel, `TERMS_VERSION` podría no llegar ni invalidar la caché | Potencial | **Pendiente** | no |
| P3-59 | Dependencias de runtime con rango `^` | Confirmado | **Pendiente** (bajo: el CI usa `--frozen-lockfile`) | no |
| P3-60 | Documentación operativa: no hay pasos para rotar `SUPABASE_SECRET_KEY`, `CRON_SECRET`, `RESEND_API_KEY` ni VAPID; AGENTS.md §4 pide `pnpm db:types` y el CI verifica `pnpm db:types:local` | Confirmado | **Corregido en parte** (conteos y ruta); lo de rotación y tipos, pendiente | no |
| P3-61 | gitleaks excluye toda la carpeta `docs/implementacion-v1/` y no tiene reglas propias para `CRON_SECRET` ni `RESEND_API_KEY` (`.gitleaks.toml:33-39`) | Confirmado | **Pendiente** | no |
| P3-62 | `supabase/config.toml` solo describe el entorno local; la configuración de Auth de producción no está versionada | Confirmado | **Pendiente** | no |

**Detalle de P3-57 (CI), Confirmado con `git diff`:**

- `permissions: contents: read` a nivel workflow (`ci.yml:13-14`). El job `secrets` conserva su bloque propio.
- `timeout-minutes` en los seis jobs: 30 en `database` y `e2e`, 15 en el resto. Los 30 minutos no están medidos contra una corrida real.
- Las tres acciones de terceros quedaron fijadas por SHA con el tag en comentario: `pnpm/action-setup` (v4.3.0), `supabase/setup-cli` (v1.7.3) y `gitleaks/gitleaks-action` (v2.3.9). El agente de corrección y el revisor resolvieron los SHA con `git ls-remote`; no se volvieron a comprobar al escribir este documento.
- Siguen por tag mayor las acciones de GitHub: `actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4`.
- El verificador **refutó** una parte del hallazgo original: el CLI de Supabase no estaba en `latest`; ya estaba fijo en 3.0.0 desde el commit 77886a4.

**Aviso de `getSession()` en el log de los E2E — ubicado en la segunda ronda:** lo dispara `supabase.auth.mfa.getAuthenticatorAssuranceLevel()` llamado sin JWT en `apps/app/src/app/seguridad/mfa/page.tsx:14` y `apps/app/src/app/auth/reset/page.tsx:11`: `auth-js` 2.119.0 lee `session.user.factors` de la cookie y ese acceso emite el aviso. `@supabase/ssr` 0.12.7 no lee `session.user` y el proxy usa `getClaims`. **No decide ningún permiso** (AGENTS.md §2.4): en una pantalla elige qué formulario mostrar y en la otra una redirección de comodidad; el `aal2` lo exigen la base y Supabase Auth. Coincidieron el agente de corrección y su revisor. Sale de leer el código de la librería: **el aviso no se reprodujo en ejecución**. Sin cambios de código. En las apps sigue sin haber ninguna llamada literal a `getSession()`.

### 2.3 Lo que los auditores encontraron bien

Esto lo reportó el auditor de infraestructura como comprobado. No lo repitió el verificador, salvo donde coincide con un hallazgo de la tabla anterior.

- **Sin secretos versionados**: búsqueda de `sb_secret_`, claves privadas, JWT y base64 en los archivos trackeados y en el historial, sin resultados reales. Nunca se versionó un `.env`, `.pem` ni `.demo-local.json`.
- `.gitignore` cubre `.env`, `.env.*`, `.demo-local.json`, `test-results/`, `playwright-report/`, `.vercel/` y `supabase/.temp/`.
- `.gitleaks.toml` extiende las reglas de fábrica y `.gitleaksignore` tiene solo dos huellas, las dos falsos positivos de los E2E.
- CI: `pnpm install --frozen-lockfile` en los cuatro jobs que instalan dependencias, `pnpm audit`, gitleaks con el historial completo, verificación de que los tipos generados están al día, y ningún secreto propio en el workflow (las claves de cifrado del E2E se generan en el momento).
- Dependabot configurado para npm y github-actions, semanal (`.github/dependabot.yml`).
- pnpm 10 sin `onlyBuiltDependencies`: los scripts de instalación de las dependencias quedan bloqueados por defecto.
- ESLint prohíbe importar `server/privileged` fuera de las carpetas permitidas y prohíbe drizzle, prisma y pg (`packages/config/eslint.config.mjs:7-33`).
- Los bundles del navegador no contienen secretos ni librerías de servidor (`papaparse`, `qrcode`, `libphonenumber-js`). Medido sobre builds anteriores a las correcciones; no se repitió después.
- Las credenciales de demo abortan si la URL no es local.

Un cuidado que dejó anotado el auditor: durante la revisión imprimió por consola el contenido de `.demo-local.json` (cuenta de demo local, ignorada por git). **Recomendación:** si esa cuenta importa, regenerarla con `probar-local.cmd -ConDatos`.

---

## 3. Actualizaciones recomendadas

Ninguna de estas se aplicó. Las fuentes no traen el detalle de qué corrige cada versión (no se leyeron los changelogs): donde dice "parche" es por el número de versión, no por un aviso de seguridad conocido.

**Validación común** después de cualquier actualización, en este orden. En esta máquina pnpm no está en el PATH: anteponer `npx -y pnpm@10.34.9` en lugar de `pnpm`.

```
pnpm install                 # regenera el lockfile
pnpm lint
pnpm typecheck
pnpm test                    # hoy: 131 tests
pnpm db:check                # hoy: 462 OK
pnpm build
pnpm e2e                     # hoy: 13 de 13; necesita Supabase local y los puertos 3000 y 3001 libres (o E2E_APP_PORT / E2E_ADMIN_PORT)
pnpm audit --prod --audit-level=high
```

Si la actualización toca la base o el CLI de Supabase, sumar `pnpm db:test` (pgTAP, hoy 87 aserciones en 4 archivos) y `pnpm db:concurrencia`.

Conviene que estos cambios entren por los PR de Dependabot, que corren el CI completo, y no a mano. No se pudo comprobar si hay PR de npm abiertos (solo se ven cinco ramas de github-actions).

### 3.1 Aplicar ya (parches y menores)

| Actualización | Dónde se cambia | Qué resuelve | Riesgo | Validación específica |
|---|---|---|---|---|
| `next` y `eslint-config-next` 16.4.5 → 16.4.6 | Versión exacta en `apps/app`, `apps/admin` y `packages/config` (las tres a la vez) | Parche del framework | Bajo. Es el paquete más expuesto: revisar CSP con nonce y `proxy.ts` | Validación común completa; el E2E 04 cubre el proxy de la Admin |
| `react` y `react-dom` 19.3.0 → 19.3.1 | Versión exacta en `apps/app`, `apps/admin` y `packages/ui` | Parche | Bajo | Validación común; E2E |
| `jose` 6.2.15 → 6.2.17 | Rango `^` en `apps/admin` y raíz: alcanza con actualizar el lockfile | Parche de la librería que verifica el token de Cloudflare Access | Bajo, pero es la capa 1 de la Admin | `pnpm e2e` (el 04 prueba token ausente y token `alg: none`). Releer que `audience` y `algorithms` se sigan exigiendo (P3-27) |
| `resend` 6.37.0 → 6.38.0 | Lockfile (`apps/app`) | Menor | Bajo. **No se puede validar de punta a punta**: no hay envío real de email en local | `pnpm test`, `pnpm build`; envío real recién en staging |
| `libphonenumber-js` 1.13.15 → 1.13.16 | Lockfile (`packages/crypto`) | Parche (datos de numeración) | Bajo. Toca la normalización de teléfonos, de la que depende el índice ciego | `pnpm test` (crypto: 11 tests) y `pnpm db:check` |
| `tailwindcss` y `@tailwindcss/postcss` 4.3.4 → 4.3.5 | Lockfile | Parche | Bajo; es build de estilos | `pnpm build` y mirar una pantalla a 375 px y 1280 px |
| `typescript-eslint` 8.72.1 → 8.72.2 | Lockfile | Parche de lint | Muy bajo | `pnpm lint`; volver a correr `pnpm audit` para ver si cambia lo de `minimatch` |
| `prettier` 3.9.10 → 3.10.0 | Lockfile (raíz) | Menor | Muy bajo; puede cambiar formato | `pnpm format` y revisar que el diff sea solo de formato |
| `@electric-sql/pglite` 0.5.15 → 0.5.16 | Versión exacta en la raíz | Parche del Postgres en WASM de las pruebas | Bajo; solo pruebas | `pnpm db:check` (462 OK) y `pnpm db:types:local` sin diferencias en `packages/db/src/database.types.ts` |
| Supabase CLI 3.0.0 → 3.1.0 | Lockfile **y** `.github/workflows/ci.yml:43` y `:67` | Menor del CLI | Medio-bajo: el CLI levanta el stack local y aplica migraciones | `pnpm db:start`, `pnpm db:test`, `pnpm db:concurrencia`, `pnpm e2e`. `pnpm db:reset` borra los datos de demo locales |

Orden sugerido: primero las de lint y pruebas (no tocan producción), después `jose`, `libphonenumber-js` y `resend`, y al final `next` y `react` juntas.

### 3.2 Planificar (saltos mayores)

| Actualización | Qué resuelve | Riesgo | Cómo validarla |
|---|---|---|---|
| `eslint` y `@eslint/js` 9.39.5 → 10.x | Mantenerse en la versión con soporte | Medio. Hay que confirmar antes que `eslint-config-next` 16 y `typescript-eslint` 8 soportan ESLint 10 (no figura en las fuentes). Los rangos están repartidos en 7 `package.json` (§4.2) | `pnpm lint` en los 6 paquetes; comprobar que siguen activas las reglas `no-restricted-imports` de `packages/config/eslint.config.mjs:7-33`, que son un control de seguridad |
| `lucide-react` 0.552.0 → 1.72.0 | Íconos; sin motivo de seguridad conocido | Medio-bajo: un salto a 1.x puede renombrar o quitar íconos. Se usa en cliente en `kiosk.tsx` y `landing-nav.tsx` | `pnpm typecheck` (un ícono renombrado rompe el import), `pnpm build`, E2E 06 y revisión visual del kiosco y la landing |
| `@types/node` 24.19.2 → 26.x | Tipos de Node 26 | **Atarlo a la decisión de versión de Node.** El repo apunta a Node 24 (CI y `engines`). Subir los tipos sin subir el runtime permite usar APIs que el CI no tiene | Solo junto con un cambio de `node-version` en el CI; después, validación común |
| Acciones de GitHub: `checkout` 7, `setup-node` 7, `gitleaks-action` 3, `pnpm/action-setup` 6, `supabase/setup-cli` 3 | Cinco PR de Dependabot ya abiertos (ramas `origin/dependabot/github_actions/*`) | Medio: cambian las mismas líneas que se acaban de fijar por SHA (P3-57) | Solo corriendo el CI en el PR. Revisar que gitleaks siga comentando y que `setup-cli` siga instalando la 3.0.0. Mantener el formato `@<sha> # vX.Y.Z` |

### 3.3 No aplicar

| Actualización | Motivo |
|---|---|
| `typescript` 5.9.3 → 7.0.2 | **Prohibido por AGENTS.md §6**: se usa 5.9.x hasta que Next.js soporte TypeScript 7 oficialmente. Si Dependabot lo propone, cerrar el PR |
| Forzar `minimatch` a 11.0.1 con un `override` de pnpm | Cierra el aviso de `pnpm audit`, pero impone un salto mayor a `typescript-estree`, que pide `^10.2.2`. El riesgo de romper el lint es mayor que el de una vulnerabilidad moderada en una herramienta que no corre en producción. **Recomendación:** esperar a que `typescript-eslint` suba su dependencia y volver a correr `pnpm audit` después de cada actualización de lint |
| Instalar `react-hook-form` | No está instalado y el código no lo necesita (§4.3). Es decisión del dueño cambiar la regla escrita, no instalar la librería |

---

## 4. Dependencias duplicadas, innecesarias o faltantes

Cada punto se volvió a comprobar con grep sobre el árbol de trabajo antes de escribirlo.

### 4.1 Duplicadas en el lockfile

**Confirmado.** Ninguna dependencia directa está instalada en dos versiones: `next`, `react`, `zod`, `typescript`, `@supabase/supabase-js`, `vite` y `vitest` tienen una sola copia. Las 20 con más de una versión son todas transitivas de herramientas (ESLint, PostCSS, Playwright): `@eslint-community/eslint-utils`, `@noble/hashes`, `balanced-match`, `brace-expansion`, `debug`, `emoji-regex`, `eslint-visitor-keys`, `find-up`, `glob-parent`, `globals`, `ignore`, `json5`, `locate-path`, `minimatch`, `p-limit`, `p-locate`, `picomatch`, `postcss`, `semver` y `tslib`. No requieren acción.

### 4.2 Declaraciones repetidas o inconsistentes

| Punto | Evidencia | Etiqueta |
|---|---|---|
| Herramientas de lint declaradas como `dependencies` en `packages/config` | `packages/config/package.json` | Confirmado. Por eso `pnpm audit --prod` reporta `minimatch`. **Recomendación** de bajo valor: no hace falta moverlas |
| `@eslint/js`, `eslint` y `typescript-eslint` repetidos en `core`, `crypto`, `db` y `ui`, además de `config` | Los cinco `package.json` | Confirmado. Con rangos distintos para lo mismo: `eslint` es `^9` en las apps y en `ui`, y `^9.39.5` en el resto. Resuelven a la misma versión. Simplificar al planificar ESLint 10 |
| Rangos muy abiertos: `tailwindcss ^4`, `@types/react ^19`, `@types/react-dom ^19`, `eslint ^9` | `apps/*/package.json`, `packages/ui/package.json` | Confirmado. Sin efecto mientras el lockfile no se regenere (P3-59) |
| `jose` declarada en la raíz y en la Admin | Se usa en los dos lugares: `e2e/cf-access-falso.mjs` y `apps/admin/src/proxy.ts` | Confirmado. Está bien |
| `@electric-sql/pglite` fijada también en `docs/implementacion-v1/sql/prueba-rapida/package.json` | Fuera del workspace | Confirmado. **Probable:** Dependabot no la actualiza, porque solo mira la raíz |

### 4.3 Innecesarias

**No se encontró ninguna dependencia sin uso.** El auditor de arquitectura comprobó que cada dependencia de cada `package.json` tiene al menos un import. Se repitió la comprobación para las que podían generar duda:

- `@supabase/supabase-js` en `apps/admin`: no hay ningún import directo en `apps/admin/src` (**Confirmado**). No sobra: es dependencia peer de `@supabase/ssr` (el lockfile resuelve `@supabase/ssr 0.12.7(@supabase/supabase-js@2.119.0)`).
- `papaparse` en la Admin: se usa en `apps/admin/src/app/(admin)/facturacion/exportar/route.ts`.
- `otpauth`, `@axe-core/playwright`, `@electric-sql/pglite` y `@supabase/supabase-js` de la raíz: se usan en `e2e/` y `tools/`.

Lo que sí sobra es **una variable, no un paquete**: `SUPABASE_SECRET_KEY` en el entorno de la Admin (P3-30).

P3-50 (**Pendiente**, sin verificar): el barrel de `@gymbros/core` mete `zod` en el bundle del navegador de cuatro rutas, unos 31 KB gzip según el auditor. No es una dependencia de más sino una forma de importar. `packages/core/package.json` no declara `sideEffects` (**Confirmado**).

### 4.4 Faltantes

| Punto | Evidencia | Etiqueta y estado |
|---|---|---|
| `server-only` se importa en las dos apps pero solo está declarado en `packages/crypto` | `import 'server-only'` en 12 archivos de `apps/app` y 5 de `apps/admin`; ninguno de los dos `package.json` lo lista | **Confirmado** (el auditor contó 16; hoy son 17). Funciona porque Next lo resuelve por dentro. **Probable:** un test de Vitest sobre esos módulos no lo encontraría. Parte de P3-54, **Pendiente**. **Recomendación:** declararlo en las dos apps |
| La Admin usa `@gymbros/crypto` y no lo lista en `transpilePackages` | `apps/admin/next.config.ts:20` frente a `apps/app/next.config.ts:22`; al menos tres archivos de la Admin lo importan | **Confirmado**. Compila igual (el build pasa). Parte de P3-54, **Pendiente** |
| React Hook Form: AGENTS.md §3 y `02_ARQUITECTURA_Y_STACK.md:25` lo piden; no está instalado ni se usa | Sin resultados para `react-hook-form` ni `@hookform` en los `package.json`, el código y el lockfile | **Confirmado**. P3-49, **Pendiente**. Decisión del dueño: el auditor recomienda corregir la regla escrita y **no instalar** la librería |
| Monitoreo de errores (Sentry) | Ninguna entrada `@sentry` en el lockfile | **Confirmado**. P3-41, **Pendiente**. Necesita cuenta y DSN, y una revisión de privacidad antes de activarlo (AGENTS.md §2.6). El auditor propone una alternativa sin dependencia nueva: una alerta diaria de la cola de avisos |
| Proveedor de Google: el botón "Entrar con Google" existe, pero el proveedor no está configurado en `supabase/config.toml` | P3-35 | Confirmado por el auditor, sin verificar. No es un paquete faltante: es configuración y una tarea humana (H-05). **Pendiente** |

---

## 5. Lockfile y reproducibilidad

**Lo que está bien — Confirmado:**

- Hay un único `pnpm-lock.yaml` (formato 9.0) para todo el monorepo, versionado y sin cambios en esta auditoría.
- El CI instala con `pnpm install --frozen-lockfile` en `quality`, `e2e`, `database-pglite` y `build`: si el lockfile no coincide con los `package.json`, el job falla.
- `packageManager` fija pnpm en 10.34.9. `playwright.config.ts:5` y `tools/dev/probar-local.ps1:13` usan esa misma versión con `npx -y pnpm@10.34.9`.
- Next, React, TypeScript, Playwright, axe, PGlite y otpauth están fijados en versión exacta.
- Sin `overrides` ni `patchedDependencies`: lo instalado es lo que publican los autores.
- El CLI de Supabase coincide en los tres lugares: lockfile, CI y máquina local (3.0.0).

**Puntos flojos:**

| Punto | Detalle | Etiqueta |
|---|---|---|
| Rangos `^` en dependencias de runtime | `@supabase/ssr`, `@supabase/supabase-js`, `zod`, `resend`, `web-push`, `jose`, `papaparse`, `qrcode`, `lucide-react`, `libphonenumber-js` y los paquetes de `packages/ui`. El riesgo aparece solo al regenerar el lockfile: entran menores sin que nadie los revise | Confirmado (P3-59, **Pendiente**). **Recomendación** del auditor: fijar en versión exacta las de seguridad (`@supabase/*`, `jose`) y dejar que Dependabot proponga los cambios |
| Node sin fijar | `engines` dice `>=24` sin tope y no hay `.nvmrc`. El CI corre Node 24; esta máquina, Node 26.13.0 | Confirmado. **Potencial:** algo que pasa en local puede fallar en el CI o al revés. Todas las corridas de esta auditoría fueron con Node 26; ninguna con Node 24 |
| pnpm se baja en caliente | `npx -y pnpm@10.34.9` descarga pnpm en cada máquina que no lo tenga. La versión está fijada | Confirmado. Riesgo bajo |
| `turbo.json` sin variables de entorno declaradas | Ver P3-58 | Potencial. No se ejecutó contra un deploy |
| Acciones de GitHub por tag mayor | `actions/checkout`, `actions/setup-node`, `actions/upload-artifact` | Confirmado. Las de terceros ya están por SHA (P3-57) |
| `runs-on: ubuntu-latest` en cinco de los seis jobs | Solo `e2e` está fijo en `ubuntu-24.04` | Confirmado. La imagen puede cambiar sin ningún commit |
| Dos generadores de tipos | AGENTS.md §4 pide `pnpm db:types` (CLI de Supabase) y el CI verifica `pnpm db:types:local` (generador propio sobre PGlite). Nadie comparó que den lo mismo | Potencial (parte sin hacer de P3-60, que está **Corregido en parte**) |
| `supabase db reset` desde cero en Postgres real | No se corrió en esta auditoría (habría borrado los datos de demo locales). PGlite sí aplica todas las migraciones desde cero, y el job `database` del CI lo hace en cada corrida | No verificado en local |

---

## 6. Verificaciones realizadas y las que no se pudieron hacer

### 6.1 Realizadas

| Verificación | Resultado |
|---|---|
| `pnpm audit --prod` y `pnpm audit` | 1 moderada (`minimatch`), solo herramienta de lint |
| `pnpm outdated -r` | 13 paquetes con parche o menor disponible; 5 con salto mayor (§3) |
| Lockfile y `package.json` sin cambios | `git status` y `git diff --stat`: sin diferencias |
| Lectura de los 7 `package.json` y de la sección `importers` del lockfile | Tablas de §1 |
| Versiones duplicadas en el lockfile | 20 paquetes, todos transitivos de herramientas |
| Rango de `minimatch` que pide `typescript-estree` | `^10.2.2`, leído del paquete instalado |
| Grep de §4 | `server-only`, `react-hook-form`, `@sentry`, imports de `supabase-js`, `jose`, `papaparse`, `transpilePackages`, `sideEffects`, `overrides`, `getSession()` |
| `git diff` de `.github/workflows/ci.yml` | Permisos, timeouts y SHA de P3-57 presentes |
| `apps/admin/src/proxy.ts:26-29` | Falla cerrado sin `CF_ACCESS_AUD` y fija `RS256` (P3-27) |
| `git config --get core.hooksPath` | Vacío: el hook sigue inactivo (P3-56) |
| Suites después de la primera ronda | lint y typecheck pasan; 111 tests unitarios; PGlite 384 OK; pgTAP 40; concurrencia 4 OK; build pasa; E2E 9 de 9 |
| Suites después de la segunda ronda | lint y typecheck pasan; 131 tests unitarios (core 78, crypto 12, app 39, admin 2); PGlite 462 OK, 0 fallas; pgTAP 87 en 4 archivos; concurrencia 6 OK; build pasa; E2E 13 de 13, corridos contra `next start` en los puertos 3100 y 3101 |
| Lockfile y `package.json` después de la segunda ronda | Sin cambios (`git status`) |
| Origen del aviso de `getSession()` | Ubicado leyendo el código de `auth-js`; no decide permisos (§2.2) |
| Búsqueda de secretos en archivos trackeados e historial | Sin resultados reales. La hizo el auditor de infraestructura, a mano |
| SHA de las acciones del CI | Resueltos con `git ls-remote` por el agente de corrección y por su revisor |

### 6.2 No realizadas o imposibles de hacer

Nada de esta lista se declara seguro.

| Qué | Por qué |
|---|---|
| Ver el resultado del CI con el workflow modificado | La primera ronda está subida, pero el CI no se pudo consultar (`gh` sin sesión). La segunda ronda no está subida. Es la única validación real de los permisos, los timeouts y los SHA |
| Correr gitleaks (local o sobre el historial) | No está instalado en esta máquina. La ausencia de secretos sale de búsquedas manuales |
| Protección de la rama `main`, secret scanning, push protection, permisos por defecto del `GITHUB_TOKEN`, visibilidad del repo | `gh` no está instalado y no se consultó la API de GitHub |
| Estado de los PR de Dependabot de npm | Solo se ven las cinco ramas remotas de github-actions |
| Variables y secretos cargados en Vercel, Cloudflare Access, Vault y Supabase staging | Sin acceso. Producción no existe todavía. Incluye si `CF_ACCESS_AUD` está cargada y si la secret key está en el proyecto de la Admin |
| Envíos reales con Resend y web-push | No hay claves reales en local: no se puede validar una actualización de `resend` o `web-push` de punta a punta |
| Probar alguna actualización de dependencias | No se aplicó ninguna. Los riesgos de §3 son estimados, no medidos |
| Leer los changelogs de las versiones nuevas | No figura en las fuentes. No se sabe qué corrige cada parche ni si `typescript-eslint 8.72.2` resuelve lo de `minimatch` |
| Compatibilidad de ESLint 10 con `eslint-config-next` 16 y `typescript-eslint` 8 | No figura en las fuentes |
| Correr las suites con Node 24 (la versión del CI) | Todas las corridas locales fueron con Node 26.13.0 |
| `rotate-keys` y `rotate-keys -- --verify` contra una base | No se corrieron (P2-15, P2-16) |
| `supabase db reset` en Postgres real | Habría borrado los datos de demo locales del dueño |
| Comportamiento de `jose` con `audience` indefinida | Leído en el código de la librería, no ejecutado. Ya no aplica tras la corrección de P3-27 |
| Efecto del modo estricto de Turborepo sobre `TERMS_VERSION` en Vercel (P3-58) | Razonado desde la documentación, no ejecutado |
| Reproducir en ejecución el aviso de `getSession()` | El origen se ubicó leyendo la librería (§2.2); no se reprodujo |
| Bundles del navegador después de las correcciones | La búsqueda de secretos y librerías de servidor en los chunks se hizo sobre builds anteriores |
| Los P3 de este documento sin verificador | P3-30, P3-39, P3-41, P3-49, P3-50, P3-54, P3-58, P3-59, P3-60, P3-61, P3-62 y P3-35 |

---

## Próximos pasos sugeridos

1. Dueño: instalar gitleaks, correr `git config core.hooksPath .githooks` y activar secret scanning y push protection en GitHub (P3-56).
2. Subir la rama y mirar el CI en verde con el workflow nuevo (P3-57).
3. Aplicar los parches de §3.1 por los PR de Dependabot, con la validación común.
4. Revisar los cinco PR de acciones de GitHub manteniendo los SHA fijos.
5. Dueño: no cargar `SUPABASE_SECRET_KEY` en el proyecto de Vercel de la Admin y sacarla de su `.env.local` (P3-30).
6. Decidir la versión de Node (24 o 26) y fijarla en un solo lugar.
7. Cerrar cualquier PR que proponga TypeScript 7.
