# Operación de GymBrOS

> Lo que hace el equipo de GymBrOS (no el gimnasio) para mantener la plataforma.
> Para el trabajo del día a día de un gimnasio está `docs/implementacion-v1/05_PANTALLAS_Y_FLUJOS.md`.

| Documento                                  | Cuándo se usa                                                    |
| ------------------------------------------ | ---------------------------------------------------------------- |
| [rotacion-claves.md](rotacion-claves.md)   | Se cambia o se sospecha una clave de cifrado (`FIELD_ENC_KEYS`). |
| [backup-y-restore.md](backup-y-restore.md) | Simulacro mensual o restauración real.                           |
| [incidentes.md](incidentes.md)             | Algo se cayó, se filtró un dato o hay que avisar a un gimnasio.  |
| [alta-de-equipo.md](alta-de-equipo.md)     | Entra o sale alguien del equipo interno.                         |
| [facturacion-saas.md](facturacion-saas.md) | Emitir las facturas del mes a los gimnasios.                     |

## Accesos

- **Admin**: `admin.<dominio>` detrás de Cloudflare Access; requiere rol en `platform_staff` y MFA (`aal2`). Todo lo que toca datos de un gimnasio queda en `audit_logs` con `actor_kind = 'platform'`.
- **Base**: `SUPABASE_SECRET_KEY` salta el RLS. Además de los scripts de mantenimiento (`tools/`), la usan la app y la Admin **solo en el servidor**: `src/server/privileged/**` y `src/app/api/internal/**` (AGENTS.md §2.3). Nunca en un componente ni con prefijo `NEXT_PUBLIC_`.
- **Claves de cifrado**: `FIELD_ENC_KEYS` (todas, para descifrar), `FIELD_ENC_ACTIVE_KEY` (con la que se cifra), `BLIND_INDEX_KEY` (índice ciego, no sirve para descifrar).

## Verificaciones periódicas

```bash
pnpm db:check          # 278 escenarios de base sin Docker
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm audit --prod --audit-level=high
```

La revisión de seguridad completa está en [`../seguridad/revision-pre-piloto.md`](../seguridad/revision-pre-piloto.md).
