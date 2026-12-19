# Rotar las claves de cifrado

Se rotan los teléfonos (fichas, contactos y pedidos de ingreso), los emails de las fichas, las notas de soporte, los textos libres del staff (motivos y notas, ver abajo) y los **archivos del apto físico** (bucket `medical` de Storage). Todo con el mismo script.

## Una sola vez al publicar 20261213040001: cifrar los textos del staff que quedaron en claro

Desde esa migración, la nota de un pago, los motivos de anular un pago o una cuota, de dar de baja, de archivar una ficha y de un acceso de emergencia, y la nota de un código de promoción se guardan cifrados (también en la auditoría). Desde 20261213070001 también los motivos de desvincular una cuenta, cambiar el número de socio y ajustar una cuota, y los de la Admin al cambiar el plan, la prueba, el precio especial, el grupo beta o el estado de un gimnasio, anular una factura SaaS y guardar una opción de votos: al publicarla, correr el script otra vez igual. Lo anterior quedó en claro: la base no tiene la llave para cifrarlo. Correr el mismo script **sin cambiar ninguna clave** (con las variables del paso 2 y la activa de siempre), primero con `--dry-run` y después sin. Solo cifra lo que está en claro; es idempotente. `--verify` cuenta lo que siga en claro como pendiente.

Quedan en claro a propósito las marcas que anota el sistema (`Baja del plan`, `Pausa del plan`, `Pase libre`, `Cambio de plan`, `Recargo automático por mora`, `Transferencia a otro gimnasio de la cadena`): la lógica compara algunas. Mientras tanto la app y la Admin muestran tal cual lo que no tiene forma de cifrado. Los avisos de acceso de soporte viejos (bandeja y mails) no se tocan: la limpieza diaria los borra a los 180 días.

## 1. Preparar la clave nueva

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

En Vercel, en los **dos** proyectos (`gymbros-app` y `gymbros-admin`: la Admin cifra y lee las notas de soporte y el teléfono de emergencia con las mismas claves), agregar la clave nueva a `FIELD_ENC_KEYS` con un id nuevo y corto. El valor tiene que quedar igual en los dos:

```
FIELD_ENC_KEYS={"k2026a":"<vieja>","k2026b":"<nueva>"}
```

Dejar `FIELD_ENC_ACTIVE_KEY` en la vieja hasta terminar el paso 3: mientras tanto todo lo nuevo se sigue cifrando con la vieja y la app lee las dos.

> Es un cambio de variables de entorno: hay que redesplegar **los dos proyectos** para que lo vean. Si la Admin queda sin la clave nueva, después del paso 2 deja de leer las notas de soporte anteriores («(no se pudo descifrar)») y el teléfono de emergencia.

## 2. Recifrar (reanudable)

Primero en seco, para saber cuántas filas y cuántos archivos hay:

```bash
FIELD_ENC_KEYS='{"k2026a":"…","k2026b":"…"}' \
FIELD_ENC_ACTIVE_KEY=k2026b \
BLIND_INDEX_KEY='…' \
NEXT_PUBLIC_SUPABASE_URL='https://<proyecto>.supabase.co' \
SUPABASE_SECRET_KEY='sb_secret_…' \
pnpm rotate-keys -- --dry-run
```

Sin `--dry-run` recifra de verdad. Se puede cortar y volver a correr: solo toca las filas y los archivos que todavía están con una clave vieja. Los logs muestran las cantidades (**Recifrados: N** y **Archivos de apto recifrados: N**) y, si algo falla, `tabla:id` (nunca el valor). Una falla no corta el resto: el script sigue, lista lo que falló y termina con error.

Qué toca: `gym_members.phone_encrypted`, `gym_members.email_encrypted`, `user_contacts.value_encrypted`, `gym_join_requests.phone_encrypted`, `support_notes.body_encrypted`, los textos del staff (`payments.notes`, `payment_voids.reason`, `invoices.void_reason`, `memberships.cancel_reason`, `admin_access_grants.reason`, `promo_codes.note`, `invoice_adjustments.reason`, `gym_status_events.reason`, `saas_invoices.void_reason` y el `reason` de esas acciones en `audit_logs`; pagos, anulaciones, cuotas anuladas, ajustes, historial de estados y auditoría siguen inmutables: la base solo deja cambiar ese texto con la secret key y hacia un cifrado) y cada archivo de `medical_clearances.file_path` (lo baja, lo descifra, lo cifra con la clave activa y lo vuelve a subir en la misma ruta).

Si algo falla, casi siempre falta esa clave en `FIELD_ENC_KEYS`: no la borres hasta que el script termine sin errores. Un `medical_clearances:<id>` que sigue fallando con todas las claves puestas es un archivo que no se pudo bajar o que está dañado: revisalo antes de seguir. Si dice `(no se pudo bajar)`, el problema no es la clave: el archivo no está en Storage.

## 3. Apuntar la activa a la nueva

`FIELD_ENC_ACTIVE_KEY=k2026b` en los **dos** proyectos de Vercel (`gymbros-app` y `gymbros-admin`) y redesplegar los dos. Si la Admin queda apuntando a la vieja, sigue cifrando sus notas nuevas con ella.

Verificar en la app que se siguen leyendo los teléfonos (ficha → "Ver completo"), y en la Admin que una nota de soporte **vieja** (anterior a la rotación) se lee.

## 4. Sacar la vieja

Entre el paso 2 y el 3 la app y la Admin siguieron cifrando con la vieja. Con las mismas variables del paso 2:

1. Correr `pnpm rotate-keys` otra vez (sin `--dry-run`), para recifrar eso que quedó.
2. Correr `pnpm rotate-keys -- --verify`. Abre cada fila y cada archivo de apto sin escribir nada.

La clave vieja se saca de `FIELD_ENC_KEYS` en los **dos** proyectos de Vercel (y se redespliegan los dos) **recién cuando `--verify` dice `Pendientes de recifrar: 0` y no lista ninguna falla**. Si dice otro número o lista algún `tabla:id`, la vieja se queda: repetir desde el punto 1.

> Si se saca antes de tiempo, los valores y los archivos de apto que quedaron con la vieja quedan **ilegibles para siempre**. No hay forma de recuperarlos sin la clave.

> Sacarla de `FIELD_ENC_KEYS` no es tirarla: los backups anteriores a la rotación siguen cifrados con ella. Guardala en el gestor de secretos mientras exista alguno de esos backups.

## Archivos del apto físico

Los `.bin` del bucket `medical` llevan el id de la clave adentro del propio archivo (`GBF1`), no en la base. Por eso el script tiene que bajar cada uno para saber con qué clave está: con muchos aptos, esa pasada tarda más que la de las tablas. Los que ya están con la clave activa no se vuelven a subir.

## Al terminar

- Anotar en el registro de cambios la fecha y el id de la clave nueva.
- Rotar también `BLIND_INDEX_KEY` **no** es parte de este procedimiento: cambiarla invalida las búsquedas por teléfono (`phone_hmac`) y obliga a recalcular todos los índices.
