-- P3 · Informe al dueño: email semanal (lunes) o mensual (día 1) con las cifras de Reportes, solo Max.
-- Reportes y el informe salen de la misma consulta (private.gym_report). Un envío por gimnasio, frecuencia
-- y período (unique + dedupe_key). El cuerpo lleva montos (decisión del dueño); el asunto, no.
-- La Admin nunca lee owner_report_runs ni gym_report (guardia en 00_guardias).

-- 1. Catálogo: el label es el mismo texto de "Próximamente" de Max, así la landing lo saca de ahí.
-- Nace fuera del beta (prelanzamiento, decisión del dueño 13/11). Local: lo mismo en seed.sql.
insert into public.saas_features (code, label, sort_order, beta) values
  ('owner_report', 'Informe periódico al dueño', 90, false);
insert into public.saas_plan_features (plan_code, feature, enabled)
select p.code, 'owner_report', p.code = 'max' from public.saas_plans p
on conflict (plan_code, feature) do update set enabled = excluded.enabled;

-- 2. Una sola consulta para Reportes y el informe.
-- Copia de 20261122000005 (public.report_summary): sin assert_gym_role ni validación de rango, y suma
-- overdue_rate (socios con plan vigente y cuotas vencidas sobre socios activos de hoy, x100, 1 decimal).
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
         coalesce(sum(b.balance) filter (where b.status in ('open', 'partial') and b.due_date < v_today), 0) as overdue,
         count(distinct b.gym_member_id) filter (where b.status in ('open', 'partial') and b.due_date < v_today
                                                   and m.status = 'active') as overdue_members,
         -- Para la tasa, el mismo conjunto que gym_active_member_count: quien ya terminó el plan y debe
         -- cuenta en "N socios" pero no en "% de los socios activos" (si no, pasa del 100 %).
         count(distinct b.gym_member_id) filter (where b.status in ('open', 'partial') and b.due_date < v_today
                                                   and exists (select 1 from public.memberships ms
                                                                where ms.gym_member_id = b.gym_member_id
                                                                  and ms.status = 'active')) as overdue_active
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

