-- T40 · Plan GymBrOS: el estado de la suscripción que el panel necesita para el banner
-- y para deshabilitar las altas y los cobros (lo mismo que valida assert_gym_writable).
create or replace function public.my_gym_access(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_sub    text;
  v_plan   text;
  v_end    date;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);

  select g.status, s.status, s.plan_code, s.current_period_end
    into v_status, v_sub, v_plan, v_end
    from public.gyms g
    left join public.gym_saas_subscriptions s on s.gym_id = g.id
   where g.id = p_gym_id;

  return jsonb_build_object(
    'status', v_status,
    'subscription_status', v_sub,
    'plan_code', v_plan,
    'period_end', v_end,
    'active_members', private.gym_active_member_count(p_gym_id),
    'writable', v_status = 'active' and coalesce(v_sub, '') in ('trialing', 'active', 'past_due')
  );
end $$;

call private.apply_grants();
