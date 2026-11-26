-- Revisión del 21/11: la invitación de un dueño sacado o bajado de rol ya no se puede aceptar
-- (20261208000007), pero seguía vigente hasta 7 días y ocupaba un lugar del equipo en invite_staff.
-- Ahora se anula en el momento en que esa persona deja de ser dueña.

-- Copia de 20261116000001: suma la anulación de las invitaciones pendientes de quien deja de ser dueño.
create or replace function public.change_staff_role(p_gym_id uuid, p_staff_id uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_current public.gym_staff%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  perform 1 from public.gyms where id = p_gym_id for update;

  if p_role is null or p_role not in ('owner', 'reception', 'trainer') then
    perform private.fail('INVALID_INPUT', 'role');
  end if;

  select * into v_current
    from public.gym_staff s
   where s.id = p_staff_id and s.gym_id = p_gym_id and s.status = 'active'
   for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  -- Si deja de ser dueño, tienen que quedar otros dueños activos.
  if v_current.role = 'owner' and p_role <> 'owner' and (
    select count(*) from public.gym_staff s
     where s.gym_id = p_gym_id and s.status = 'active' and s.role = 'owner' and s.id <> p_staff_id
  ) = 0 then
    perform private.fail('LAST_OWNER');
  end if;

  update public.gym_staff set role = p_role where id = p_staff_id;
  -- Sus invitaciones ya no se pueden aceptar: que tampoco ocupen lugar en el equipo.
  if v_current.role = 'owner' and p_role <> 'owner' then
    update public.gym_staff_invites set revoked_at = now()
     where gym_id = p_gym_id and created_by = v_current.user_id and accepted_at is null and revoked_at is null;
  end if;
  perform private.audit('staff.role', p_gym_id, 'gym_staff', p_staff_id, null,
                        jsonb_build_object('role', p_role));
end $$;

-- Copia de 20261209050001: suma la anulación de las invitaciones pendientes del dueño sacado.
create or replace function public.revoke_staff(p_gym_id uuid, p_staff_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_current public.gym_staff%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_not_suspended(p_gym_id);
  perform 1 from public.gyms where id = p_gym_id for update;

  select * into v_current
    from public.gym_staff s
   where s.id = p_staff_id and s.gym_id = p_gym_id and s.status = 'active'
   for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if v_current.role = 'owner' and (
    select count(*) from public.gym_staff s
     where s.gym_id = p_gym_id and s.status = 'active' and s.role = 'owner' and s.id <> p_staff_id
  ) = 0 then
    perform private.fail('LAST_OWNER');
  end if;

  update public.gym_staff set status = 'revoked', revoked_at = now() where id = p_staff_id;
  -- Sus invitaciones ya no se pueden aceptar: que tampoco ocupen lugar en el equipo.
  if v_current.role = 'owner' then
    update public.gym_staff_invites set revoked_at = now()
     where gym_id = p_gym_id and created_by = v_current.user_id and accepted_at is null and revoked_at is null;
  end if;
  perform private.audit('staff.revoke', p_gym_id, 'gym_staff', p_staff_id);
end $$;

call private.apply_grants();
