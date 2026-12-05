-- Hallazgo «Tiene pagos distinto en la baja que en la pausa y el pase libre». El socio paga $60.000: se
-- cubre su cuota y sobran $30.000. La cuota siguiente sale y se paga sola con ese saldo. La baja ya devolvía
-- esa plata (20261209020004); la pausa y el pase libre frenaban con «Anulá los pagos primero», que empuja a
-- anular un pago que vale. Ahora usan la misma regla que la baja: frena solo un pago cargado a mano para
-- esas cuotas; lo que el sistema imputó solo vuelve a saldo a favor con una imputación contraria.
--
-- A diferencia de la baja, la pausa y el pase se deshacen (clear_membership_pause, end_free_pass) y la cuota
-- revive con +X y -X: queda abierta y esos dos ya llaman a apply_member_credit, que la vuelve a pagar con el
-- saldo a favor si alcanza. Cae la garantía de 020004 («una cuota vigente solo tiene imputaciones
-- positivas»); la que vale ahora es que el neto por pago y cuota nunca es negativo. Lo que lee imputaciones
-- ya las suma (invoice_balances, member_credits, apply_member_credit, insignias, void_unpaid_invoices),
-- salvo void_invoice, que usaba exists: con +X y -X la cuota revivida sin pagar no se podía anular.

-- -----------------------------------------------------------------------------
-- La regla de la baja, para la pausa y el pase libre: frena si alguna cuota vigente de la membresía que
-- empieza en [p_from, p_until) tiene un pago cargado a mano (register_payment imputa en la misma transacción
-- en que crea el pago); si no, devuelve lo imputado a saldo a favor y dice cuántas imputaciones devolvió.
-- -----------------------------------------------------------------------------
create or replace function private.release_credit_allocations(p_membership_id uuid, p_from date, p_until date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  if exists (
    select 1 from public.invoices i
      join public.payment_allocations pa on pa.invoice_id = i.id
      join public.payments p on p.id = pa.payment_id
     where i.membership_id = p_membership_id
       and i.voided_at is null
       and i.period_start >= p_from and i.period_start < p_until
       and pa.created_at <= p.created_at
       and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)
  ) then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  insert into public.payment_allocations (gym_id, payment_id, invoice_id, amount)
  select pa.gym_id, pa.payment_id, pa.invoice_id, -sum(pa.amount)
    from public.payment_allocations pa
    join public.invoices i on i.id = pa.invoice_id
   where i.membership_id = p_membership_id
     and i.voided_at is null
     and i.period_start >= p_from and i.period_start < p_until
     and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)
   group by pa.gym_id, pa.payment_id, pa.invoice_id
  having sum(pa.amount) <> 0;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Copia de 20261209110002: el chequeo de "tiene pagos" pasa a la regla de la baja y la plata devuelta paga
