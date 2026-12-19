-- El límite de cada cobro no sirve para la suma anual de todo el gimnasio.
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
         -- Lo que falta cobrar no cuenta fichas archivadas: esa deuda se sigue viendo en la ficha.
         coalesce(sum(b.balance) filter (where b.status in ('open', 'partial') and m.status = 'active'), 0) as pending,
         coalesce(sum(b.balance) filter (where b.status in ('open', 'partial') and b.due_date < v_today
                                           and (bm.cancel_effective_date is null or b.period_start < bm.cancel_effective_date)
                                           and m.status = 'active'), 0) as overdue,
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
      select coalesce(sum(p.amount), 0)::numeric(20,2)::text
        from public.payments p
       where p.gym_id = p_gym_id and p.paid_at >= v_start and p.paid_at < v_end
         and not exists (select 1 from public.payment_voids v where v.payment_id = p.id)
    ),
    'collected_by_method', (
      select coalesce(jsonb_object_agg(x.method, x.total), '{}'::jsonb)
        from (
          select p.method, sum(p.amount)::numeric(20,2)::text as total
            from public.payments p
           where p.gym_id = p_gym_id and p.paid_at >= v_start and p.paid_at < v_end
             and not exists (select 1 from public.payment_voids v where v.payment_id = p.id)
           group by p.method
        ) x
    ),
    'invoiced', v_inv.invoiced::numeric(20,2)::text,
    'pending_total', v_inv.pending::numeric(20,2)::text,
    'overdue_total', v_inv.overdue::numeric(20,2)::text,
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

-- El panel necesita cinco nombres. Morosos sigue pidiendo la lista completa.
drop function public.list_debtors(uuid);
create or replace function public.list_debtors(p_gym_id uuid, p_limit integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date;
  v_total numeric(20,2);
  v_count integer;
  v_items jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  if p_limit is not null and p_limit not between 1 and 100 then perform private.fail('INVALID_INPUT', 'limit'); end if;
  v_today := private.gym_today(p_gym_id);

  with overdue as (
    select m.id,
           m.display_name,
           m.phone_hint,
           (m.user_id is not null) as linked,
           sum(b.balance)::numeric(20,2) as overdue_total,
           min(b.due_date)                 as oldest_due_date
      from public.invoice_balances b
      join public.gym_members m on m.id = b.gym_member_id and m.gym_id = b.gym_id
     where b.gym_id = p_gym_id
       and b.status in ('open', 'partial')
       and b.due_date < v_today
       and m.status = 'active'
       and not exists (
         select 1 from public.memberships ms
          where ms.id = b.membership_id
            and ms.cancel_effective_date is not null and b.period_start >= ms.cancel_effective_date)
     group by m.id, m.display_name, m.phone_hint, m.user_id
  ), ranked as (
    select *, row_number() over (order by oldest_due_date, display_name, id) as pos from overdue
  )
  select coalesce(sum(overdue_total), 0)::numeric(20,2),
         count(*)::int,
         coalesce(
           jsonb_agg(
             jsonb_build_object(
               'gym_member_id', id,
               'display_name', display_name,
               'phone_hint', phone_hint,
               'linked', linked,
               'overdue_total', overdue_total::text,
               'oldest_due_date', oldest_due_date,
               'days_overdue', v_today - oldest_due_date
             )
             order by pos
           ) filter (where p_limit is null or pos <= p_limit),
           '[]'::jsonb
         )
    into v_total, v_count, v_items
    from ranked;

  -- El total va en la base para que la pantalla no sume plata en JS.
  return jsonb_build_object('overdue_total', v_total::text, 'members', v_count, 'items', v_items);
end $$;

-- El mes actual ya está en report_summary. Los cinco anteriores solo necesitan el total cobrado.
create function public.previous_month_collections(p_gym_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_month date;
  v_tz text;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  select g.timezone, date_trunc('month', now() at time zone g.timezone)::date
    into v_tz, v_month from public.gyms g where g.id = p_gym_id;
  return (
    select coalesce(jsonb_object_agg(t.month_start, t.total), '{}'::jsonb)
    from (
      select date_trunc('month', p.paid_at at time zone v_tz)::date as month_start,
             sum(p.amount)::text as total
        from public.payments p
       where p.gym_id = p_gym_id
         and p.paid_at >= ((v_month - interval '5 months') at time zone v_tz)
         and p.paid_at < (v_month::timestamp at time zone v_tz)
         and not exists (select 1 from public.payment_voids v where v.payment_id = p.id)
       group by 1
    ) t
  );
end $$;

call private.apply_grants();
