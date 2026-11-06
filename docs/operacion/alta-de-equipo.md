# Alta (y baja) de una persona del equipo

Hay dos "equipos" distintos y no se mezclan:

- **Equipo de un gimnasio** (dueño, recepción, entrenador): lo invita el dueño desde `/panel/[slug]/equipo`. No lo maneja GymBrOS.
- **Equipo de GymBrOS** (`platform_staff`): acceso a la Admin. Lo maneja un superadmin desde `/equipo`.

Esta guía es para el segundo.

## Alta

1. La persona se registra en la app con su email corporativo y **activa MFA**. Sin `aal2` la Admin no abre.
2. Un superadmin entra a la Admin → **Equipo**, pega el UUID del usuario y elige el rol:

   | Rol          | Puede                                                                            |
   | ------------ | -------------------------------------------------------------------------------- |
   | `superadmin` | Todo: gimnasios, facturación, planes, usuarios, emergencia, operación.           |
   | `finance`    | Facturación SaaS, precios y planes de gimnasios (no abre accesos de emergencia). |
   | `support`    | Ver gimnasios, notas de soporte y operación; extender pruebas.                   |
   | `readonly`   | Solo lectura de gimnasios y facturación.                                         |

3. Verificar que Cloudflare Access tiene el email en la política de la aplicación (si no, el proxy la deja afuera aunque tenga rol).
4. Pedirle que pruebe: abrir `/gimnasios` y ver una ficha.

## Baja

1. Admin → **Equipo** → desactivar (no se puede desactivar al último superadmin: la RPC lo rechaza).
2. Sacar el email de la política de Cloudflare Access.
3. Revisar si tenía accesos de emergencia abiertos (`/emergencia`) y cerrarlos.
4. Si tenía claves: rotar lo que haya visto (ver `rotacion-claves.md`).

## Reglas

- Nadie administra su propio acceso: un superadmin no puede quitarse el rol a sí mismo (`admin_set_platform_staff`).
- Tiene que haber siempre al menos un superadmin activo.
- Cada cambio queda en `audit_logs` con `action = 'admin.platform_staff_set'`.
