create or replace function public.register_payment(p_gym_id uuid, p_gym_member_id uuid, p_amount numeric, p_method text, p_paid_at timestamp with time zone, p_idempotency_key uuid, p_reference text DEFAULT NULL::text, p_notes text DEFAULT NULL::text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id       uuid;
  v_currency text;
  v_prev     public.payments%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  if p_idempotency_key is null then perform private.fail('INVALID_INPUT', 'idempotency_key'); end if;
  if p_amount is null or p_amount <= 0 or p_amount > 9999999999.99 or p_amount <> round(p_amount, 2) then
    perform private.fail('INVALID_INPUT', 'amount');
  end if;
  if p_method is null or p_method not in ('cash', 'transfer', 'mercadopago_gym', 'card', 'other') then
    perform private.fail('INVALID_INPUT', 'method');
  end if;
  if p_paid_at is null or p_paid_at > now() + interval '5 minutes' or p_paid_at < now() - interval '400 days' then
    perform private.fail('INVALID_INPUT', 'paid_at');
  end if;
  if char_length(p_reference) > 120 then
    perform private.fail('INVALID_INPUT', 'text_too_long');
  end if;
  if p_notes is not null and not private.is_staff_text(p_notes, 500) then
    perform private.fail('INVALID_INPUT', 'notes');
  end if;

  -- Serializa por socio (pagos, anulaciones y emisión concurrentes)
  perform 1 from public.gym_members where id = p_gym_member_id and gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND', 'gym_member'); end if;

  select * into v_prev from public.payments where gym_id = p_gym_id and idempotency_key = p_idempotency_key;
  if found then
    -- La fecha no se compara: el formulario la recalcula en cada envío.
    if v_prev.gym_member_id <> p_gym_member_id or v_prev.amount <> p_amount or v_prev.method <> p_method then
      perform private.fail('IDEMPOTENCY_MISMATCH');
    end if;
    if exists (select 1 from public.payment_voids where payment_id = v_prev.id) then
      perform private.fail('ALREADY_VOIDED');
    end if;
    return v_prev.id;                          -- reintento: mismo resultado, sin duplicar
  end if;

  select currency into v_currency from public.gyms where id = p_gym_id;
  insert into public.payments (gym_id, gym_member_id, amount, currency, method, paid_at,
                               reference, notes, registered_by, idempotency_key)
  values (p_gym_id, p_gym_member_id, p_amount, v_currency, p_method, p_paid_at,
          nullif(btrim(p_reference), ''), p_notes, (select auth.uid()), p_idempotency_key)
  returning id into v_id;

  perform private.apply_member_credit(p_gym_id, p_gym_member_id);
  -- Sin montos en la auditoría: la Admin no debe ver el dinero de los gimnasios
  perform private.audit('payment.register', p_gym_id, 'payment', v_id);
  return v_id;
end $$;

create or replace function public.add_invoice_adjustment(p_gym_id uuid, p_invoice_id uuid, p_kind text, p_amount numeric, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_member uuid;
  v_balance numeric;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_kind is null or p_kind not in ('discount', 'correction') then
    perform private.fail('INVALID_INPUT', 'kind');
  end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 9999999999.99 or p_amount <> round(p_amount, 2) then
    perform private.fail('INVALID_INPUT', 'amount');
  end if;
  if p_kind = 'discount' and p_amount > 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;
  if p_reason is null or not private.is_staff_text(p_reason, 300) then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  -- Mismo orden que al anular la cuota: ficha antes de factura.
  perform 1 from public.gym_members gm
   where gm.id = (select i.gym_member_id from public.invoices i where i.id = p_invoice_id and i.gym_id = p_gym_id)
   for update;
  select i.gym_member_id into v_member
    from public.invoices i
   where i.id = p_invoice_id and i.gym_id = p_gym_id and i.voided_at is null
   for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  select b.balance into v_balance from public.invoice_balances b
   where b.invoice_id = p_invoice_id and b.gym_id = p_gym_id;
  if v_balance + p_amount < 0 then perform private.fail('DISCOUNT_EXCEEDS_BALANCE'); end if;

  insert into public.invoice_adjustments (gym_id, invoice_id, kind, amount, reason, created_by)
  values (p_gym_id, p_invoice_id, p_kind, p_amount, p_reason, (select auth.uid()));

  perform private.apply_member_credit(p_gym_id, v_member);

  -- Auditoría sin montos (AGENTS.md §2.6).
  perform private.audit('invoice.adjust', p_gym_id, 'invoice', p_invoice_id, null,
                        jsonb_build_object('kind', p_kind));
end $$;

create or replace function public.create_membership(p_gym_id uuid, p_gym_member_id uuid, p_plan_id uuid, p_start_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_plan    public.gym_plans%rowtype;
  v_today   date;
  v_max     integer;
  v_id      uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  v_today := private.gym_today(p_gym_id);
  if p_start_date is null or p_start_date < (v_today - interval '3 months')::date or p_start_date > v_today + 365 then
    perform private.fail('INVALID_INPUT', 'start_date');
  end if;
  select * into v_plan from public.gym_plans where id = p_plan_id and gym_id = p_gym_id and active;
  if not found then perform private.fail('NOT_FOUND', 'plan'); end if;
  if not exists (select 1 from public.gym_plan_prices where plan_id = p_plan_id and valid_from <= p_start_date) then
    perform private.fail('NO_PRICE');
  end if;

  -- Límite del plan: se serializa por gimnasio para que dos altas simultáneas no lo superen
  perform 1 from public.gyms where id = p_gym_id for update;
  perform 1 from public.gym_members
   where id = p_gym_member_id and gym_id = p_gym_id and status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND', 'gym_member'); end if;
  select sp.max_active_members into v_max
  from public.gym_saas_subscriptions s join public.saas_plans sp on sp.code = private.gym_plan_code(s.gym_id)
  where s.gym_id = p_gym_id;
  if v_max is not null
     and not exists (select 1 from public.memberships where gym_member_id = p_gym_member_id and status = 'active')
     and private.gym_active_member_count(p_gym_id) >= v_max then
    perform private.fail('PLAN_LIMIT_REACHED');
  end if;

  begin
    insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date, created_by)
    values (p_gym_id, p_gym_member_id, p_plan_id, p_start_date,
            private.membership_anchor(p_start_date, v_plan.billing_anchor, v_plan.fixed_day),
            (select auth.uid()))
    returning id into v_id;
  exception when unique_violation then
    perform private.fail('ALREADY_EXISTS', 'membership');
  end;

  perform private.emit_invoices_for_membership(v_id);
  perform private.audit('membership.create', p_gym_id, 'membership', v_id);
  return v_id;
end $$;

create or replace function public.archive_gym_member(p_gym_id uuid, p_member_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_not_suspended(p_gym_id);
  if p_reason is not null and not private.is_staff_text(p_reason, 300) then perform private.fail('INVALID_INPUT', 'reason'); end if;

  perform 1 from public.gym_members
   where id = p_member_id and gym_id = p_gym_id and status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if exists (select 1 from public.memberships ms
              where ms.gym_id = p_gym_id and ms.gym_member_id = p_member_id and ms.status = 'active') then
    perform private.fail('HAS_ACTIVE_MEMBERSHIP');
  end if;

  update public.gym_members set status = 'archived'
   where id = p_member_id and gym_id = p_gym_id and status = 'active';
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('member.archive', p_gym_id, 'gym_member', p_member_id, p_reason);
end $$;

call private.apply_grants();
