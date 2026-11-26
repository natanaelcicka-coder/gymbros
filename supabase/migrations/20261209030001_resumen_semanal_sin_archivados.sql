-- Cuarta auditoría (25/11) B24: el resumen semanal contaba como morosos a las fichas archivadas y a las
-- cuotas posteriores a una baja, que Morosos (list_debtors) y Reportes ya no cuentan.

-- Copia de 20261123000004_informe_al_dueno.sql: solo cambia members_overdue, con la regla de list_debtors.
create or replace function private.job_weekly_owner_summary()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run  bigint := private.job_start('weekly_owner_summary');
  r      record;
  v_n    integer := 0;
  v_week text := to_char(now(), 'IYYY-IW');
begin
  for r in
    select g.id as gym_id, g.name as gym_name, s.user_id,
      (select coalesce(sum(p.amount), 0) from public.payments p
        where p.gym_id = g.id and p.paid_at > now() - interval '7 days'
          and not exists (select 1 from public.payment_voids v where v.payment_id = p.id)) as collected_7d,
      (select count(*) from public.gym_members m where m.gym_id = g.id and m.created_at > now() - interval '7 days') as new_members_7d,
      (select count(distinct b.gym_member_id) from public.invoice_balances b
        join public.gym_members m on m.id = b.gym_member_id and m.gym_id = b.gym_id
        where b.gym_id = g.id and b.status in ('open', 'partial')
          and b.due_date < (now() at time zone g.timezone)::date
          and m.status = 'active'
          and not exists (
            select 1 from public.memberships ms
             where ms.id = b.membership_id
               and ms.cancel_effective_date is not null and b.period_start >= ms.cancel_effective_date)) as members_overdue,
      (select count(*) from public.checkins c where c.gym_id = g.id and c.created_at > now() - interval '7 days') as checkins_7d
    from public.gyms g
    join public.gym_staff s on s.gym_id = g.id and s.role = 'owner' and s.status = 'active'
    where g.status = 'active'
      and not (private.gym_has_feature(g.id, 'owner_report')
               and coalesce((select ors.frequency from public.owner_report_settings ors where ors.gym_id = g.id), 'weekly') <> 'off')
  loop
    perform private.notify_user(r.user_id, r.gym_id, 'owner_weekly_summary.v1',
      jsonb_build_object('gym_name', r.gym_name, 'collected_7d', r.collected_7d,
                         'new_members_7d', r.new_members_7d, 'members_overdue', r.members_overdue,
                         'checkins_7d', r.checkins_7d),
      'weekly:' || r.gym_id || ':' || v_week || ':' || r.user_id,
      array['email']);
    v_n := v_n + 1;
  end loop;
  perform private.job_finish(v_run, v_n, 0);
end $$;

call private.apply_grants();
