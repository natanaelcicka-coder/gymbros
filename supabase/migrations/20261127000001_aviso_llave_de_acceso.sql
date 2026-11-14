-- Aviso al agregar una llave de acceso (passkey): la persona se entera en la app, por email y en el celular,
-- y puede quitarla si no fue ella. Lo dispara la base, así que no se saltea llamando directo a Supabase Auth.

create or replace function private.notify_passkey_added()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Un aviso que no se pudo encolar no puede impedir el alta de la llave: queda en el log, solo con el UUID.
  begin
    -- Payload vacío a propósito: ni el nombre de la llave ni el dispositivo. La fecha es la del aviso.
    perform private.notify_user(new.user_id, null, 'passkey_added.v1', '{}'::jsonb, 'passkey_added:' || new.id::text);
  exception when others then
    raise warning 'passkey_added: no se pudo encolar el aviso del usuario %', new.user_id;
  end;
  return null;
end $$;

-- atajo: si Auth todavía no tiene auth.webauthn_credentials (Auth viejo, stub de PGlite) no queda trigger ni aviso;
-- al actualizar Auth hay que crear el trigger con otra migración (supabase/tests/26 falla mientras falte).
do $$
begin
  if to_regclass('auth.webauthn_credentials') is not null then
    create or replace trigger webauthn_credentials_notify_added
      after insert on auth.webauthn_credentials
      for each row execute function private.notify_passkey_added();
  else
    raise notice 'auth.webauthn_credentials no existe: el aviso de llave de acceso queda sin trigger';
  end if;
end $$;

call private.apply_grants();
