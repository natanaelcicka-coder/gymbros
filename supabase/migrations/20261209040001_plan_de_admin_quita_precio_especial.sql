-- Auditoría 4, B13 (26/11/2026): al cambiar el plan desde la Admin quedaba el precio especial negociado para el plan
-- anterior, y la factura sin monto salía con ese precio. Ahora se borra, igual que cuando el dueño elige su plan.

-- Copia de 20261208000004_factura_saas_del_periodo.sql: con otro plan borra price_override, lo audita y lo avisa.
create or replace function public.admin_change_gym_plan(p_gym_id uuid, p_plan_code text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_from   text;
  v_status text;
  v_use    integer;
  v_max    integer;
  v_old_price numeric(12,2);
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_plan_code is null or not exists (select 1 from public.saas_plans where code = p_plan_code) then
    perform private.fail('NOT_FOUND', 'plan');
  end if;

  select plan_code, status, price_override into v_from, v_status, v_old_price
    from public.gym_saas_subscriptions where gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  -- El precio especial se negoció para el plan anterior: con el mismo plan se queda.
  if v_from = p_plan_code then v_old_price := null; end if;

  if v_status = 'trialing' then
    update public.gym_saas_subscriptions
       set plan_code = p_plan_code, status = 'active', trial_ends_on = null,
           current_period_start = private.gym_today(p_gym_id),
           price_override = case when plan_code = p_plan_code then price_override end
     where gym_id = p_gym_id;
  elsif v_from <> p_plan_code then
    update public.gym_saas_subscriptions
       set plan_code = p_plan_code, current_period_start = private.gym_today(p_gym_id), price_override = null
     where gym_id = p_gym_id;
  end if;

  v_use := private.gym_active_member_count(p_gym_id);
  select max_active_members into v_max from public.saas_plans where code = p_plan_code;

  perform private.audit('admin.gym_plan', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_strip_nulls(jsonb_build_object('from', v_from, 'to', p_plan_code, 'active_members', v_use,
                                                             'trial_ended', v_status = 'trialing',
                                                             'price_override_cleared', v_old_price)), 'platform');

  -- Si el plan nuevo tiene menos lugares que el uso actual, se aplica igual y se avisa.
  return jsonb_build_object(
    'plan_code', p_plan_code,
    'active_members', v_use,
    'max_active_members', v_max,
    'over_limit', v_max is not null and v_use > v_max,
    'price_override_cleared', v_old_price is not null
  );
end $$;

call private.apply_grants();
