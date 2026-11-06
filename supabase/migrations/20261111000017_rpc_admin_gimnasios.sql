-- T41 · Acciones del equipo de GymBrOS sobre un gimnasio (plan, prueba y precio especial).
-- Ninguna toca el dinero de los socios: solo lo que GymBrOS le cobra al gimnasio.

create or replace function public.admin_change_gym_plan(p_gym_id uuid, p_plan_code text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_from text;
  v_use  integer;
  v_max  integer;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_plan_code is null or not exists (select 1 from public.saas_plans where code = p_plan_code) then
    perform private.fail('NOT_FOUND', 'plan');
  end if;

  select plan_code into v_from from public.gym_saas_subscriptions where gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  update public.gym_saas_subscriptions set plan_code = p_plan_code where gym_id = p_gym_id;

  v_use := private.gym_active_member_count(p_gym_id);
  select max_active_members into v_max from public.saas_plans where code = p_plan_code;

  perform private.audit('admin.gym_plan', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('from', v_from, 'to', p_plan_code, 'active_members', v_use), 'platform');

  -- Si el plan nuevo tiene menos lugares que el uso actual, se aplica igual y se avisa.
  return jsonb_build_object(
    'plan_code', p_plan_code,
    'active_members', v_use,
    'max_active_members', v_max,
    'over_limit', v_max is not null and v_use > v_max
  );
end $$;

create or replace function public.admin_extend_trial(p_gym_id uuid, p_until date, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_before date;
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_until is null or p_until < private.gym_today(p_gym_id) then
    perform private.fail('INVALID_INPUT', 'until');
  end if;

  select trial_ends_on into v_before from public.gym_saas_subscriptions where gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  update public.gym_saas_subscriptions set trial_ends_on = p_until where gym_id = p_gym_id;

  perform private.audit('admin.gym_trial', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('from', v_before, 'to', p_until), 'platform');
  return jsonb_build_object('trial_ends_on', p_until);
end $$;

create or replace function public.admin_set_price_override(p_gym_id uuid, p_price numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_before numeric(12,2);
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_price is not null and (p_price < 0 or p_price > 100000000) then
    perform private.fail('INVALID_INPUT', 'price');
  end if;

  select price_override into v_before from public.gym_saas_subscriptions where gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  update public.gym_saas_subscriptions set price_override = p_price where gym_id = p_gym_id;

  perform private.audit('admin.gym_price', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('from', v_before, 'to', p_price), 'platform');
  return jsonb_build_object('price_override', p_price);
end $$;

call private.apply_grants();
