-- =============================================================================
-- GymBrOS v1 · 0008 · Tareas programadas (las corre pg_cron como postgres)
-- Todas son idempotentes: correrlas dos veces el mismo día no duplica nada.
-- Un error en un gimnasio o socio no frena al resto: se cuenta y se sigue.
-- =============================================================================

create or replace function private.job_start(p_job text)
returns bigint language sql security definer set search_path = '' as $$
  insert into public.job_runs (job) values (p_job) returning id;
$$;

create or replace function private.job_finish(p_run bigint, p_processed integer, p_errors integer, p_detail text default null)
returns void language sql security definer set search_path = '' as $$
  update public.job_runs
     set finished_at = now(), ok = (p_errors = 0), processed = p_processed, errors = p_errors, detail = left(p_detail, 1000)
   where id = p_run;
$$;

-- Emite cuotas de todas las membresías activas (diario, 00:10 hora argentina)
create or replace function private.job_emit_invoices()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run    bigint := private.job_start('emit_invoices');
  v_id     uuid;
  v_n      integer := 0;
  v_err    integer := 0;
  v_last   text;
begin
  for v_id in
    select ms.id from public.memberships ms
    join public.gyms g on g.id = ms.gym_id and g.status = 'active'
    where ms.status = 'active'
  loop
    begin
      v_n := v_n + private.emit_invoices_for_membership(v_id);
    exception when others then
      v_err := v_err + 1;
      v_last := sqlerrm;
    end;
  end loop;
  perform private.job_finish(v_run, v_n, v_err, v_last);
end $$;

-- Recargo automático por mora (uno por cuota, según la configuración del gimnasio)
create or replace function private.job_apply_late_fees()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run bigint := private.job_start('apply_late_fees');
  v_n   integer;
begin
  insert into public.invoice_adjustments (gym_id, invoice_id, kind, amount, reason)
  select b.gym_id, b.invoice_id, 'late_fee',
         case s.late_fee_type when 'fixed' then s.late_fee_value
                              else round(b.amount * s.late_fee_value / 100, 2) end,
         'Recargo automático por mora'
  from public.invoice_balances b
  join public.gym_settings s on s.gym_id = b.gym_id
  join public.gyms g on g.id = b.gym_id and g.status = 'active'
  where b.status in ('open', 'partial')
    and s.late_fee_type <> 'none'
    and s.late_fee_value > 0
    and b.due_date + s.late_fee_after_days < (now() at time zone g.timezone)::date
    and (case s.late_fee_type when 'fixed' then s.late_fee_value
                              else round(b.amount * s.late_fee_value / 100, 2) end) > 0
  on conflict do nothing;
  get diagnostics v_n = row_count;
  perform private.job_finish(v_run, v_n, 0);
end $$;

-- Cierra las membresías cuya baja ya es efectiva
create or replace function private.job_end_memberships()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run bigint := private.job_start('end_memberships');
  v_n   integer;
begin
  update public.memberships ms
     set status = 'ended', ended_at = now()
    from public.gyms g
   where g.id = ms.gym_id
     and ms.status = 'active'
     and ms.cancel_effective_date is not null
     and ms.cancel_effective_date <= (now() at time zone g.timezone)::date;
  get diagnostics v_n = row_count;
  perform private.job_finish(v_run, v_n, 0);
end $$;

-- Recordatorios: "vence pronto" y "venció ayer" (diario, 09:00 hora argentina)
-- Sin montos en el payload del email: el detalle se ve dentro de la app.
create or replace function private.job_due_reminders()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run  bigint := private.job_start('due_reminders');
  r      record;
  v_n    integer := 0;
  v_err  integer := 0;
  v_last text;
begin
  for r in
    select b.invoice_id, b.gym_id, b.gym_member_id, b.due_date, g.name as gym_name,
           (now() at time zone g.timezone)::date as today, s.due_soon_days
    from public.invoice_balances b
    join public.gyms g on g.id = b.gym_id and g.status = 'active'
    join public.gym_settings s on s.gym_id = b.gym_id
    where b.status in ('open', 'partial')
      and (b.due_date = (now() at time zone g.timezone)::date + s.due_soon_days
        or b.due_date = (now() at time zone g.timezone)::date - 1)
  loop
    begin
      if r.due_date = r.today - 1 then
        perform private.notify_member(r.gym_id, r.gym_member_id, 'invoice_overdue.v1',
          jsonb_build_object('gym_name', r.gym_name, 'due_date', r.due_date),
          'overdue:' || r.invoice_id);
      else
        perform private.notify_member(r.gym_id, r.gym_member_id, 'invoice_due_soon.v1',
          jsonb_build_object('gym_name', r.gym_name, 'due_date', r.due_date),
          'due_soon:' || r.invoice_id);
      end if;
      v_n := v_n + 1;
    exception when others then
      v_err := v_err + 1;
      v_last := sqlerrm;
    end;
  end loop;
  perform private.job_finish(v_run, v_n, v_err, v_last);
end $$;

-- Foto diaria de uso por gimnasio (base del plan SaaS y de la Admin)
create or replace function private.job_usage_snapshots()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run bigint := private.job_start('usage_snapshots');
  v_n   integer;
begin
  insert into public.usage_snapshots (gym_id, snapshot_date, active_members, staff_count, branch_count, checkins_7d)
  select g.id,
         (now() at time zone g.timezone)::date,
         private.gym_active_member_count(g.id),
         (select count(*) from public.gym_staff s where s.gym_id = g.id and s.status = 'active'),
         (select count(*) from public.gym_branches b where b.gym_id = g.id and b.active),
         (select count(*) from public.checkins c where c.gym_id = g.id and c.created_at > now() - interval '7 days')
  from public.gyms g
  where g.status <> 'closed'
  on conflict (gym_id, snapshot_date) do update set
    active_members = excluded.active_members,
    staff_count    = excluded.staff_count,
    branch_count   = excluded.branch_count,
    checkins_7d    = excluded.checkins_7d;
  get diagnostics v_n = row_count;
  perform private.job_finish(v_run, v_n, 0);
end $$;

-- Resumen semanal al dueño (lunes 09:00 hora argentina). Es SU información.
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
        where b.gym_id = g.id and b.status in ('open', 'partial')
          and b.due_date < (now() at time zone g.timezone)::date) as members_overdue,
      (select count(*) from public.checkins c where c.gym_id = g.id and c.created_at > now() - interval '7 days') as checkins_7d
    from public.gyms g
    join public.gym_staff s on s.gym_id = g.id and s.role = 'owner' and s.status = 'active'
    where g.status = 'active'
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

-- Limpieza (diaria)
create or replace function private.job_cleanup()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run bigint := private.job_start('cleanup');
begin
  delete from public.checkin_tokens where expires_at < now() - interval '1 day';
  delete from public.rate_limits where window_start < now() - interval '2 days';
  delete from public.notification_deliveries where status in ('sent', 'skipped') and created_at < now() - interval '180 days';
  perform private.job_finish(v_run, 0, 0);
end $$;

call private.apply_grants();
