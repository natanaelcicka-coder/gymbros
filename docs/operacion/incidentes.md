# Incidentes

## Primero: ¿qué tipo de incidente es?

| Tipo                 | Ejemplo                                                                                           | Urgencia               |
| -------------------- | ------------------------------------------------------------------------------------------------- | ---------------------- |
| **Datos personales** | Se vio el teléfono de un socio ajeno, un email salió con datos de salud, un backup quedó expuesto | Máxima: hay que avisar |
| **Acceso**           | Entró alguien que no debía, se filtró una clave, la Admin quedó expuesta                          | Máxima                 |
| **Disponibilidad**   | La app no abre, no se pueden registrar cobros, el check-in no responde                            | Alta                   |
| **Integridad**       | Pagos duplicados, cuotas mal emitidas, un gimnasio ve datos de otro                               | Alta                   |

## Pasos (en orden)

1. **Anotar** hora, quién lo detectó y qué se ve. Sin datos personales en el chat del equipo: usar ids.
2. **Contener**:
   - acceso: revocar el usuario en la Admin (`/equipo`), rotar la clave comprometida (ver `rotacion-claves.md`);
   - gimnasio: suspenderlo desde `/gimnasios/[id]` (bloquea altas y cobros, no la lectura);
   - fuga entre gimnasios: abrir un `admin_open_access_grant` **no** sirve; hay que buscar en `audit_logs` y corregir la RPC.
3. **Medir el alcance** con `audit_logs` (quién, qué acción, cuándo) y, si hay accesos de emergencia abiertos, revisarlos en `/emergencia`.
4. **Avisar**:
   - al gimnasio afectado, por el canal que ya usamos (email del dueño), sin detalles de otros socios;
   - si hay datos personales comprometidos: a los titulares y, si corresponde, a la autoridad de aplicación (Ley 25.326). El texto lo revisa el dueño del producto.
5. **Corregir** la causa y escribir la prueba que la hubiera detectado (escenario en `tools/db/check.mjs` o test unitario).
6. **Cerrar** con un informe corto: qué pasó, alcance, qué se hizo, qué queda pendiente.

## Qué NO hacer

- No borrar filas de `audit_logs` (son inmutables y son la evidencia).
- No pegar teléfonos, emails ni nombres en el canal del equipo ni en tickets: usar `gym_member_id` / `user_id`.
- No "arreglar" datos a mano en producción sin dejar registro: usar las RPC o un script con log de ids.

## Contactos

- Dueño del producto: define si se avisa a los gimnasios y redacta el mensaje.
- Infraestructura: Supabase (estado), Vercel (deploys), Cloudflare (Access).
- El detalle de qué se registra y qué no está en `docs/implementacion-v1/06_PRUEBAS_Y_ACEPTACION.md`.
