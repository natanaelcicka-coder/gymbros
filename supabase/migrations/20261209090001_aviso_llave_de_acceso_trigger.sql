-- Segunda pasada del trigger del aviso de llave nueva (auditoría 4). La 20261127000001 solo deja un `notice`
-- si auth.webauthn_credentials no existía cuando se aplicó, y después nadie crea el trigger: sin él no hay aviso.
-- Acá se crea si falta y la tabla ya está. Nunca falla (bloquearía todas las migraciones de producción):
-- si no se pudo, queda un `warning` y la tarea humana H-20 trae la consulta para comprobarlo y el SQL para crearlo.

do $$
begin
  if to_regclass('auth.webauthn_credentials') is null then
    raise warning 'auth.webauthn_credentials no existe: el aviso de llave de acceso sigue sin trigger (ver H-20)';
    return;
  end if;
  create or replace trigger webauthn_credentials_notify_added
    after insert on auth.webauthn_credentials
    for each row execute function private.notify_passkey_added();
exception when insufficient_privilege then
  -- La tabla es de Auth: si el rol de las migraciones no puede ponerle un trigger, se crea a mano desde el SQL Editor.
  raise warning 'sin permiso sobre auth.webauthn_credentials: el aviso de llave de acceso sigue sin trigger (ver H-20)';
end $$;

call private.apply_grants();
