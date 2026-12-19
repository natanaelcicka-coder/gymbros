-- Revisión del 21/11: /perfil pide la contraseña para cambiar el teléfono, pero el control estaba solo en el
-- servidor de la app: llamando directo a la RPC, cualquier sesión abierta (un celular prestado, un token robado)
-- lo cambiaba. Ahora la base lo exige: cambiar un teléfono ya cargado pide una sesión que haya entrado con
-- contraseña hace menos de 5 minutos (claim `amr` del JWT). /perfil llama con la sesión que acaba de verificar
-- la contraseña. Cargarlo por primera vez (alta) o volver a guardar el mismo número no cambia.

-- Copia de 20261116000001: suma el control de contraseña reciente cuando el número cambia.
create or replace function public.set_my_phone(p_encrypted text, p_hmac text, p_hint text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_amr jsonb := (select auth.jwt()) -> 'amr';
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('set_phone:' || v_uid, 5, 3600);
  if p_encrypted is null or p_encrypted not like 'v1:%' or p_hmac is null or p_hmac !~ '^[0-9a-f]{64}$' or p_hint is null or p_hint !~ '^[0-9]{2,4}$' then
    perform private.fail('INVALID_INPUT');
  end if;

  -- El teléfono es con lo que el gimnasio reconoce a la persona: cambiarlo pide la contraseña, no solo la sesión.
  if exists (select 1 from public.user_contacts c
              where c.user_id = v_uid and c.kind = 'phone' and c.value_hmac <> p_hmac)
     and not exists (
       select 1
         from jsonb_array_elements(case when jsonb_typeof(v_amr) = 'array' then v_amr else '[]'::jsonb end) a
        where a ->> 'method' = 'password'
          and case when a ->> 'timestamp' ~ '^[0-9]{1,12}$' then (a ->> 'timestamp')::bigint end
              > extract(epoch from now()) - 300
     ) then
    perform private.fail('REAUTH_REQUIRED');
  end if;

  insert into public.user_contacts (user_id, kind, value_encrypted, value_hmac, value_hint)
  values (v_uid, 'phone', p_encrypted, p_hmac, p_hint)
  on conflict (user_id, kind) do update set
    value_encrypted     = excluded.value_encrypted,
    value_hmac          = excluded.value_hmac,
    value_hint          = excluded.value_hint,
    verified_at         = case when public.user_contacts.value_hmac = excluded.value_hmac
                               then public.user_contacts.verified_at end,
    verification_method = case when public.user_contacts.value_hmac = excluded.value_hmac
                               then public.user_contacts.verification_method end,
    verified_by         = case when public.user_contacts.value_hmac = excluded.value_hmac
                               then public.user_contacts.verified_by end;

  perform private.audit('contact.phone_set', null, 'user', v_uid);
end $$;

call private.apply_grants();
