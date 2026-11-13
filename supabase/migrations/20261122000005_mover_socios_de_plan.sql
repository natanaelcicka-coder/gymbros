-- Pasar los socios de un plan a otro plan del gimnasio. Rige desde la próxima cuota de cada socio:
-- las cuotas ya emitidas y los pagos no se tocan (sin prorrateo). Cada socio termina con el plan viejo
-- el período que ya tiene emitido y sigue con el nuevo desde el día siguiente a esa cobertura.
create or replace function public.move_plan_members(p_gym_id uuid, p_from_plan_id uuid, p_to_plan_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  v_today   date;
  v_from    public.gym_plans%rowtype;
  v_to      public.gym_plans%rowtype;
  v_gym     text;
  v_id      uuid;
  ms        public.memberships%rowtype;
  v_eff     date;
  v_anchor  date;
  v_first   date;
  v_end_now boolean;
  v_new     uuid;
  v_amount  numeric(12,2);
  v_moved   integer := 0;
  v_paused  integer := 0;
  v_cancel  integer := 0;
  v_dup     integer := 0;
  v_min     date;
  v_max     date;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  if p_from_plan_id is null then perform private.fail('INVALID_INPUT', 'from_plan'); end if;
  if p_to_plan_id is null then perform private.fail('INVALID_INPUT', 'to_plan'); end if;
  if p_from_plan_id = p_to_plan_id then perform private.fail('SAME_PLAN'); end if;
  perform private.rate_limit('move_plan_members:' || v_uid, 20, 3600);

  -- Mismo candado que create_membership: las altas y bajas de planes de este gimnasio esperan.
  perform 1 from public.gyms where id = p_gym_id for update;
  select * into v_from from public.gym_plans where id = p_from_plan_id and gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND', 'from_plan'); end if;
  select * into v_to from public.gym_plans where id = p_to_plan_id and gym_id = p_gym_id and active;
  if not found then perform private.fail('NOT_FOUND', 'to_plan'); end if;

  v_today := private.gym_today(p_gym_id);
  select g.name into v_gym from public.gyms g where g.id = p_gym_id;

  for v_id in
    select m.id from public.memberships m
     where m.gym_id = p_gym_id and m.plan_id = p_from_plan_id and m.status = 'active'
     order by m.id
  loop
    -- Mismo orden de bloqueo que el cobro y la baja: primero la ficha del socio, después la membresía.
    perform 1 from public.gym_members gm
     where gm.id = (select m.gym_member_id from public.memberships m where m.id = v_id) for update;
    select * into ms from public.memberships m where m.id = v_id and m.status = 'active' for update;
    continue when not found;

    if ms.paused_from is not null and ms.paused_until > v_today then
      v_paused := v_paused + 1;
      continue;
    end if;
    if ms.cancel_effective_date is not null then
      v_cancel := v_cancel + 1;
      continue;
    end if;
    if exists (select 1 from public.memberships m
                where m.gym_member_id = ms.gym_member_id and m.plan_id = p_to_plan_id and m.status = 'active') then
      v_dup := v_dup + 1;
      continue;
    end if;

    -- Fin de la cobertura emitida: el inicio del primer período sin cuota, el mismo cálculo con el que
    -- emit_invoices_for_membership sigue emitiendo. Sin cuotas emitidas, la nueva arranca en la misma fecha de alta.
    v_eff := case when ms.periods_emitted = 0 then ms.start_date
                  else private.period_start(ms.anchor_date, v_from.period_unit, v_from.period_count, ms.periods_emitted)
             end;

    -- Ancla del plan nuevo, como en create_membership. Con día fijo cae antes de v_eff, y esos días ya los
    -- cobró el plan viejo: la primera cuota nueva va el próximo día fijo y el tramo del medio no se cobra
    -- dos veces (sin prorrateo, queda sin cargo). Sin cuotas emitidas no hubo cobro y queda como un alta.
    v_anchor := private.membership_anchor(v_eff, v_to.billing_anchor, v_to.fixed_day);
    if ms.periods_emitted > 0 and v_anchor < v_eff then
      v_anchor := (v_anchor + interval '1 month')::date;
    end if;
    v_first := greatest(v_anchor, v_eff);

    -- Precio del plan nuevo para la primera cuota: el mismo que va a tomar emit_invoices_for_membership.
    select pp.amount into v_amount from public.gym_plan_prices pp
     where pp.plan_id = p_to_plan_id and pp.valid_from <= v_first
     order by pp.valid_from desc limit 1;
    if not found then perform private.fail('NO_PRICE', p_to_plan_id::text); end if;

    -- La vieja: misma baja que cancel_membership con esa fecha. No hay cuotas desde esa fecha (son las que
    -- todavía no se emitieron), así que no se anula nada. Sin cuotas emitidas se cierra ya: con día fijo,
    -- seguir activa le emitiría el período del ancla, que empieza antes de la fecha de alta.
    v_end_now := ms.periods_emitted = 0 or v_eff <= v_today;
    update public.memberships
       set cancel_effective_date = v_eff,
           cancel_reason = 'Cambio de plan',
           cancelled_by = v_uid,
           status = case when v_end_now then 'ended' else status end,
           ended_at = case when v_end_now then now() else ended_at end
     where id = ms.id;

    -- La nueva: misma alta que create_membership (ancla según el plan nuevo y emisión inmediata si ya toca).
    -- El límite de socios no cambia: es el mismo socio activo.
    insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date, created_by)
    values (p_gym_id, ms.gym_member_id, p_to_plan_id, v_eff, v_anchor, v_uid)
    returning id into v_new;
    perform private.emit_invoices_for_membership(v_new);

    perform private.notify_member(
      p_gym_id, ms.gym_member_id, 'plan_changed.v1',
      jsonb_build_object('gym_name', v_gym, 'plan_name', v_to.name, 'amount', v_amount::text,
                         'effective_from', to_char(v_first, 'DD/MM')),
      'plan_changed:' || v_new);

    v_moved := v_moved + 1;
    v_min := least(v_min, v_eff);
    v_max := greatest(v_max, v_eff);
  end loop;

  perform private.audit('plan.move_members', p_gym_id, 'gym_plan', p_from_plan_id, null,
                        jsonb_build_object('to_plan_id', p_to_plan_id, 'moved', v_moved, 'skipped_paused', v_paused,
                                           'skipped_cancelling', v_cancel, 'skipped_duplicate', v_dup));

  return jsonb_build_object('moved', v_moved, 'skipped_paused', v_paused, 'skipped_cancelling', v_cancel,
                            'skipped_duplicate', v_dup, 'effective_from_min', v_min, 'effective_from_max', v_max);
