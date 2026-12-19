-- Auditoría 4, B12 (26/11/2026): la factura de GymBrOS sin monto escrito usaba el precio de hoy aunque el período
-- fuera anterior al cambio: subir el precio de lista (o cambiar el precio especial) encarecía los meses ya corridos.
-- Ahora cada plan guarda desde cuándo rige su precio y, si el precio cambió después de empezar el período, el monto
-- va a mano (el mismo freno que ya había para el cambio de plan).

-- null = el precio nunca cambió desde que existe la columna.
alter table public.saas_plans add column price_since date;

-- Copia de 20261123000002_matriz_y_limites.sql: si cambia monthly_price, anota que rige desde hoy (hora argentina).
create or replace function public.admin_update_saas_plan(
  p_code text, p_max_active_members integer, p_max_staff integer, p_max_branches integer,
  p_max_csv_exports_per_day integer, p_monthly_price numeric, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_code is null or not exists (select 1 from public.saas_plans where code = p_code) then
    perform private.fail('NOT_FOUND', 'plan');
  end if;
  if p_max_active_members is not null and p_max_active_members < 1 then perform private.fail('INVALID_INPUT', 'members'); end if;
  if p_max_staff is not null and p_max_staff < 1 then perform private.fail('INVALID_INPUT', 'staff'); end if;
  if p_max_branches is not null and p_max_branches < 1 then perform private.fail('INVALID_INPUT', 'branches'); end if;
  if p_max_csv_exports_per_day is not null and p_max_csv_exports_per_day < 1 then
    perform private.fail('INVALID_INPUT', 'exports');
  end if;
  if p_monthly_price is null or p_monthly_price < 0 or p_monthly_price > 100000000 then
    perform private.fail('INVALID_INPUT', 'price');
  end if;

  update public.saas_plans
     set max_active_members = p_max_active_members,
         max_staff = p_max_staff,
         max_branches = p_max_branches,
         max_csv_exports_per_day = p_max_csv_exports_per_day,
         -- En un update las dos asignaciones leen el monthly_price viejo: el orden no importa.
         price_since = case when monthly_price is distinct from p_monthly_price
                            then (now() at time zone 'America/Argentina/Buenos_Aires')::date else price_since end,
         monthly_price = p_monthly_price
   where code = p_code;

  perform private.audit('admin.saas_plan', null, 'saas_plan', null, btrim(p_reason),
                        jsonb_build_object('code', p_code, 'max_active_members', p_max_active_members,
                                           'max_staff', p_max_staff, 'max_branches', p_max_branches,
                                           'max_csv_exports_per_day', p_max_csv_exports_per_day,
                                           'monthly_price', p_monthly_price), 'platform');
end $$;

-- Copia de 20261111000017_rpc_admin_gimnasios.sql: cambiar el precio especial arranca el período hoy, así la
-- factura sin monto de un período anterior frena con PLAN_CHANGED_IN_PERIOD. Guardar el mismo precio no lo mueve.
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

  update public.gym_saas_subscriptions
     set price_override = p_price,
         current_period_start = case when price_override is distinct from p_price
                                     then private.gym_today(p_gym_id) else current_period_start end
   where gym_id = p_gym_id;

  perform private.audit('admin.gym_price', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('from', v_before, 'to', p_price), 'platform');
  return jsonb_build_object('price_override', p_price);
end $$;

-- Copia de 20261208000004_factura_saas_del_periodo.sql: sin monto y sin precio especial, también frena si el precio
-- de lista del plan cambió después de p_period_start (el precio especial ya queda cubierto por current_period_start).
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
  v_override numeric(12,2);
  v_price_since date;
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
         s.courtesy_from, s.courtesy_until, s.status, s.current_period_start, s.price_override, sp.price_since
    into v_amount, v_currency, v_discount, v_discount_from, v_discount_until, v_c_from, v_c_until, v_status, v_plan_since,
         v_override, v_price_since
    from public.gym_saas_subscriptions s
    join public.saas_plans sp on sp.code = s.plan_code
    join public.gyms g on g.id = s.gym_id
   where s.gym_id = p_gym_id;
  if v_amount is null then perform private.fail('NOT_FOUND', 'gym'); end if;
  -- En cortesía no se cobra: el mes partido lo decide el superadmin escribiendo el monto (puede ser 0).
  if p_amount is null and v_c_from is not null and p_period_start <= v_c_until and p_period_end >= v_c_from then
    perform private.fail('GYM_IN_COURTESY');
  end if;
  -- El precio automático es el de hoy: solo vale si ese plan y ese precio ya regían al empezar el período.
  if p_amount is null and (v_status = 'trialing' or v_plan_since > p_period_start
                           or (v_override is null and v_price_since > p_period_start)) then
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

call private.apply_grants();
