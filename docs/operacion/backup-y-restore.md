# Backup y restauración

## Qué se respalda

Supabase hace backups automáticos del proyecto (diarios en el plan pago; ver el plan contratado). Además:

| Dato                                               | Dónde vive                           | ¿El backup alcanza?                                    |
| -------------------------------------------------- | ------------------------------------ | ------------------------------------------------------ |
| Base (gimnasios, socios, cuotas, pagos, auditoría) | Postgres de Supabase                 | Sí                                                     |
| Archivos del apto físico                           | Storage, bucket `medical` (cifrados) | Solo si el plan respalda Storage                       |
| Variables de entorno y claves                      | Vercel                               | **No**: guardarlas en el gestor de secretos del equipo |
| Claves de cifrado (`FIELD_ENC_KEYS`)               | Vercel                               | **No**: sin ellas el backup de la base es ilegible     |

> La regla de oro: una copia de la base **sin** `FIELD_ENC_KEYS` no sirve para recuperar teléfonos, emails ni notas.

## Simulacro (una vez por trimestre)

1. Crear un proyecto Supabase de prueba (no tocar producción).
2. Restaurar el último backup ahí.
3. Aplicar migraciones si el backup es anterior a la última: `supabase db push` contra el proyecto de prueba.
4. Correr las verificaciones del proyecto restaurado:

   ```bash
   NEXT_PUBLIC_SUPABASE_URL=… SUPABASE_SECRET_KEY=… pnpm rotate-keys -- --dry-run
   ```

   Tiene que decir **Recifrados: 0**: prueba que las claves activas descifran los datos restaurados.

5. Abrir la app contra ese proyecto y mirar: ficha de un socio con teléfono, una cuota, un pago, el apto de un socio.
6. Anotar fecha, duración y quién lo hizo. Borrar el proyecto de prueba.

## Restauración real

1. **Frenar escrituras**: suspender el gimnasio afectado (`PATCH` desde la Admin → Gimnasios → suspender) o poner la app en mantenimiento.
2. Restaurar el backup en un proyecto nuevo.
3. Verificar con el simulacro (paso 4 y 5).
4. Cambiar `NEXT_PUBLIC_SUPABASE_URL` y las claves al proyecto restaurado, redesplegar.
5. Revisar qué se perdió: los cambios posteriores al backup no están; conciliar pagos y altas con cada gimnasio.
6. Dejar constancia en `audit_logs` (la restauración no deja rastro automático) y avisar a los dueños.

## Qué no está cubierto

- **Storage de los aptos**: si el plan no respalda Storage, los `.bin` no vuelven. Los registros de vencimiento sí (viven en la base).
- **Restauración punto en el tiempo (PITR)**: depende del plan de Supabase contratado.
