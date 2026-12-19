-- Auditoría 4 (A3): en solo lectura por exceso no se podía sacar a nadie del equipo, y con más equipo que el
-- plan nuevo choose_saas_plan daba PLAN_TOO_SMALL: para bajar a Estándar había que pasar antes por Plus o Max.
-- Sacar gente baja el uso, como archivar una ficha o desactivar una sede: se permite en solo lectura.

-- Copia de 20261116000001: solo cambia assert_gym_writable → assert_gym_not_suspended.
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
  perform private.audit('staff.revoke', p_gym_id, 'gym_staff', p_staff_id);
end $$;

call private.apply_grants();
