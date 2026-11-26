-- Revisión del 21/11: la baja se trababa con INVOICE_HAS_PAYMENTS cuando la cuota posterior solo tenía
-- saldo a favor que el sistema imputó solo al emitirla. Caso: $10.000 a favor, el 26/11 sale la cuota del
-- 1/12 y se paga sola; el 28/11 se pide la baja desde el 1/12 y no se puede. Ahora la baja devuelve esa
-- plata a saldo a favor y frena solo si hay un pago cargado a mano para ese período.
--
-- Cómo se distingue: register_payment imputa en la misma transacción en que crea el pago (misma fecha de
-- creación). Una imputación con fecha posterior a la del pago la hizo el sistema después, con saldo que
-- había sobrado (al emitir, al anular otro pago, al sumar un recargo).
--
-- Cómo se devuelve: las imputaciones no se editan ni se borran. La corrección es una fila nueva con el
-- monto contrario, y por eso el monto deja de exigirse positivo. Solo la escribe cancel_membership, sobre
-- cuotas que anula en el mismo paso (y una cuota anulada por baja no revive): fuera de ahí, toda cuota
-- vigente sigue teniendo solo imputaciones positivas.
alter table public.payment_allocations
  drop constraint payment_allocations_amount_check,
  add constraint payment_allocations_amount_check check (amount <> 0);

-- Copia de 20261114000001: "sin pagos" pasa a ser "lo imputado da cero", para que anule también la cuota
-- cuya imputación se acaba de devolver. Con imputaciones solo positivas es lo mismo que antes.
create or replace function private.void_unpaid_invoices(
  p_membership_id uuid, p_from date, p_until date, p_reason text
) returns void language sql security definer set search_path = '' as $$
  update public.invoices i
     set voided_at = now(), void_reason = p_reason
   where i.membership_id = p_membership_id
     and i.voided_at is null
     and i.period_start >= p_from
     and (p_until is null or i.period_start < p_until)
     and coalesce((
       select sum(pa.amount) from public.payment_allocations pa
        where pa.invoice_id = i.id
          and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)
     ), 0) = 0;
$$;

-- Copia de 20261208000001: frena solo por pagos cargados a mano; lo que el sistema imputó solo vuelve a
-- saldo a favor y la auditoría dice cuántas imputaciones devolvió (sin montos).
create or replace function public.cancel_membership(
  p_gym_id uuid, p_membership_id uuid, p_effective_date date, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
  v_name  text;
  v_released integer;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_not_suspended(p_gym_id);

  perform 1 from public.gym_members gm
   where gm.id = (select m.gym_member_id from public.memberships m where m.id = p_membership_id and m.gym_id = p_gym_id)
     for update;
  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_effective_date is null or p_effective_date < greatest(v_today, v_ms.start_date) then
    perform private.fail('INVALID_INPUT', 'effective_date');
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 300 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  -- Una baja ya programada (también la de un cambio de plan) solo se adelanta: correrla para después
  -- volvería a emitir cuotas del plan viejo en períodos que ya cobra el nuevo.
  if v_ms.cancel_effective_date is not null and p_effective_date > v_ms.cancel_effective_date then
    perform private.fail('CANCEL_ALREADY_SCHEDULED');
  end if;
  -- Una cuota desde la fecha de baja con un pago cargado a mano (imputado al registrarlo) no se anularía
  -- y quedaría abierta para siempre. Se elige una baja posterior a ese período o se anula el pago.
  if exists (
    select 1 from public.invoices i
     where i.membership_id = p_membership_id
       and i.voided_at is null
       and i.period_start >= p_effective_date
       and exists (
         select 1 from public.payment_allocations pa
           join public.payments p on p.id = pa.payment_id
          where pa.invoice_id = i.id
            and pa.created_at <= p.created_at
            and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id))
  ) then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  -- Las cuotas del período en curso quedan; las de períodos posteriores a la baja se anulan.
  update public.memberships
     set cancel_effective_date = p_effective_date,
         cancel_reason = btrim(p_reason),
         cancelled_by = (select auth.uid()),
         status = case when p_effective_date <= v_today then 'ended' else status end,
         ended_at = case when p_effective_date <= v_today then now() else ended_at end
   where id = p_membership_id;

  -- Lo que queda imputado en esas cuotas lo puso el sistema con saldo a favor: vuelve a saldo a favor con
  -- una imputación contraria por pago y cuota.
  insert into public.payment_allocations (gym_id, payment_id, invoice_id, amount)
  select pa.gym_id, pa.payment_id, pa.invoice_id, -sum(pa.amount)
    from public.payment_allocations pa
    join public.invoices i on i.id = pa.invoice_id
   where i.membership_id = p_membership_id
     and i.voided_at is null
     and i.period_start >= p_effective_date
     and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)
   group by pa.gym_id, pa.payment_id, pa.invoice_id
  having sum(pa.amount) <> 0;
  get diagnostics v_released = row_count;

  perform private.void_unpaid_invoices(p_membership_id, p_effective_date, null, 'Baja del plan');
  -- El saldo devuelto paga primero otra deuda del socio, como cualquier saldo a favor.
  if v_released > 0 then
    perform private.apply_member_credit(p_gym_id, v_ms.gym_member_id);
  end if;

  select p.name into v_name from public.gym_plans p where p.id = v_ms.plan_id;
  perform private.notify_member(
    p_gym_id, v_ms.gym_member_id, 'membership_cancelled.v1',
    jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = p_gym_id),
                       'plan_name', v_name, 'effective_date', p_effective_date),
    'membership_cancel:' || p_membership_id);

  perform private.audit('membership.cancel', p_gym_id, 'membership', p_membership_id, btrim(p_reason),
                        jsonb_build_object('credit_allocations_released', v_released));
end $$;

call private.apply_grants();
