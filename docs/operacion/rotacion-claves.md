# Rotar las claves de cifrado

Se rotan los teléfonos (fichas, contactos y pedidos de ingreso), los emails de las fichas y las notas de soporte. Los **archivos del apto físico no se rotan** con este script: están cifrados en Storage y hay que volver a subirlos (ver al final).

## 1. Preparar la clave nueva

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

En Vercel (o donde corra la app) agregar la clave nueva a `FIELD_ENC_KEYS` con un id nuevo y corto:

```
FIELD_ENC_KEYS={"k2026a":"<vieja>","k2026b":"<nueva>"}
```

Dejar `FIELD_ENC_ACTIVE_KEY` en la vieja hasta terminar el paso 3: mientras tanto todo lo nuevo se sigue cifrando con la vieja y la app lee las dos.

> Es un cambio de variables de entorno: hay que redeployar para que la app lo vea.

## 2. Recifrar (reanudable)

Primero en seco, para saber cuántas filas hay:

```bash
FIELD_ENC_KEYS='{"k2026a":"…","k2026b":"…"}' \
FIELD_ENC_ACTIVE_KEY=k2026b \
BLIND_INDEX_KEY='…' \
NEXT_PUBLIC_SUPABASE_URL='https://<proyecto>.supabase.co' \
SUPABASE_SECRET_KEY='sb_secret_…' \
pnpm rotate-keys -- --dry-run
```

Sin `--dry-run` recifra de verdad. Se puede cortar y volver a correr: solo toca las filas que todavía están con una clave vieja (`needsRotation`). Los logs muestran la cantidad y, si algo falla, `tabla:id` (nunca el valor).

Tablas que toca: `gym_members.phone_encrypted`, `gym_members.email_encrypted`, `user_contacts.value_encrypted`, `gym_join_requests.phone_encrypted`, `support_notes.body_encrypted`.

Si una fila falla con `clave desconocida`, falta esa clave en `FIELD_ENC_KEYS`: no la borres hasta que el script termine sin errores.

## 3. Apuntar la activa a la nueva

`FIELD_ENC_ACTIVE_KEY=k2026b` y redesplegar. Verificar que la app sigue leyendo teléfonos (ficha → "Ver completo") y notas.

## 4. Sacar la vieja

Cuando `pnpm rotate-keys -- --dry-run` diga **Recifrados: 0**, quitar la clave vieja de `FIELD_ENC_KEYS` y redesplegar.

> Si se saca antes de tiempo, los valores que quedaron con la vieja quedan **ilegibles para siempre**. No hay forma de recuperarlos sin la clave.

## Archivos del apto físico

Los `.bin` del bucket `medical` llevan el id de la clave adentro del propio archivo (`GBF1`). Para rotarlos hay que descargarlos con la clave vieja, descifrarlos y volver a subirlos: no hay script todavía (deuda anotada; hasta entonces, la clave vieja del apto no se puede retirar).

## Al terminar

- Anotar en el registro de cambios la fecha y el id de la clave nueva.
- Rotar también `BLIND_INDEX_KEY` **no** es parte de este procedimiento: cambiarla invalida las búsquedas por teléfono (`phone_hmac`) y obliga a recalcular todos los índices.
