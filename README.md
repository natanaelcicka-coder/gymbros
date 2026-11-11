<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/app/public/brand/asset-2.svg">
  <img src="apps/app/public/brand/asset-1.svg" alt="GymBrOS" width="360">
</picture>

### Tu gimnasio, en orden.

Cuotas, check-in con QR y avisos en un solo lugar, para gimnasios de Argentina.<br>
El gimnasio cobra como siempre: GymBrOS registra quién pagó, quién debe y quién entró.

![Next.js 16](https://img.shields.io/badge/Next.js-16-0b0b0b?style=flat-square&logo=nextdotjs&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-0b0b0b?style=flat-square&logo=react&logoColor=c8f032)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20RLS-0b0b0b?style=flat-square&logo=supabase&logoColor=c8f032)
![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-0b0b0b?style=flat-square&logo=typescript&logoColor=c8f032)
![pnpm + Turborepo](https://img.shields.io/badge/pnpm-Turborepo-0b0b0b?style=flat-square&logo=pnpm&logoColor=c8f032)

<br>

<img src="docs/readme/portada.png" alt="La landing de GymBrOS en escritorio y en el celular" width="100%">

</div>

<br>

## Qué hace

|                          |                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------- |
| **Cobros registrados**   | El gimnasio anota el pago y la cuota se actualiza sola. GymBrOS no toca la plata. |
| **Check-in con QR**      | Una tablet en la recepción muestra un QR que cambia cada 30 segundos.             |
| **Morosos y en riesgo**  | Quién debe y cuánto, y quién dejó de venir antes de que se dé de baja.            |
| **Carnet del socio**     | El socio ve su cuota, su plan y su estado desde el navegador del celular.         |
| **Importación**          | Los socios se traen desde una planilla CSV, con vista previa fila por fila.       |
| **Apto físico y avisos** | Aptos cifrados con vencimiento; avisos por email y notificación.                  |

> [!IMPORTANT]
> **GymBrOS no cobra a los socios.** El gimnasio registra que le pagaron; no hay pasarela ni comisión (ver [`AGENTS.md`](AGENTS.md)).

## El repositorio

Monorepo de **pnpm + Turborepo**:

| Carpeta                   | Qué es                                                   |
| ------------------------- | -------------------------------------------------------- |
| `apps/app`                | PWA del deportista + panel del gimnasio (Next.js 16)     |
| `apps/admin`              | Admin de GymBrOS (interno, detrás de Cloudflare Access)  |
| `packages/core`           | Formatos, plantillas de avisos y esquemas Zod            |
| `packages/crypto`         | Cifrado por campo e índice ciego (solo servidor)         |
| `packages/db`             | Tipos generados de la base                               |
| `packages/ui`             | Componentes y tokens de diseño                           |
| `packages/config`         | tsconfig, ESLint y Prettier compartidos                  |
| `supabase/`               | Migraciones, seed, plantillas de mail y tests pgTAP      |
| `e2e/`                    | Pruebas de punta a punta con Playwright y axe            |
| `docs/implementacion-v1/` | El paquete de instrucciones de la v1 (manda `AGENTS.md`) |

## Probarlo en tu máquina

Necesitás **Docker Desktop** y **Node 24 o más**. Después, doble clic en `probar-local.cmd`, o desde una
terminal en esta carpeta:

| Comando                        | Qué hace                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------- |
| `.\probar-local.cmd`           | Prende Docker, levanta Supabase local, la app y la Admin, y abre el navegador   |
| `.\probar-local.cmd -ConDatos` | Lo mismo y crea una cuenta con un gimnasio de prueba (8 socios, planes y pagos) |
| `.\probar-local.cmd -Codigo`   | El código de 6 números de la cuenta de prueba (segundo factor)                  |
| `.\probar-local.cmd -Detener`  | Apaga Supabase y Docker                                                         |

La primera vez tarda varios minutos (baja Supabase). Queda abierto:

| Qué               | Dónde                  |                                                       |
| ----------------- | ---------------------- | ----------------------------------------------------- |
| **App**           | http://localhost:3000  | Landing, pantallas del socio y panel del gimnasio     |
| **Admin**         | http://localhost:3001  | Gimnasios, planes y la landing                        |
| **Correos**       | http://127.0.0.1:54324 | Los mails de confirmación llegan acá, no a tu casilla |
| **Base de datos** | http://127.0.0.1:54323 | Supabase Studio, para mirar o tocar las tablas        |

Con `-ConDatos` la consola muestra el email, la contraseña y la clave del segundo factor de la cuenta de
prueba (también quedan en `.demo-local.json`, que no va a git). Esa cuenta es dueña del gimnasio y
superadmin de la Admin. Todo vive en tu máquina: nada de esto toca la base de producción.

## Puesta en marcha para programar

```bash
corepack enable                       # o: npm i -g pnpm@10
pnpm install
git config core.hooksPath .githooks   # hook de gitleaks antes de cada commit
cp apps/app/.env.example apps/app/.env.local
cp apps/admin/.env.example apps/admin/.env.local
pnpm db:start                         # Supabase local (necesita Docker)
pnpm db:reset                         # aplica las migraciones + seed
pnpm db:types                         # regenera packages/db/src/database.types.ts
pnpm dev                              # app en :3000, admin en :3001
```

## Comandos

| Comando                                               | Qué hace                                           |
| ----------------------------------------------------- | -------------------------------------------------- |
| `pnpm dev` · `pnpm build`                             | Las dos apps en desarrollo · build de producción   |
| `pnpm lint` · `pnpm typecheck` · `pnpm test`          | Calidad (turbo, por paquete)                       |
| `pnpm e2e`                                            | Pruebas de punta a punta (después de `pnpm build`) |
| `pnpm db:start` · `db:reset` · `db:test` · `db:types` | Base local (Docker)                                |
| `pnpm db:check` · `db:types:local`                    | Base sin Docker (PGlite)                           |
| `pnpm db:concurrencia`                                | Dos conexiones a la vez contra Supabase local      |
| `pnpm db:carga -- --local`                            | 5000 socios y medición de velocidad                |
| `pnpm rotate-keys`                                    | Recifra los datos con una clave nueva              |

## Cómo se prueba

| Qué                             | Cuántas | Dónde                       |
| ------------------------------- | ------: | --------------------------- |
| Escenarios de base (sin Docker) |     368 | `tools/db/check.mjs`        |
| pgTAP sobre Postgres real       |      39 | `supabase/tests/`           |
| Concurrencia con dos conexiones |       4 | `tools/db/concurrencia.mjs` |
| E2E con Playwright + axe        |       8 | `e2e/`                      |
| Unitarias                       |     101 | `packages/*` y `apps/app`   |

Las pruebas de aislamiento recorren solas toda tabla con `gym_id` y toda función con `p_gym_id`: una
nueva queda cubierta sin escribir nada.

## Seguridad

- **Cada gimnasio ve solo lo suyo**: RLS en todas las tablas y toda escritura por una función de la base.
- **Datos sensibles cifrados** por campo (teléfonos, emails, aptos físicos y notas de soporte).
- **Segundo factor obligatorio** para el equipo de cada gimnasio y para la Admin.
- **La Admin no ve la plata de los socios**, y hay una prueba que lo verifica.

## Reglas del proyecto

Las escribe [`AGENTS.md`](AGENTS.md): el cambio más chico que resuelva la tarea, toda escritura por RPC,
datos sensibles cifrados y Admin sin acceso al dinero de los socios. Leelo antes de tocar código.
