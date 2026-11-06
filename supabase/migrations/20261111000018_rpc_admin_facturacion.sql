-- T42 · Facturación SaaS: emitir, cobrar, anular y cargar el CAE.
-- La Admin no ve el dinero de los socios: acá solo está lo que GymBrOS le factura al gimnasio.

-- Estado de cada factura SaaS calculado desde sus pagos (no hay columna status).
create or replace view public.saas_invoice_balances with (security_invoker = true) as
select i.id            as invoice_id,
       i.gym_id,
       i.plan_code,
       i.period_start,
       i.period_end,
       i.due_date,
       i.currency,
       i.amount,
       coalesce(p.total, 0)::numeric(12,2)                       as paid,
       (i.amount - coalesce(p.total, 0))::numeric(12,2)          as balance,
       case
         when i.voided_at is not null then 'void'
         when i.amount - coalesce(p.total, 0) <= 0 then 'paid'
         when coalesce(p.total, 0) > 0 then 'partial'
         else 'open'
       end                                                       as status,
       i.voided_at,
       i.arca_cae
  from public.saas_invoices i
  left join lateral (
    select sum(sp.amount) as total from public.saas_payments sp where sp.saas_invoice_id = i.id
  ) p on true;

create or replace function public.admin_list_saas_invoices(
  p_status text default null, p_overdue boolean default null,
  p_limit integer default 50, p_offset integer default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_status is not null and p_status not in ('open', 'partial', 'paid', 'void') then
    perform private.fail('INVALID_INPUT', 'status');
  end if;
  if p_limit is null or p_limit not between 1 and 200 then perform private.fail('INVALID_INPUT', 'limit'); end if;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.due_date, t.gym_name), '[]'::jsonb)
    into v_items
    from (
      select b.invoice_id, b.gym_id, g.name as gym_name, b.period_start, b.period_end, b.due_date,
             b.amount::text as amount, b.paid::text as paid, b.balance::text as balance,
             b.status, b.arca_cae
        from public.saas_invoice_balances b
        join public.gyms g on g.id = b.gym_id
       where (p_status is null or b.status = p_status)
         and (p_overdue is not true
              or (b.status in ('open', 'partial') and b.due_date < (now() at time zone g.timezone)::date))
       order by b.due_date
       limit p_limit offset coalesce(p_offset, 0)
    ) t;

  return v_items;
end $$;

