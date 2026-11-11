# GymBrOS

SaaS para gimnasios de Argentina: el gimnasio registra pagos, la app le muestra al socio su cuota y el check-in.
GymBrOS **no cobra a los socios**: el gimnasio registra que le pagaron (ver `AGENTS.md`).

Este repositorio es un monorepo de pnpm + Turborepo:

| Carpeta                   | Qué es                                                   |
| ------------------------- | -------------------------------------------------------- |
| `apps/app`                | PWA del deportista + panel del gimnasio (Next.js 16)     |
| `apps/admin`              | Admin de GymBrOS (interno, detrás de Cloudflare Access)  |
| `packages/core`           | Formatos, plantillas de avisos y esquemas Zod            |
| `packages/crypto`         | Cifrado por campo e índice ciego (solo servidor)         |
| `packages/db`             | Tipos generados de la base                               |
| `packages/ui`             | Componentes y tokens de diseño                           |
| `packages/config`         | tsconfig, ESLint y Prettier compartidos                  |
| `supabase/`               | Migraciones, seed y tests pgTAP                          |
| `docs/implementacion-v1/` | El paquete de instrucciones de la v1 (manda `AGENTS.md`) |

## Probarlo en tu máquina (sin programar)

Necesitás **Docker Desktop** y **Node 24 o más** instalados. Después, doble clic en
`probar-local.cmd`, o desde una terminal en esta carpeta:

| Comando                        | Qué hace                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------- |
| `.\probar-local.cmd`           | Prende Docker, levanta Supabase local, la app y la Admin, y abre el navegador   |
| `.\probar-local.cmd -ConDatos` | Lo mismo y crea una cuenta con un gimnasio de prueba (8 socios, planes y pagos) |
| `.\probar-local.cmd -Codigo`   | El código de 6 números de la cuenta de prueba (segundo factor)                  |
| `.\probar-local.cmd -Detener`  | Apaga Supabase y Docker                                                         |

La primera vez tarda varios minutos (baja Supabase). Queda abierto:

- **App** http://localhost:3000: landing, pantallas del socio y panel del gimnasio.
- **Admin** http://localhost:3001: gimnasios, planes y la landing.
- **Correos de prueba** http://127.0.0.1:54324: los mails de confirmación llegan acá, no a tu casilla.
- **Base de datos** http://127.0.0.1:54323: Supabase Studio, para mirar o tocar las tablas.

Con `-ConDatos` la consola muestra el email, la contraseña y la clave del segundo factor de la cuenta
de prueba (también quedan en `.demo-local.json`, que no va a git). Esa cuenta es dueña del gimnasio y
superadmin de la Admin. Para el segundo factor podés cargar la clave en Google Authenticator o pedir
el código con `-Codigo`. También podés registrarte vos en la app como un dueño nuevo.

Todo vive en tu máquina: nada de esto toca la base de producción.

## Puesta en marcha

```bash
corepack enable                 # o: npm i -g pnpm@10
pnpm install
git config core.hooksPath .githooks   # hook de gitleaks antes de cada commit
cp apps/app/.env.example apps/app/.env.local
cp apps/admin/.env.example apps/admin/.env.local
pnpm db:start                   # Supabase local (necesita Docker)
pnpm db:reset                   # aplica las migraciones + seed
pnpm db:types                   # regenera packages/db/src/database.types.ts
pnpm dev                        # app en :3000, admin en :3001
```

Sin Docker se pueden correr igual las migraciones y los tipos:

```bash
pnpm db:check        # 58 escenarios de la base en PGlite
pnpm db:types:local  # regenera los tipos desde las migraciones
```

## Comandos

| Comando                                               | Qué hace                     |
| ----------------------------------------------------- | ---------------------------- |
| `pnpm dev`                                            | ambas apps en desarrollo     |
| `pnpm build`                                          | build de producción          |
| `pnpm lint` · `pnpm typecheck` · `pnpm test`          | calidad (turbo, por paquete) |
| `pnpm db:start` · `db:reset` · `db:test` · `db:types` | base local (Docker)          |
| `pnpm db:check` · `db:types:local`                    | base sin Docker (PGlite)     |

## Reglas del proyecto

Las escribe `AGENTS.md`: cambio más chico que resuelva la tarea, toda escritura por RPC,
datos sensibles cifrados, Admin sin acceso al dinero de los socios. Leelo antes de tocar código.
