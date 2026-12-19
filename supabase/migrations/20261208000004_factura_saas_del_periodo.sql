-- Auditoría 3, #4 (16/11/2026): la factura de GymBrOS sin monto escrito usaba el plan y el precio del día en que se
-- emite. Si el plan cambió dentro del período (o después) o el gimnasio está en prueba, ahora el monto va a mano.
-- Para eso todo cambio de plan arranca current_period_start: faltaban la Admin fuera de la prueba y el canje de días.

-- Copia de 20261130000001_cortesia.sql: frena con PLAN_CHANGED_IN_PERIOD si no hay monto y el plan de hoy no es el
-- del período (cambió después de p_period_start) o está en prueba. La cortesía se sigue revisando primero.
create or replace function public.admin_issue_saas_invoice(p_gym_id uuid, p_period_start date, p_period_end date, p_due_date date, p_amount numeric default null::numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_amount numeric(12,2);
  v_currency text;
  v_id uuid;
  v_discount integer;
  v_discount_from date;
  v_discount_until date;
  v_c_from date;
  v_c_until date;
  v_status text;
  v_plan_since date;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_period_start is null or p_period_end is null or p_due_date is null then
    perform private.fail('INVALID_INPUT', 'dates');
  end if;
  if p_period_end <= p_period_start or (p_period_end - p_period_start) > 366 then
    perform private.fail('INVALID_INPUT', 'period');
  end if;

  select coalesce(s.price_override, sp.monthly_price), g.currency, s.discount_percent, s.discount_from, s.discount_until,
         s.courtesy_from, s.courtesy_until, s.status, s.current_period_start
    into v_amount, v_currency, v_discount, v_discount_from, v_discount_until, v_c_from, v_c_until, v_status, v_plan_since
    from public.gym_saas_subscriptions s
    join public.saas_plans sp on sp.code = s.plan_code
    join public.gyms g on g.id = s.gym_id
   where s.gym_id = p_gym_id;
  if v_amount is null then perform private.fail('NOT_FOUND', 'gym'); end if;
  -- En cortesía no se cobra: el mes partido lo decide el superadmin escribiendo el monto (puede ser 0).
  if p_amount is null and v_c_from is not null and p_period_start <= v_c_until and p_period_end >= v_c_from then
    perform private.fail('GYM_IN_COURTESY');
  end if;
  -- El precio automático es el del plan de hoy: solo vale si ese plan ya regía al empezar el período.
  if p_amount is null and (v_status = 'trialing' or v_plan_since > p_period_start) then
    perform private.fail('PLAN_CHANGED_IN_PERIOD');
  end if;

  if p_amount is not null then
    if p_amount < 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;
    v_amount := p_amount;
  elsif v_discount is not null and p_period_start between v_discount_from and v_discount_until then
    v_amount := round(v_amount * (100 - v_discount) / 100.0, 2);
  end if;

  if exists (select 1 from public.saas_invoices
              where gym_id = p_gym_id and period_start = p_period_start and voided_at is null) then
    perform private.fail('ALREADY_EXISTS');
  end if;

  insert into public.saas_invoices (gym_id, plan_code, period_start, period_end, due_date, amount, currency, issued_by)
  select p_gym_id, s.plan_code, p_period_start, p_period_end, p_due_date, v_amount, v_currency, (select auth.uid())
    from public.gym_saas_subscriptions s where s.gym_id = p_gym_id
  returning id into v_id;

  perform private.audit('admin.saas_invoice', p_gym_id, 'saas_invoice', v_id, null,
                        jsonb_build_object('amount', v_amount), 'platform');
  return jsonb_build_object('invoice_id', v_id);
end $$;

-- Copia de 20261122000001_promos_y_fin_de_prueba.sql: fuera de la prueba, cambiar a otro plan también arranca el
-- período hoy (antes solo lo hacía al terminar la prueba).
create or replace function public.admin_change_gym_plan(p_gym_id uuid, p_plan_code text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_from   text;
  v_status text;
  v_use    integer;
  v_max    integer;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_plan_code is null or not exists (select 1 from public.saas_plans where code = p_plan_code) then
    perform private.fail('NOT_FOUND', 'plan');
  end if;

  select plan_code, status into v_from, v_status from public.gym_saas_subscriptions where gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if v_status = 'trialing' then
    update public.gym_saas_subscriptions
       set plan_code = p_plan_code, status = 'active', trial_ends_on = null,
           current_period_start = private.gym_today(p_gym_id)
     where gym_id = p_gym_id;
  elsif v_from <> p_plan_code then
    update public.gym_saas_subscriptions
       set plan_code = p_plan_code, current_period_start = private.gym_today(p_gym_id)
     where gym_id = p_gym_id;
  end if;

  v_use := private.gym_active_member_count(p_gym_id);
  select max_active_members into v_max from public.saas_plans where code = p_plan_code;

  perform private.audit('admin.gym_plan', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('from', v_from, 'to', p_plan_code, 'active_members', v_use,
                                           'trial_ended', v_status = 'trialing'), 'platform');

  -- Si el plan nuevo tiene menos lugares que el uso actual, se aplica igual y se avisa.
  return jsonb_build_object(
    'plan_code', p_plan_code,
    'active_members', v_use,
    'max_active_members', v_max,
    'over_limit', v_max is not null and v_use > v_max
  );
end $$;

-- Copia de 20261130000001_cortesia.sql: los días gratis cambian el plan, así que también arrancan el período hoy.
create or replace function public.redeem_promo_code(p_gym_id uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_today date;
  v_p     public.promo_codes%rowtype;
  v_s     public.gym_saas_subscriptions%rowtype;
  v_found boolean;
  v_max   integer;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  -- No pasa por assert_gym_writable: canjear un código puede sacarlo del exceso.
  if not exists (select 1 from public.gyms g where g.id = p_gym_id and g.status = 'active') then
    perform private.fail('GYM_NOT_WRITABLE');
  end if;
  perform private.rate_limit('promo_redeem:' || v_uid, 10, 3600);

  -- Los PROMO_* vuelven como {error} y no con private.fail: la excepción revertiría la suma al tope
  -- y se podrían adivinar códigos sin límite.
  select * into v_p from public.promo_codes c
   where c.code = upper(btrim(coalesce(p_code, ''))) and c.active
     for update;
  if not found then return jsonb_build_object('error', 'PROMO_INVALID'); end if;

  select * into v_s from public.gym_saas_subscriptions s where s.gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  v_today := private.gym_today(p_gym_id);
  if private.gym_courtesy_until(p_gym_id) is not null then
    return jsonb_build_object('error', 'PROMO_ALREADY_ACTIVE');
  end if;

  if exists (select 1 from public.promo_redemptions r where r.promo_code_id = v_p.id and r.gym_id = p_gym_id) then
    return jsonb_build_object('error', 'PROMO_ALREADY_USED');
  end if;
  case private.promo_code_problem(v_p)
    when 'expired' then return jsonb_build_object('error', 'PROMO_EXPIRED');
    when 'exhausted' then return jsonb_build_object('error', 'PROMO_EXHAUSTED');
    else null;
  end case;

  if v_p.kind = 'free_days' then
    if v_s.status = 'trialing' then return jsonb_build_object('error', 'PROMO_ALREADY_ACTIVE'); end if;
    select true, sp.max_active_members into v_found, v_max
      from public.saas_plans sp where sp.code = v_p.plan_code and sp.active;
    if v_s.plan_code <> 'free' or v_s.status <> 'active' or v_found is null then
      return jsonb_build_object('error', 'PROMO_NOT_APPLICABLE');
    end if;
    update public.gym_saas_subscriptions
       set plan_code = v_p.plan_code, status = 'trialing',
           trial_ends_on = v_today + v_p.free_days,
           current_period_start = v_today,
           -- Solo destraba el exceso si el plan de la prueba le alcanza.
           over_limit_since = case when v_max is null or private.gym_active_member_count(p_gym_id) <= v_max
                                   then null else over_limit_since end
     where gym_id = p_gym_id
    returning * into v_s;
  else
    if v_s.discount_until is not null and v_s.discount_until >= v_today then
      return jsonb_build_object('error', 'PROMO_ALREADY_ACTIVE');
    end if;
    update public.gym_saas_subscriptions
       set discount_percent = v_p.percent_off,
           discount_from = v_today,
           discount_until = (v_today + make_interval(months => v_p.discount_months))::date - 1
     where gym_id = p_gym_id
    returning * into v_s;
  end if;

  insert into public.promo_redemptions (promo_code_id, gym_id, redeemed_by) values (v_p.id, p_gym_id, v_uid);
  perform private.audit('saas.promo_redeem', p_gym_id, 'promo_code', v_p.id, null,
                        jsonb_build_object('code', v_p.code, 'kind', v_p.kind));

  return jsonb_build_object(
    'kind', v_p.kind,
    'plan_code', v_s.plan_code,
    'trial_ends_on', v_s.trial_ends_on,
    'discount_percent', v_s.discount_percent,
    'discount_until', v_s.discount_until
  );
end $$;

call private.apply_grants();