create or replace function public.admin_issue_saas_invoice(
  p_gym_id uuid, p_period_start date, p_period_end date, p_due_date date, p_amount numeric default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_amount numeric(12,2);
  v_currency text;
  v_id uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_period_start is null or p_period_end is null or p_due_date is null then
    perform private.fail('INVALID_INPUT', 'dates');
  end if;
  if p_period_end <= p_period_start or (p_period_end - p_period_start) > 366 then
    perform private.fail('INVALID_INPUT', 'period');
  end if;

  select coalesce(s.price_override, sp.monthly_price), g.currency
    into v_amount, v_currency
    from public.gym_saas_subscriptions s
    join public.saas_plans sp on sp.code = s.plan_code
    join public.gyms g on g.id = s.gym_id
   where s.gym_id = p_gym_id;
  if v_amount is null then perform private.fail('NOT_FOUND', 'gym'); end if;

  if p_amount is not null then
    if p_amount < 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;
    v_amount := p_amount;
  end if;

  if exists (select 1 from public.saas_invoices where gym_id = p_gym_id and period_start = p_period_start) then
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

create or replace function public.admin_register_saas_payment(
  p_invoice_id uuid, p_amount numeric, p_method text, p_paid_at timestamptz,
  p_reference text, p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_gym  uuid;
  v_id   uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_amount is null or p_amount <= 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;
  if p_method is null or p_method not in ('transfer', 'cash', 'mercadopago', 'other') then
    perform private.fail('INVALID_INPUT', 'method');
  end if;
  if p_idempotency_key is null then perform private.fail('INVALID_INPUT', 'key'); end if;
  if p_reference is not null and char_length(p_reference) > 120 then
    perform private.fail('INVALID_INPUT', 'reference');
  end if;

  select gym_id into v_gym from public.saas_invoices where id = p_invoice_id;
  if not found then perform private.fail('NOT_FOUND'); end if;

  insert into public.saas_payments (saas_invoice_id, gym_id, amount, method, paid_at, reference, registered_by, idempotency_key)
  values (p_invoice_id, v_gym, p_amount, p_method, coalesce(p_paid_at, now()), p_reference,
          (select auth.uid()), p_idempotency_key)
  on conflict (idempotency_key) do nothing
  returning id into v_id;

  if v_id is null then
    -- Reintento con la misma clave: no se duplica el pago.
    return jsonb_build_object('duplicate', true);
  end if;

  perform private.audit('admin.saas_payment', v_gym, 'saas_invoice', p_invoice_id, null,
                        jsonb_build_object('payment_id', v_id), 'platform');
  return jsonb_build_object('payment_id', v_id, 'duplicate', false);
end $$;

create or replace function public.admin_void_saas_invoice(p_invoice_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_gym uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 300 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  select gym_id, voided_at into v_gym from public.saas_invoices where id = p_invoice_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if exists (select 1 from public.saas_invoices where id = p_invoice_id and voided_at is not null) then
    perform private.fail('ALREADY_VOIDED');
  end if;

  update public.saas_invoices
     set voided_at = now(), void_reason = btrim(p_reason)
   where id = p_invoice_id;

  perform private.audit('admin.saas_invoice_void', v_gym, 'saas_invoice', p_invoice_id, btrim(p_reason), '{}'::jsonb, 'platform');
end $$;

create or replace function public.admin_set_arca_cae(p_invoice_id uuid, p_cae text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_gym uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  -- El CAE de ARCA son 14 dígitos.
  if p_cae is null or p_cae !~ '^[0-9]{14}$' then perform private.fail('INVALID_INPUT', 'cae'); end if;

  select gym_id into v_gym from public.saas_invoices where id = p_invoice_id;
  if not found then perform private.fail('NOT_FOUND'); end if;

  update public.saas_invoices set arca_cae = p_cae where id = p_invoice_id;
  perform private.audit('admin.saas_cae', v_gym, 'saas_invoice', p_invoice_id, null,
                        jsonb_build_object('cae', p_cae), 'platform');
end $$;

-- La ficha del gimnasio usaba una columna status que las facturas no tienen:
-- ahora lee el estado calculado por la vista.
create or replace function public.admin_gym_detail(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_gym_id is null then perform private.fail('INVALID_INPUT', 'gym_id'); end if;

  select jsonb_build_object(
    'gym_id', g.id,
    'name', g.name,
    'slug', g.slug,
    'status', g.status,
    'timezone', g.timezone,
    'created_at', g.created_at,
    'plan_code', s.plan_code,
    'plan_name', p.name,
    'subscription_status', s.status,
    'trial_ends_on', s.trial_ends_on,
    'current_period_end', s.current_period_end,
    'price_override', s.price_override,
    'monthly_price', p.monthly_price,
    'active_members', (
      select count(distinct m.id) from public.gym_members m
      join public.memberships ms on ms.gym_member_id = m.id and ms.status = 'active'
      where m.gym_id = g.id and m.status = 'active'
    ),
    'max_active_members', p.max_active_members,
    'staff_count', (select count(*) from public.gym_staff st where st.gym_id = g.id and st.status = 'active'),
    'branch_count', (select count(*) from public.gym_branches b where b.gym_id = g.id and b.active),
    'invoices', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.invoice_id, 'period_start', i.period_start, 'period_end', i.period_end,
               'amount', i.amount, 'paid', i.paid, 'balance', i.balance,
               'status', i.status, 'due_date', i.due_date, 'arca_cae', i.arca_cae) order by i.period_start desc)
      from (select * from public.saas_invoice_balances b where b.gym_id = g.id order by b.period_start desc limit 12) i
    ), '[]'::jsonb)
  ) into v_result
  from public.gyms g
  join public.gym_saas_subscriptions s on s.gym_id = g.id
  join public.saas_plans p on p.code = s.plan_code
  where g.id = p_gym_id;

  if v_result is null then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('admin.gym_detail', p_gym_id, 'gym', p_gym_id, null, '{}'::jsonb, 'platform');
  return v_result;
end $$;

call private.apply_grants();