-- primero otra deuda del socio, como cualquier saldo a favor.
create or replace function public.pause_membership(
  p_gym_id uuid, p_membership_id uuid, p_from date, p_until date
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
  v_plan  public.gym_plans%rowtype;
  v_index integer;
  v_start date;
  v_end   date;
  v_released integer;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  -- Mismo orden de bloqueo que el cobro: primero la ficha del socio, después la membresía.
  perform 1 from public.gym_members gm
   where gm.id = (select m.gym_member_id from public.memberships m where m.id = p_membership_id and m.gym_id = p_gym_id)
     for update;
  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_from is null or p_from < v_today then perform private.fail('INVALID_INPUT', 'from'); end if;
  if p_until is null or p_until <= p_from then perform private.fail('INVALID_INPUT', 'until'); end if;
  if p_until - p_from > 180 then perform private.fail('INVALID_INPUT', 'too_long'); end if;
  -- Una pausa en curso o programada no se pisa: se reanuda primero, que revive las cuotas que anuló.
  if v_ms.paused_from is not null and v_ms.paused_until > v_today then
    perform private.fail('ALREADY_EXISTS', 'pause');
  end if;
  -- Cada período que empieza dentro de la pausa queda sin cobrar: la pausa tiene que durar al menos la
  -- mitad de ese período. El anterior al último emitido ya empezó antes de hoy: se arranca desde ahí.
  select * into v_plan from public.gym_plans p where p.id = v_ms.plan_id;
  v_index := greatest(v_ms.periods_emitted - 1, 0);
  loop
    v_start := private.period_start(v_ms.anchor_date, v_plan.period_unit, v_plan.period_count, v_index);
    exit when v_start >= p_until;
    v_end := private.period_start(v_ms.anchor_date, v_plan.period_unit, v_plan.period_count, v_index + 1);
    if v_start >= p_from and (p_until - p_from) * 2 < v_end - v_start
       -- Los de después de la baja no cuentan. Los del pase libre sí: el dueño puede quitar el pase.
       and (v_ms.cancel_effective_date is null or v_start < v_ms.cancel_effective_date) then
      perform private.fail('PAUSE_TOO_SHORT');
    end if;
    v_index := v_index + 1;
  end loop;
  -- El mismo rango que private.void_unpaid_invoices.
  v_released := private.release_credit_allocations(p_membership_id, p_from, p_until);

  update public.memberships
     set paused_from = p_from, paused_until = p_until
   where id = p_membership_id;
  perform private.void_unpaid_invoices(p_membership_id, p_from, p_until, 'Pausa del plan');
  if v_released > 0 then
    perform private.apply_member_credit(p_gym_id, v_ms.gym_member_id);
  end if;

  -- Con las fechas: sin ellas el registro no dice qué períodos dejó sin cobrar la pausa.
  perform private.audit('membership.pause', p_gym_id, 'membership', p_membership_id, null,
                        jsonb_build_object('from', p_from, 'until', p_until,
                                           'credit_allocations_released', v_released));
end $$;

-- Copia de 20261128000001: misma regla que la pausa.
create or replace function public.grant_free_pass(
  p_gym_id uuid, p_membership_id uuid, p_from date, p_months integer
) returns date language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
  v_until date;
  v_released integer;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  -- Mismo orden de bloqueo que el cobro: primero la ficha del socio, después la membresía.
  perform 1 from public.gym_members gm
   where gm.id = (select m.gym_member_id from public.memberships m where m.id = p_membership_id and m.gym_id = p_gym_id)
     for update;
  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_from is null or p_from < v_today then perform private.fail('INVALID_INPUT', 'from'); end if;
  if p_months is null or p_months not between 1 and 24 then perform private.fail('INVALID_INPUT', 'months'); end if;
  -- Con la baja pedida no hay plan al que volver a cobrar.
  if v_ms.cancel_effective_date is not null then perform private.fail('INVALID_INPUT', 'cancelling'); end if;
  -- Un pase vigente o programado no se pisa: se quita primero.
  if v_ms.free_until is not null and v_ms.free_until > v_today then
    perform private.fail('ALREADY_EXISTS', 'free_pass');
  end if;
  v_until := (p_from + make_interval(months => p_months))::date;

  v_released := private.release_credit_allocations(p_membership_id, p_from, v_until);

  update public.memberships set free_from = p_from, free_until = v_until where id = p_membership_id;
  perform private.void_unpaid_invoices(p_membership_id, p_from, v_until, 'Pase libre');
  if v_released > 0 then
    perform private.apply_member_credit(p_gym_id, v_ms.gym_member_id);
  end if;

  perform private.audit('membership.free_pass', p_gym_id, 'membership', p_membership_id, null,
                        jsonb_build_object('from', p_from, 'until', v_until, 'months', p_months,
                                           'credit_allocations_released', v_released));
  return v_until;
end $$;

-- Copia de 20261114000001: "tiene pagos" es lo imputado neto, como en void_unpaid_invoices. Una cuota que
-- revivió con +X y -X y no se volvió a pagar se puede anular.
create or replace function public.void_invoice(p_gym_id uuid, p_invoice_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 300 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  perform 1 from public.gym_members gm
   where gm.id = (select i.gym_member_id from public.invoices i where i.id = p_invoice_id and i.gym_id = p_gym_id)
     for update;
  perform 1 from public.invoices i
   where i.id = p_invoice_id and i.gym_id = p_gym_id and i.voided_at is null
     for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  -- Con pagos imputados primero hay que anular los pagos.
  if coalesce((
    select sum(pa.amount) from public.payment_allocations pa
     where pa.invoice_id = p_invoice_id and pa.gym_id = p_gym_id
       and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)
  ), 0) > 0 then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  update public.invoices set voided_at = now(), void_reason = btrim(p_reason) where id = p_invoice_id;
  perform private.audit('invoice.void', p_gym_id, 'invoice', p_invoice_id, btrim(p_reason));
end $$;

call private.apply_grants();
