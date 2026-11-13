-- El dueño puede borrar un plan que nunca usó ningún socio. Si ya se usó, la historia de cuotas y
-- pagos depende de él: en ese caso se desactiva (update_gym_plan con p_active = false).
create or replace function public.delete_gym_plan(p_gym_id uuid, p_plan_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  if p_plan_id is null then perform private.fail('INVALID_INPUT', 'plan'); end if;

  -- Mismo candado que create_membership: una alta con este plan al mismo tiempo espera o falla limpio.
  perform 1 from public.gyms where id = p_gym_id for update;
  if not exists (select 1 from public.gym_plans where id = p_plan_id and gym_id = p_gym_id) then
    perform private.fail('NOT_FOUND');
  end if;

  if exists (select 1 from public.memberships where plan_id = p_plan_id and gym_id = p_gym_id) then
    perform private.fail('PLAN_IN_USE');
  end if;

  delete from public.gym_plan_prices where plan_id = p_plan_id and gym_id = p_gym_id;
  delete from public.gym_plans where id = p_plan_id and gym_id = p_gym_id;

  perform private.audit('plan.delete', p_gym_id, 'gym_plan', p_plan_id);
end $$;

call private.apply_grants();
