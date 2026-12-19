-- Dar un rol de la Admin a una cuenta sin segundo factor dejaba que quien supiera su contraseña activara
-- su propio factor y entrara como equipo de GymBrOS (auditoría 3, #3). Ahora la persona tiene que tener
-- un factor verificado antes de recibir acceso; desactivar a alguien sigue andando aunque no lo tenga.
-- Copia de 20261117000003_ultimo_superadmin.sql: suma el chequeo 'no_mfa' antes de escribir.
create or replace function public.admin_set_platform_staff(p_user_id uuid, p_role text, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_user_id is null then perform private.fail('INVALID_INPUT', 'user_id'); end if;
  if p_role is null or p_role not in ('superadmin', 'support', 'finance', 'readonly') then
    perform private.fail('INVALID_INPUT', 'role');
  end if;
  if p_active is null then perform private.fail('INVALID_INPUT', 'active'); end if;

  -- Nadie se saca a sí mismo el acceso: evita dejar la plataforma sin superadmin activo.
  if p_user_id = (select auth.uid()) and (not p_active or p_role <> 'superadmin') then
    perform private.fail('INVALID_INPUT', 'self');
  end if;

  -- Sin un factor ya verificado, la contraseña sola alcanzaría para activar uno propio y entrar a la Admin.
  if p_active and not exists (
    select 1 from auth.mfa_factors f where f.user_id = p_user_id and f.status = 'verified'
  ) then
    perform private.fail('INVALID_INPUT', 'no_mfa');
  end if;

  -- Un cambio de equipo por vez: el segundo espera y ve lo que dejó el primero.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('platform_staff'));

  insert into public.platform_staff (user_id, role, active)
  values (p_user_id, p_role, p_active)
  on conflict (user_id) do update set role = excluded.role, active = excluded.active;

  if not exists (select 1 from public.platform_staff where role = 'superadmin' and active) then
    perform private.fail('INVALID_INPUT', 'last_superadmin');
  end if;

  perform private.audit('admin.platform_staff_set', null, 'platform_staff', p_user_id, null,
                        jsonb_build_object('role', p_role, 'active', p_active), 'platform');
end $$;

call private.apply_grants();
