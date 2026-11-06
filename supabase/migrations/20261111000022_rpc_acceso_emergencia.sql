-- T50 · Acceso de emergencia (break-glass): solo superadmin, con motivo, tope de 60 minutos
-- y aviso a los dueños del gimnasio o al usuario.
create or replace function public.admin_open_access_grant(
  p_gym_id uuid, p_target_user_id uuid, p_data_scope text, p_reason text, p_minutes integer default 60
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_gym   text;
  v_owner uuid;
begin
  perform private.assert_platform_role(array['superadmin']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 10 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_data_scope is null or p_data_scope not in ('contact', 'gym_detail') then
    perform private.fail('INVALID_INPUT', 'scope');
  end if;
  if p_minutes is null or p_minutes not between 1 and 60 then perform private.fail('INVALID_INPUT', 'minutes'); end if;
  if p_gym_id is null and p_target_user_id is null then perform private.fail('INVALID_INPUT', 'target'); end if;
  if p_gym_id is not null and not exists (select 1 from public.gyms where id = p_gym_id) then
    perform private.fail('NOT_FOUND', 'gym');
  end if;

  insert into public.admin_access_grants (staff_user_id, gym_id, target_user_id, data_scope, reason, approved_by, expires_at)
  values ((select auth.uid()), p_gym_id, p_target_user_id, p_data_scope, btrim(p_reason),
          (select auth.uid()), now() + make_interval(mins => p_minutes))
  returning id into v_id;

  if p_gym_id is not null then
    select name into v_gym from public.gyms where id = p_gym_id;
    for v_owner in
      select s.user_id from public.gym_staff s
       where s.gym_id = p_gym_id and s.role = 'owner' and s.status = 'active'
    loop
      perform private.notify_user(v_owner, p_gym_id, 'support_access.v1',
        jsonb_build_object('minutes', p_minutes, 'reason', btrim(p_reason), 'gym_name', v_gym),
        'support_access:' || v_id || ':' || v_owner);
    end loop;
  end if;

  if p_target_user_id is not null and (p_gym_id is null or p_target_user_id not in (
    select user_id from public.gym_staff where gym_id = p_gym_id and role = 'owner' and status = 'active'
  )) then
    perform private.notify_user(p_target_user_id, p_gym_id, 'support_access.v1',
      jsonb_build_object('minutes', p_minutes, 'reason', btrim(p_reason)),
      'support_access:' || v_id || ':' || p_target_user_id);
  end if;

  perform private.audit('admin.access_grant', p_gym_id, 'access_grant', v_id, btrim(p_reason),
                        jsonb_build_object('scope', p_data_scope, 'minutes', p_minutes), 'platform');
  return v_id;
end $$;

create or replace function public.admin_close_access_grant(p_grant_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_gym uuid;
begin
  perform private.assert_platform_role(array['superadmin']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;

  select gym_id into v_gym from public.admin_access_grants
   where id = p_grant_id and staff_user_id = (select auth.uid()) and closed_at is null;
  if not found then perform private.fail('NOT_FOUND'); end if;

  update public.admin_access_grants set closed_at = now() where id = p_grant_id;
  perform private.audit('admin.access_close', v_gym, 'access_grant', p_grant_id, null, '{}'::jsonb, 'platform');
end $$;

-- Devuelve el teléfono CIFRADO; la Admin lo descifra en src/server/privileged/break-glass.ts.
create or replace function public.admin_reveal_user_phone(p_grant_id uuid, p_user_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_grant public.admin_access_grants%rowtype;
  v_enc   text;
begin
  perform private.assert_platform_role(array['superadmin']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;

  select * into v_grant from public.admin_access_grants
   where id = p_grant_id and staff_user_id = (select auth.uid())
     and data_scope = 'contact' and closed_at is null and expires_at > now();
  if not found then perform private.fail('FORBIDDEN'); end if;

  if v_grant.target_user_id = p_user_id then
    select c.value_encrypted into v_enc from public.user_contacts c
     where c.user_id = p_user_id and c.kind = 'phone';
  elsif v_grant.gym_id is not null and exists (
    select 1 from public.gym_members m where m.gym_id = v_grant.gym_id and m.user_id = p_user_id
  ) then
    -- El teléfono de un socio vive cifrado en la ficha; si no tiene cuenta, se usa el de su contacto.
    select coalesce(
      (select m.phone_encrypted from public.gym_members m
        where m.gym_id = v_grant.gym_id and m.user_id = p_user_id and m.phone_encrypted is not null limit 1),
      (select c.value_encrypted from public.user_contacts c where c.user_id = p_user_id and c.kind = 'phone')
    ) into v_enc;
  end if;

  if v_enc is null then perform private.fail('NOT_FOUND', 'phone'); end if;

  perform private.audit('admin.reveal_phone', v_grant.gym_id, 'user', p_user_id, btrim(v_grant.reason),
                        jsonb_build_object('grant_id', p_grant_id), 'platform');
  return v_enc;
end $$;

create or replace function public.admin_list_access_grants()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.starts_at desc), '[]'::jsonb) into v_items
  from (
    select g.id, g.gym_id, (select gy.name from public.gyms gy where gy.id = g.gym_id) as gym_name,
           g.target_user_id, g.data_scope, g.reason, g.starts_at, g.expires_at, g.closed_at,
           (select p.display_name from public.profiles p where p.user_id = g.staff_user_id) as staff_name
      from public.admin_access_grants g
     where g.closed_at is null and g.expires_at > now()
     order by g.starts_at desc
     limit 20
  ) t;

  return v_items;
end $$;

call private.apply_grants();