-- Copia de 20261122000005: el cuerpo pasa a private.gym_report (mismo contrato, suma overdue_rate).
create or replace function public.report_summary(p_gym_id uuid, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  if p_from is null or p_to is null then perform private.fail('INVALID_INPUT', 'range'); end if;
  if p_to < p_from or (p_to - p_from) > 366 then perform private.fail('INVALID_INPUT', 'range'); end if;
  return private.gym_report(p_gym_id, p_from, p_to);
end $$;

-- 3. Tablas. Sin fila en owner_report_settings vale 'weekly' (sale por defecto en Max).
create table public.owner_report_settings (
  gym_id     uuid primary key references public.gyms (id) on delete restrict,
  frequency  text not null default 'weekly' check (frequency in ('weekly', 'monthly', 'off')),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now()
);
create table public.owner_report_optouts (
  gym_id     uuid not null references public.gyms (id) on delete restrict,
  user_id    uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  primary key (gym_id, user_id)
);
-- Un envío por gimnasio, frecuencia y período: la restricción impide duplicados.
create table public.owner_report_runs (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null references public.gyms (id) on delete restrict,
  frequency    text not null check (frequency in ('weekly', 'monthly')),
  period_start date not null,
  period_end   date not null,
  figures      jsonb not null,   -- dinero del gimnasio: la Admin nunca lo lee
  created_at   timestamptz not null default now(),
  unique (gym_id, frequency, period_start)
);
alter table public.owner_report_settings enable row level security;
alter table public.owner_report_optouts  enable row level security;
alter table public.owner_report_runs     enable row level security;
create policy owner_report_settings_select on public.owner_report_settings for select to authenticated
  using (private.has_gym_role(gym_id, array['owner']));
create policy owner_report_optouts_select on public.owner_report_optouts for select to authenticated
  using (user_id = (select auth.uid()));
create policy owner_report_runs_select on public.owner_report_runs for select to authenticated
  using (private.has_gym_role(gym_id, array['owner']));

-- 4. RPCs del dueño.
create or replace function public.set_owner_report_frequency(p_gym_id uuid, p_frequency text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_feature(p_gym_id, 'owner_report');
  perform private.assert_gym_not_suspended(p_gym_id);
  if p_frequency is null or p_frequency not in ('weekly', 'monthly', 'off') then
    perform private.fail('INVALID_INPUT', 'frequency');
  end if;

  insert into public.owner_report_settings (gym_id, frequency, updated_by, updated_at)
  values (p_gym_id, p_frequency, (select auth.uid()), now())
  on conflict (gym_id) do update
    set frequency = excluded.frequency, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform private.audit('owner_report.settings', p_gym_id, 'gym', p_gym_id, null,
                        jsonb_build_object('frequency', p_frequency));
end $$;

-- Sin assert_feature: darse de baja tiene que poder hacerse aun después de bajar de plan.
create or replace function public.set_owner_report_subscription(p_gym_id uuid, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  if p_enabled is null then perform private.fail('INVALID_INPUT', 'enabled'); end if;

  if p_enabled then
    delete from public.owner_report_optouts o where o.gym_id = p_gym_id and o.user_id = v_uid;
  else
    insert into public.owner_report_optouts (gym_id, user_id) values (p_gym_id, v_uid)
    on conflict (gym_id, user_id) do nothing;
  end if;
  perform private.audit('owner_report.optout', p_gym_id, 'gym', p_gym_id, null,
                        jsonb_build_object('enabled', p_enabled));
end $$;

-- 5. El informe de un gimnasio para un día dado (el job pasa el día del gimnasio; el test, uno fijo).
-- Devuelve cuántas entregas encoló. 0 si no corresponde o si ya salió (reintento).
create or replace function private.owner_report_for(p_gym_id uuid, p_today date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_gym     public.gyms%rowtype;
  v_freq    text;
  v_from    date;
  v_to      date;
  v_pfrom   date;
  v_pto     date;
  v_cur     jsonb;
  v_range   jsonb;
  v_last    jsonb;
  v_prev    jsonb;
  v_changes jsonb;
  v_figures jsonb;
  v_run     uuid;
  v_owner   uuid;
  v_n       integer := 0;
begin
  select g.* into v_gym from public.gyms g where g.id = p_gym_id;
  if not found or v_gym.status <> 'active'
     or private.gym_write_block(p_gym_id) is not distinct from 'suspended'
     or not private.gym_has_feature(p_gym_id, 'owner_report') then
    return 0;
  end if;

  v_freq := coalesce((select r.frequency from public.owner_report_settings r where r.gym_id = p_gym_id), 'weekly');
  if v_freq = 'weekly' and extract(isodow from p_today) = 1 then
    v_from := p_today - 7;  v_to := p_today - 1;
    v_pfrom := p_today - 14; v_pto := p_today - 8;
  elsif v_freq = 'monthly' and extract(day from p_today) = 1 then
    v_from := (p_today - interval '1 month')::date;  v_to := p_today - 1;
    v_pfrom := (p_today - interval '2 months')::date; v_pto := v_from - 1;
  else
    return 0;
  end if;

  v_cur   := private.gym_report(p_gym_id, v_from, v_to);
  v_range := private.gym_report(p_gym_id, v_pfrom, v_pto);
  -- Lo que es foto de hoy se compara contra la foto del informe anterior (no se puede recalcular).
  select r.figures -> 'current' into v_last
    from public.owner_report_runs r
   where r.gym_id = p_gym_id and r.frequency = v_freq and r.period_start < v_from
   order by r.period_start desc limit 1;

  v_prev := jsonb_build_object(
    'collected', v_range -> 'collected',
    'new_members', v_range -> 'new_members',
    'ended_memberships', v_range -> 'ended_memberships',
    'checkins', v_range -> 'checkins',
    'pending_total', v_last -> 'pending_total',
    'overdue_total', v_last -> 'overdue_total',
    'overdue_rate', v_last -> 'overdue_rate',
    'active_members', v_last -> 'active_members');
  -- Variación en % entera, como texto; null si no hay dato anterior o era 0.
  select jsonb_object_agg(k, round(((v_cur ->> k)::numeric - (v_prev ->> k)::numeric) * 100.0
                                   / nullif((v_prev ->> k)::numeric, 0), 0)::text)
    into v_changes
    from jsonb_object_keys(v_prev) k;
  v_figures := jsonb_build_object('current', v_cur, 'previous', v_prev, 'change', v_changes);

  insert into public.owner_report_runs (gym_id, frequency, period_start, period_end, figures)
  values (p_gym_id, v_freq, v_from, v_to, v_figures)
  on conflict (gym_id, frequency, period_start) do nothing
  returning id into v_run;
  if v_run is null then return 0; end if;

  for v_owner in
    select s.user_id from public.gym_staff s
     where s.gym_id = p_gym_id and s.role = 'owner' and s.status = 'active'
       and not exists (select 1 from public.owner_report_optouts o where o.gym_id = p_gym_id and o.user_id = s.user_id)
  loop
    perform private.notify_user(v_owner, p_gym_id, 'owner_report.v1',
      jsonb_build_object('gym_name', v_gym.name, 'slug', v_gym.slug, 'frequency', v_freq,
                         'period_start', v_from, 'period_end', v_to, 'figures', v_figures),
      'owner_report:' || v_run || ':' || v_owner,
      array['email']);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Diario 09:00 ART. Un gimnasio que falla se cuenta y no frena al resto. En el detalle no van cifras.
create or replace function private.job_owner_reports()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run  bigint := private.job_start('owner_reports');
  v_id   uuid;
  v_sent integer := 0;
  v_err  integer := 0;
  v_gyms integer := 0;
begin
  for v_id in select g.id from public.gyms g where g.status = 'active' loop
    begin
      v_sent := v_sent + private.owner_report_for(v_id, private.gym_today(v_id));
      v_gyms := v_gyms + 1;
    exception when others then
      v_err := v_err + 1;
    end;
  end loop;
  perform private.job_finish(v_run, v_sent, v_err, 'gimnasios=' || v_gyms);
end $$;

-- 6. Copia de 20261110000008: solo suma al where que un Max con el informe prendido no recibe además
-- el resumen semanal viejo.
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
