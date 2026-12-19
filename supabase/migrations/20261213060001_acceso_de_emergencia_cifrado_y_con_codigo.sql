-- Al unir las ramas del 13/12, 20261213050003 (código reciente) redefinió admin_open_access_grant desde la versión
-- anterior a 20261213040001 y perdió la validación del motivo cifrado. Esta es la de 040001 más assert_recent_totp.

create or replace function public.admin_open_access_grant(
  p_gym_id uuid, p_target_user_id uuid, p_data_scope text, p_reason text, p_minutes integer default 60
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_gym   text;
  v_owner uuid;
begin
  perform private.assert_platform_role(array['superadmin']);
  perform private.assert_recent_totp();
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or not private.is_staff_text(p_reason, 500) then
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
  values ((select auth.uid()), p_gym_id, p_target_user_id, p_data_scope, p_reason,
          (select auth.uid()), now() + make_interval(mins => p_minutes))
  returning id into v_id;

  if p_gym_id is not null then
    select name into v_gym from public.gyms where id = p_gym_id;
    for v_owner in
      select s.user_id from public.gym_staff s
       where s.gym_id = p_gym_id and s.role = 'owner' and s.status = 'active'
    loop
      perform private.notify_user(v_owner, p_gym_id, 'support_access.v1',
        jsonb_build_object('minutes', p_minutes, 'reason', p_reason, 'gym_name', v_gym),
        'support_access:' || v_id || ':' || v_owner);
    end loop;
  end if;

  if p_target_user_id is not null and (p_gym_id is null or p_target_user_id not in (
    select user_id from public.gym_staff where gym_id = p_gym_id and role = 'owner' and status = 'active'
  )) then
    perform private.notify_user(p_target_user_id, p_gym_id, 'support_access.v1',
      jsonb_build_object('minutes', p_minutes, 'reason', p_reason),
      'support_access:' || v_id || ':' || p_target_user_id);
  end if;

  perform private.audit('admin.access_grant', p_gym_id, 'access_grant', v_id, p_reason,
                        jsonb_build_object('scope', p_data_scope, 'minutes', p_minutes), 'platform');
  return v_id;
end $$;

call private.apply_grants();
