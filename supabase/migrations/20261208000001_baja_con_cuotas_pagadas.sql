-- Auditoría 3, #1: dar de baja un plan dejaba viva la cuota posterior a la baja que ya tenía pagos (aunque
-- fuera una parte). Esa cuota quedaba abierta para siempre y los pagos del plan nuevo se imputaban
-- primero ahí. Ahora la baja se frena, como ya hacen la pausa y el pase libre.

-- Copia de 20261122000005_mover_socios_de_plan.sql: una cuota desde la fecha de baja con pagos vivos
-- frena la baja con INVOICE_HAS_PAYMENTS.
create or replace function public.cancel_membership(
  p_gym_id uuid, p_membership_id uuid, p_effective_date date, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
  v_name  text;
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
  -- El mismo rango y el mismo criterio de "tiene pagos" que private.void_unpaid_invoices: esa cuota no se
  -- anularía y quedaría abierta para siempre. Se elige una baja posterior a ese período o se anula el pago.
  if exists (
    select 1 from public.invoices i
     where i.membership_id = p_membership_id
       and i.voided_at is null
       and i.period_start >= p_effective_date
       and exists (
         select 1 from public.payment_allocations pa
          where pa.invoice_id = i.id
            and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id))
  ) then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  -- Las cuotas del período en curso quedan; las de períodos posteriores a la baja (sin pagos) se anulan.
  update public.memberships
     set cancel_effective_date = p_effective_date,
         cancel_reason = btrim(p_reason),
         cancelled_by = (select auth.uid()),
         status = case when p_effective_date <= v_today then 'ended' else status end,
         ended_at = case when p_effective_date <= v_today then now() else ended_at end
   where id = p_membership_id;
  perform private.void_unpaid_invoices(p_membership_id, p_effective_date, null, 'Baja del plan');

  select p.name into v_name from public.gym_plans p where p.id = v_ms.plan_id;
  perform private.notify_member(
    p_gym_id, v_ms.gym_member_id, 'membership_cancelled.v1',
    jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = p_gym_id),
                       'plan_name', v_name, 'effective_date', p_effective_date),
    'membership_cancel:' || p_membership_id);

  perform private.audit('membership.cancel', p_gym_id, 'membership', p_membership_id, btrim(p_reason));
end $$;

call private.apply_grants();
