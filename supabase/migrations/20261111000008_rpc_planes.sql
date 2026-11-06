-- T30 · Planes del gimnasio: alta, edición, precios y aumento programado.

create or replace function public.create_gym_plan(
  p_gym_id uuid, p_name text, p_description text, p_period_unit text, p_period_count integer,
  p_billing_anchor text, p_fixed_day integer, p_amount numeric, p_valid_from date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := (select auth.uid());
  v_plan uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then perform private.fail('INVALID_INPUT', 'name'); end if;
  if p_description is not null and char_length(p_description) > 500 then perform private.fail('INVALID_INPUT', 'description'); end if;
  if p_period_unit is null or p_period_unit not in ('month', 'week', 'day') then perform private.fail('INVALID_INPUT', 'period_unit'); end if;
  if p_period_count is null or p_period_count not between 1 and 365 then perform private.fail('INVALID_INPUT', 'period_count'); end if;
  if p_billing_anchor is null or p_billing_anchor not in ('start_date', 'fixed_day') then perform private.fail('INVALID_INPUT', 'billing_anchor'); end if;
  if p_billing_anchor = 'fixed_day' and (p_fixed_day is null or p_fixed_day not between 1 and 28) then
    perform private.fail('INVALID_INPUT', 'fixed_day');
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 9999999999.99 then perform private.fail('INVALID_INPUT', 'amount'); end if;
  if p_valid_from is null or p_valid_from > private.gym_today(p_gym_id) then perform private.fail('INVALID_INPUT', 'valid_from'); end if;

  insert into public.gym_plans (gym_id, name, description, period_unit, period_count, billing_anchor, fixed_day)
  values (p_gym_id, btrim(p_name), nullif(btrim(coalesce(p_description, '')), ''), p_period_unit, p_period_count,
          p_billing_anchor, case when p_billing_anchor = 'fixed_day' then p_fixed_day else null end)
  returning id into v_plan;

  insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from, created_by)
  values (p_gym_id, v_plan, p_amount, p_valid_from, v_uid);

  perform private.audit('plan.create', p_gym_id, 'gym_plan', v_plan);
  return v_plan;
end $$;

-- El período y el día fijo no se cambian: para eso se crea un plan nuevo.
create or replace function public.update_gym_plan(
  p_gym_id uuid, p_plan_id uuid, p_name text, p_description text, p_active boolean
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then perform private.fail('INVALID_INPUT', 'name'); end if;
  if p_description is not null and char_length(p_description) > 500 then perform private.fail('INVALID_INPUT', 'description'); end if;
  if p_active is null then perform private.fail('INVALID_INPUT', 'active'); end if;

  update public.gym_plans
     set name = btrim(p_name), description = nullif(btrim(coalesce(p_description, '')), ''), active = p_active
   where id = p_plan_id and gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('plan.update', p_gym_id, 'gym_plan', p_plan_id);
end $$;

create or replace function public.set_plan_price(
  p_gym_id uuid, p_plan_id uuid, p_amount numeric, p_valid_from date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_amount is null or p_amount <= 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;
  if p_valid_from is null or p_valid_from < private.gym_today(p_gym_id) then
    perform private.fail('INVALID_INPUT', 'valid_from');
  end if;
  if not exists (select 1 from public.gym_plans p where p.id = p_plan_id and p.gym_id = p_gym_id) then
    perform private.fail('NOT_FOUND');
  end if;

  insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from, created_by)
  values (p_gym_id, p_plan_id, p_amount, p_valid_from, (select auth.uid()))
  returning id into v_id;
exception when unique_violation then
  perform private.fail('ALREADY_EXISTS', 'price');
end $$;

create or replace function public.schedule_price_increase(
  p_gym_id uuid, p_plan_ids uuid[], p_percent numeric, p_valid_from date,
  p_round_to numeric default 1, p_notify boolean default true
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  v_today   date := private.gym_today(p_gym_id);
  v_plan    uuid;
  v_old     numeric;
  v_new     numeric;
  v_price   uuid;
  v_out     jsonb := '[]'::jsonb;
  v_member  record;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_plan_ids is null or array_length(p_plan_ids, 1) is null then perform private.fail('INVALID_INPUT', 'plans'); end if;
  if p_percent is null or p_percent < -50 or p_percent > 300 then perform private.fail('INVALID_INPUT', 'percent'); end if;
  if p_valid_from is null or p_valid_from <= v_today then perform private.fail('INVALID_INPUT', 'valid_from'); end if;
  if coalesce(p_round_to, 1) not in (1, 10, 100, 500, 1000) then perform private.fail('INVALID_INPUT', 'round_to'); end if;

  foreach v_plan in array p_plan_ids loop
    if not exists (select 1 from public.gym_plans p where p.id = v_plan and p.gym_id = p_gym_id) then
      perform private.fail('NOT_FOUND', 'plan');
    end if;

    select amount into v_old from public.gym_plan_prices pr
     where pr.gym_id = p_gym_id and pr.plan_id = v_plan and pr.valid_from <= p_valid_from - 1
     order by pr.valid_from desc limit 1;
    if v_old is null then perform private.fail('NO_PRICE'); end if;

    -- redondeo al múltiplo de p_round_to más cercano
    v_new := round(v_old * (1 + p_percent / 100) / p_round_to) * p_round_to;
    if v_new <= 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;

    insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from, created_by)
    values (p_gym_id, v_plan, v_new, p_valid_from, v_uid)
    returning id into v_price;

    if coalesce(p_notify, true) then
      for v_member in
        select ms.gym_member_id from public.memberships ms
         where ms.gym_id = p_gym_id and ms.plan_id = v_plan and ms.status = 'active'
      loop
        perform private.notify_member(
          p_gym_id, v_member.gym_member_id, 'price_increase.v1',
          jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = p_gym_id),
                             'plan_name', (select p.name from public.gym_plans p where p.id = v_plan),
                             'amount', v_new, 'valid_from', p_valid_from),
          'price:' || v_price || ':' || v_member.gym_member_id);
      end loop;
    end if;

    v_out := v_out || jsonb_build_object('plan_id', v_plan, 'old_amount', v_old, 'new_amount', v_new);
  end loop;

  -- Auditoría sin montos (AGENTS.md §2.6).
  perform private.audit('plan.price_increase', p_gym_id, 'gym', p_gym_id, null,
                        jsonb_build_object('plans', array_length(p_plan_ids, 1), 'percent', p_percent));
  return v_out;
end $$;

create or replace function public.cancel_scheduled_price(p_gym_id uuid, p_price_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_from date;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  select valid_from into v_from from public.gym_plan_prices pr where pr.id = p_price_id and pr.gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_from <= private.gym_today(p_gym_id) then perform private.fail('INVALID_INPUT', 'already_used'); end if;
  if exists (select 1 from public.invoices i where i.gym_id = p_gym_id and i.plan_price_id = p_price_id) then
    perform private.fail('ALREADY_EXISTS', 'price_in_use');
  end if;

  delete from public.gym_plan_prices where id = p_price_id and gym_id = p_gym_id;
  perform private.audit('plan.price_cancel', p_gym_id, 'gym_plan_price', p_price_id);
end $$;

call private.apply_grants();
