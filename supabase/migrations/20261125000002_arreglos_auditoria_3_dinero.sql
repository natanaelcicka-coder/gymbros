-- Tercera auditoría · dinero: reintento de cobro con otros datos (#2), pausa con cuota paga (#3),
-- recargos en solo lectura (#12) y deuda vencida igual en Reportes, Morosos y el semáforo (#14).

-- #2 Copia de 20261110000007: si la clave ya existe con otro socio, monto o medio, falla en vez de
-- devolver el pago viejo como si fuera el nuevo.
create or replace function public.register_payment(
  p_gym_id uuid, p_gym_member_id uuid, p_amount numeric, p_method text, p_paid_at timestamptz,
  p_idempotency_key uuid, p_reference text default null, p_notes text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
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
  if char_length(p_reference) > 120 or char_length(p_notes) > 500 then
    perform private.fail('INVALID_INPUT', 'text_too_long');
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
    return v_prev.id;                          -- reintento: mismo resultado, sin duplicar
  end if;

  select currency into v_currency from public.gyms where id = p_gym_id;
  insert into public.payments (gym_id, gym_member_id, amount, currency, method, paid_at,
                               reference, notes, registered_by, idempotency_key)
  values (p_gym_id, p_gym_member_id, p_amount, v_currency, p_method, p_paid_at,
          nullif(btrim(p_reference), ''), nullif(btrim(p_notes), ''), (select auth.uid()), p_idempotency_key)
  returning id into v_id;

  perform private.apply_member_credit(p_gym_id, p_gym_member_id);
  -- Sin montos en la auditoría: la Admin no debe ver el dinero de los gimnasios
  perform private.audit('payment.register', p_gym_id, 'payment', v_id);
  return v_id;
end $$;

-- #3 Copia de 20261116000001: una cuota del rango pausado con pagos vivos frena la pausa; si no, el
-- socio paga un mes pausado (las imputaciones no se mueven). Primero se anula el pago y después se pausa.
create or replace function public.pause_membership(
  p_gym_id uuid, p_membership_id uuid, p_from date, p_until date
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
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
  -- Una pausa en curso no se pisa: se reanuda primero.
  if v_ms.paused_from is not null and v_ms.paused_from <= v_today and v_ms.paused_until > v_today then
    perform private.fail('ALREADY_EXISTS', 'pause');
  end if;
  -- El mismo rango y el mismo criterio de "tiene pagos" que private.void_unpaid_invoices.
  if exists (
    select 1 from public.invoices i
     where i.membership_id = p_membership_id
       and i.voided_at is null
       and i.period_start >= p_from and i.period_start < p_until
       and exists (
         select 1 from public.payment_allocations pa
          where pa.invoice_id = i.id
            and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id))
  ) then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  update public.memberships
     set paused_from = p_from, paused_until = p_until
   where id = p_membership_id;
  perform private.void_unpaid_invoices(p_membership_id, p_from, p_until, 'Pausa del plan');

  perform private.audit('membership.pause', p_gym_id, 'membership', p_membership_id);
end $$;

-- #12 Copia de 20261120000001: en solo lectura no se pueden cargar pagos, así que tampoco se suman
-- recargos. El bloqueo se calcula una vez por gimnasio (materialized), no por cuota.
create or replace function private.job_apply_late_fees()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run bigint := private.job_start('apply_late_fees');
  v_n   integer;
begin
  with writable_gyms as materialized (
    select g.id, (now() at time zone g.timezone)::date as today
      from public.gyms g
     where g.status = 'active' and private.gym_write_block(g.id) is null
  )
  insert into public.invoice_adjustments (gym_id, invoice_id, kind, amount, reason)
  select b.gym_id, b.invoice_id, 'late_fee',
         case s.late_fee_type when 'fixed' then s.late_fee_value
                              else round(b.amount * s.late_fee_value / 100, 2) end,
         'Recargo automático por mora'
  from public.invoice_balances b
  join public.gym_settings s on s.gym_id = b.gym_id
  join writable_gyms g on g.id = b.gym_id
  where b.status in ('open', 'partial')
    and s.late_fee_type <> 'none'
    and s.late_fee_value > 0
    and b.due_date + s.late_fee_after_days < g.today
    and (case s.late_fee_type when 'fixed' then s.late_fee_value
                              else round(b.amount * s.late_fee_value / 100, 2) end) > 0
    and not exists (
      select 1 from public.memberships ms
       where ms.id = b.membership_id
         and ms.cancel_effective_date is not null and b.period_start >= ms.cancel_effective_date)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  perform private.job_finish(v_run, v_n, 0);
end $$;

-- #14 Copia de 20261110000007: la cuota de un período posterior a la baja (viva por un pago parcial)
-- no es mora, igual que en list_debtors. Misma firma: la usan el kiosco, el carnet y la búsqueda.
create or replace function private.member_access_status(p_gym_member_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_gym       uuid;
  v_today     date;
  v_grace     integer;
  v_soon      integer;
  v_active    boolean;
  v_oldest    date;
begin
  select m.gym_id, private.gym_today(m.gym_id), s.grace_days, s.due_soon_days
    into v_gym, v_today, v_grace, v_soon
  from public.gym_members m
  join public.gym_settings s on s.gym_id = m.gym_id
  where m.id = p_gym_member_id;

  if v_gym is null then
    return 'red';
  end if;

  select exists (
    select 1 from public.memberships ms
    where ms.gym_member_id = p_gym_member_id and ms.status = 'active'
      and (ms.cancel_effective_date is null or ms.cancel_effective_date > v_today)
      and not (ms.paused_from is not null and v_today >= ms.paused_from and v_today < ms.paused_until)
  ) into v_active;

  if not v_active then
    return 'red';
  end if;

  select min(b.due_date) into v_oldest
  from public.invoice_balances b
  where b.gym_member_id = p_gym_member_id and b.status in ('open', 'partial')
    and not exists (
      select 1 from public.memberships ms
       where ms.id = b.membership_id
         and ms.cancel_effective_date is not null and b.period_start >= ms.cancel_effective_date);

  if v_oldest is null then
    return 'green';
  elsif v_oldest + v_grace < v_today then
    return 'red';
  elsif v_oldest <= v_today + v_soon then
    return 'yellow';
  end if;
  return 'green';
end $$;

-- #14 Copia de 20261123000004: "Deuda vencida" y "socios con deuda" usan la misma regla que list_debtors
-- (Reportes, el informe al dueño y la proyección salen de acá; mismo contrato).
create or replace function private.gym_report(p_gym_id uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz     text;
  v_today  date;
  v_start  timestamptz;
  v_end    timestamptz;
  v_inv    record;
  v_active integer;
begin
  select g.timezone into v_tz from public.gyms g where g.id = p_gym_id;
  v_today := private.gym_today(p_gym_id);
  -- Medianoche del gimnasio al empezar p_from y al terminar p_to.
  v_start := p_from::timestamp at time zone v_tz;
  v_end   := (p_to + 1)::timestamp at time zone v_tz;
  v_active := private.gym_active_member_count(p_gym_id);

  select coalesce(sum(b.amount + b.adjustments) filter (where b.status <> 'void' and b.period_start between p_from and p_to), 0) as invoiced,
         coalesce(sum(b.balance) filter (where b.status in ('open', 'partial')), 0) as pending,
         coalesce(sum(b.balance) filter (where b.status in ('open', 'partial') and b.due_date < v_today
                                           and (bm.cancel_effective_date is null or b.period_start < bm.cancel_effective_date)), 0) as overdue,
         count(distinct b.gym_member_id) filter (where b.status in ('open', 'partial') and b.due_date < v_today
                                                   and (bm.cancel_effective_date is null or b.period_start < bm.cancel_effective_date)
                                                   and m.status = 'active') as overdue_members,
         -- Para la tasa, el mismo conjunto que gym_active_member_count: quien ya terminó el plan y debe
         -- cuenta en "N socios" pero no en "% de los socios activos" (si no, pasa del 100 %).
         count(distinct b.gym_member_id) filter (where b.status in ('open', 'partial') and b.due_date < v_today
                                                   and (bm.cancel_effective_date is null or b.period_start < bm.cancel_effective_date)
                                                   and exists (select 1 from public.memberships ms
                                                                where ms.gym_member_id = b.gym_member_id
                                                                  and ms.status = 'active')) as overdue_active
    into v_inv
    from public.invoice_balances b
    join public.gym_members m on m.id = b.gym_member_id
    -- La cuota de un período posterior a una baja no es deuda vencida: misma regla que list_debtors.
    left join public.memberships bm on bm.id = b.membership_id
   where b.gym_id = p_gym_id;

  return jsonb_build_object(
    'collected', (
      select coalesce(sum(p.amount), 0)::numeric(12,2)::text
        from public.payments p
       where p.gym_id = p_gym_id and p.paid_at >= v_start and p.paid_at < v_end
         and not exists (select 1 from public.payment_voids v where v.payment_id = p.id)
    ),
    'collected_by_method', (
      select coalesce(jsonb_object_agg(x.method, x.total), '{}'::jsonb)
        from (
          select p.method, sum(p.amount)::numeric(12,2)::text as total
            from public.payments p
           where p.gym_id = p_gym_id and p.paid_at >= v_start and p.paid_at < v_end
             and not exists (select 1 from public.payment_voids v where v.payment_id = p.id)
           group by p.method
        ) x
    ),
    'invoiced', v_inv.invoiced::numeric(12,2)::text,
    'pending_total', v_inv.pending::numeric(12,2)::text,
    'overdue_total', v_inv.overdue::numeric(12,2)::text,
    'overdue_members', v_inv.overdue_members::int,
    'overdue_rate', case when v_active = 0 then null else round(v_inv.overdue_active * 100.0 / v_active, 1)::text end,
    'new_members', (
      select count(*)::int from public.gym_members m
       where m.gym_id = p_gym_id and m.created_at >= v_start and m.created_at < v_end
    ),
    'ended_memberships', (
      select count(*)::int from public.memberships ms
       where ms.gym_id = p_gym_id and ms.status = 'ended' and ms.ended_at >= v_start and ms.ended_at < v_end
         and ms.cancel_reason is distinct from 'Cambio de plan'
    ),
    'checkins', (
      select count(*)::int from public.checkins k
       where k.gym_id = p_gym_id and k.created_at >= v_start and k.created_at < v_end
    ),
    'active_members', v_active
  );
end $$;

call private.apply_grants();
