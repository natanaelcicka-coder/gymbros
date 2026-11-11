-- T54 · report_summary tardaba ~410 ms con 5000 socios y 60.000 cuotas en Postgres real (meta: 300 ms).
-- Recorría invoice_balances cuatro veces y filtraba fechas con (x at time zone tz)::date, que no usa índices.
-- Ahora: una sola pasada por las cuotas y rangos [desde, hasta) en timestamptz sobre los índices (gym_id, fecha).
-- Mismo contrato y mismos resultados.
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
    ),
    'checkins', (
      select count(*)::int from public.checkins k
       where k.gym_id = p_gym_id and k.created_at >= v_start and k.created_at < v_end
    ),
    'active_members', private.gym_active_member_count(p_gym_id)
  );
end $$;

call private.apply_grants();
