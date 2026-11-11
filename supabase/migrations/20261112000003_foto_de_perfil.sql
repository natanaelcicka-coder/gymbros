-- T61 · Foto de perfil (opcional). La sube el propio socio; la ven él y el staff de sus gimnasios.
-- El archivo vive en el bucket privado "avatars" (migración ..._avatars_storage.sql) y se sirve con URL firmada.

alter table public.profiles add column avatar_path text
  check (avatar_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$');

-- ¿Quien pide puede ver la foto de ese usuario? Él mismo, o el staff de un gimnasio donde es socio.
create or replace function private.can_view_avatar(p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user_id = (select auth.uid())
      or exists (
        select 1 from public.gym_members m
         where m.user_id = p_user_id
           and private.has_gym_role(m.gym_id, array['owner', 'reception', 'trainer'])
      );
$$;

create or replace function public.set_my_avatar(p_path text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_old text;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('avatar:' || v_uid, 20, 3600);
  if p_path is null or p_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' or left(p_path, 37) <> v_uid::text || '/' then
    perform private.fail('INVALID_INPUT', 'path');
  end if;

  select avatar_path into v_old from public.profiles where user_id = v_uid for update;
  if not found then perform private.fail('PROFILE_REQUIRED'); end if;

  update public.profiles set avatar_path = p_path where user_id = v_uid;
  perform private.audit('profile.avatar_set', null, 'user', v_uid);
  -- La app borra el archivo anterior de Storage con la sesión del usuario.
  return v_old;
end $$;

create or replace function public.clear_my_avatar()
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_old text;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  select avatar_path into v_old from public.profiles where user_id = v_uid for update;
  update public.profiles set avatar_path = null where user_id = v_uid;
  perform private.audit('profile.avatar_clear', null, 'user', v_uid);
  return v_old;
end $$;

-- Rutas de las fotos de los socios de un gimnasio, para que el staff arme las URLs firmadas.
-- El perfil no es legible por el staff (RLS): esta RPC devuelve solo la ruta, y solo de sus socios.
create or replace function public.gym_member_avatars(p_gym_id uuid, p_member_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);
  if p_member_ids is null or cardinality(p_member_ids) > 100 then perform private.fail('INVALID_INPUT', 'ids'); end if;

  return coalesce((
    select jsonb_object_agg(m.id, p.avatar_path)
      from public.gym_members m
      join public.profiles p on p.user_id = m.user_id
     where m.gym_id = p_gym_id and m.id = any(p_member_ids) and p.avatar_path is not null
  ), '{}'::jsonb);
end $$;

call private.apply_grants();
