-- Tercera auditoría (16/11) #14: la deuda vencida de Reportes, el Inicio, el informe al dueño y el
-- comparativo de la cadena deja afuera las fichas archivadas, igual que Morosos (list_debtors).

-- Copia de 20261125000002_arreglos_auditoria_3_dinero.sql: 'overdue' suma solo fichas activas, como ya hacía
-- 'overdue_members' (si no, el Inicio dice "Cuotas vencidas $ 40.000 · Nadie debe cuotas").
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
