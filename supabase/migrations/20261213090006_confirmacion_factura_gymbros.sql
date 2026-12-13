drop function public.admin_issue_saas_invoice(uuid, date, date, date, numeric);

create or replace function public.admin_issue_saas_invoice(p_gym_id uuid, p_period_start date, p_period_end date, p_due_date date, p_amount numeric default null, p_confirm_overlap boolean default false)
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
  -- Un año corrido en uno en el vencimiento entraba en ±366 días y la factura nacía vencida: va de un mes antes a dos después.
  if p_due_date < p_period_start - 31 or p_due_date > p_period_end + 60 then
    perform private.fail('INVALID_INPUT', 'due_date');
  end if;

  if p_gym_id is null or p_confirm_overlap is null then perform private.fail('INVALID_INPUT'); end if;
  -- La segunda emisión ve el resultado de la primera antes de comprobar las fechas.
  perform 1 from public.gyms where id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND', 'gym'); end if;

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
  -- El descuento igual: un código nuevo pisa las fechas del anterior y no se sabe si ese período lo tenía.
  if p_amount is null and (v_status = 'trialing' or v_plan_since > p_period_start
                           or (v_override is null and v_price_since > p_period_start)
                           or v_discount_from > p_period_start) then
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

  if not p_confirm_overlap and public.admin_saas_invoice_overlaps(p_gym_id, p_period_start, p_period_end) <> '[]'::jsonb then
    perform private.fail('INVOICE_OVERLAP');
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