end $$;


-- Copia de 20261122000001: una baja ya programada (por ejemplo, la del cambio de plan) no se corre para después.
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

  -- Las cuotas pagadas o del período en curso quedan; las de períodos posteriores a la baja sin pagos se anulan.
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

-- Copia de 20261115000001: pasar socios de plan no cuenta como baja.
create or replace function public.report_summary(p_gym_id uuid, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_tz    text;
  v_today date;
  v_start timestamptz;
  v_end   timestamptz;
  v_inv   record;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  if p_from is null or p_to is null then perform private.fail('INVALID_INPUT', 'range'); end if;
  if p_to < p_from or (p_to - p_from) > 366 then perform private.fail('INVALID_INPUT', 'range'); end if;

  select g.timezone into v_tz from public.gyms g where g.id = p_gym_id;
  v_today := private.gym_today(p_gym_id);
  -- Medianoche del gimnasio al empezar p_from y al terminar p_to.
  v_start := p_from::timestamp at time zone v_tz;
  v_end   := (p_to + 1)::timestamp at time zone v_tz;

  select coalesce(sum(b.amount + b.adjustments) filter (where b.status <> 'void' and b.period_start between p_from and p_to), 0) as invoiced,
         coalesce(sum(b.balance) filter (where b.status in ('open', 'partial')), 0) as pending,
         coalesce(sum(b.balance) filter (where b.status in ('open', 'partial') and b.due_date < v_today), 0) as overdue,
         count(distinct b.gym_member_id) filter (where b.status in ('open', 'partial') and b.due_date < v_today
                                                   and m.status = 'active') as overdue_members
    into v_inv
    from public.invoice_balances b
    join public.gym_members m on m.id = b.gym_member_id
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
    'active_members', private.gym_active_member_count(p_gym_id)
  );
end $$;

-- Copia de 20261116000001: el aumento no avisa a quien ya no va a pagar con ese precio (se va antes o se
-- pasó de plan: el plan viejo ya no le emite nada).
create or replace function public.schedule_price_increase(
  p_gym_id uuid, p_plan_ids uuid[], p_percent numeric, p_valid_from date,
  p_round_to numeric default 1, p_notify boolean default true
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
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
  perform private.assert_price_date(p_gym_id, p_valid_from);
  p_round_to := coalesce(p_round_to, 1); -- con null explícito la cuenta de abajo daba null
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
           and (ms.cancel_effective_date is null
                or (ms.cancel_effective_date > p_valid_from and ms.cancel_reason is distinct from 'Cambio de plan'))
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

call private.apply_grants();
