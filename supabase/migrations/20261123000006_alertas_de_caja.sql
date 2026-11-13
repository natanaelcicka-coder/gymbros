-- P4 · Alertas de caja: el dueño ve patrones para revisar (anulaciones repetidas de una misma persona,
-- descuentos grandes en una cuota y anulaciones tardías) y recibe un aviso en la app y en el celular.
-- No bloquea nada. Una alerta por (gimnasio, tipo, origen): sin actividad nueva no se repite.
-- Las anulaciones de cuotas no cuentan (invoices.voided_by nunca se llena); "corregido" = anulado.
-- La Admin nunca lee cash_alerts (guardia en 00_guardias).

-- 1. Catálogo: el label es el texto de "Próximamente" de Max. Nace fuera del beta (prelanzamiento,
-- decisión del dueño 13/11). Local: lo mismo en seed.sql.
insert into public.saas_features (code, label, sort_order, beta) values
  ('cash_alerts', 'Alertas de caja', 100, false);
insert into public.saas_plan_features (plan_code, feature, enabled)
select p.code, 'cash_alerts', p.code = 'max' from public.saas_plans p
on conflict (plan_code, feature) do update set enabled = excluded.enabled;

-- 2. Tablas.
create table public.gym_cash_alert_settings (
  gym_id           uuid primary key references public.gyms (id) on delete restrict,
  void_count       integer not null default 3  check (void_count between 2 and 50),
  void_days        integer not null default 7  check (void_days between 1 and 60),
  discount_percent integer not null default 30 check (discount_percent between 1 and 99),
  late_days        integer not null default 7  check (late_days between 1 and 365),
  updated_by       uuid references auth.users (id),
  updated_at       timestamptz not null default now()
);
create table public.cash_alerts (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms (id) on delete restrict,
  kind          text not null check (kind in ('voids_by_staff', 'big_discount', 'late_void')),
  staff_user_id uuid references auth.users (id),   -- quién hizo la acción
  source_id     uuid not null,                     -- payment_id (anulaciones) o invoice_id (descuento acumulado de la cuota)
  metric        integer not null,                  -- anulaciones / % de descuento acumulado / días de demora
  threshold     integer not null,
  window_days   integer,                           -- voids_by_staff: la ventana con la que se midió (el texto no cambia si el dueño la cambia)
  created_at    timestamptz not null default now(),
  unique (gym_id, kind, source_id)                 -- sin actividad nueva no se repite
);
create index cash_alerts_gym_time on public.cash_alerts (gym_id, created_at desc);
-- El job mira 8 días hacia atrás: sin estos índices recorrería las tablas enteras.
create index payment_voids_gym_time on public.payment_voids (gym_id, created_at);
create index invoice_adjustments_gym_time on public.invoice_adjustments (gym_id, created_at);
-- RLS: solo el dueño (los co-dueños llegan en Fase 3).
alter table public.gym_cash_alert_settings enable row level security;
alter table public.cash_alerts             enable row level security;
create policy gym_cash_alert_settings_select on public.gym_cash_alert_settings for select to authenticated
  using (private.has_gym_role(gym_id, array['owner']));
create policy cash_alerts_select on public.cash_alerts for select to authenticated
  using (private.has_gym_role(gym_id, array['owner']));

-- 3. Umbrales del dueño. Son cantidades y porcentajes, no montos: van en la auditoría.
create or replace function public.set_cash_alert_settings(
  p_gym_id uuid, p_void_count integer, p_void_days integer, p_discount_percent integer, p_late_days integer
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_feature(p_gym_id, 'cash_alerts');
  perform private.assert_gym_not_suspended(p_gym_id);
  if p_void_count is null or p_void_count not between 2 and 50 then
    perform private.fail('INVALID_INPUT', 'void_count');
  end if;
  if p_void_days is null or p_void_days not between 1 and 60 then
    perform private.fail('INVALID_INPUT', 'void_days');
  end if;
  if p_discount_percent is null or p_discount_percent not between 1 and 99 then
    perform private.fail('INVALID_INPUT', 'discount_percent');
  end if;
  if p_late_days is null or p_late_days not between 1 and 365 then
    perform private.fail('INVALID_INPUT', 'late_days');
  end if;

  insert into public.gym_cash_alert_settings
    (gym_id, void_count, void_days, discount_percent, late_days, updated_by, updated_at)
  values (p_gym_id, p_void_count, p_void_days, p_discount_percent, p_late_days, (select auth.uid()), now())
  on conflict (gym_id) do update
    set void_count = excluded.void_count, void_days = excluded.void_days,
        discount_percent = excluded.discount_percent, late_days = excluded.late_days,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform private.audit('cash_alert.settings', p_gym_id, 'gym', p_gym_id, null,
    jsonb_build_object('void_count', p_void_count, 'void_days', p_void_days,
                       'discount_percent', p_discount_percent, 'late_days', p_late_days));
end $$;

-- 4. Las alertas nuevas de un gimnasio. Devuelve cuántas creó (el unique descarta las repetidas).
-- atajo: mira 8 días hacia atrás (aguanta un día sin job); si el dueño cambia un umbral, puede marcar
-- casos de esos 8 días.
create or replace function private.cash_alerts_for(p_gym_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_set   record;
  v_tz    text;
  v_since timestamptz := now() - interval '8 days';
  v_n     integer;
  v_total integer := 0;
begin
  select coalesce(s.void_count, 3) as void_count, coalesce(s.void_days, 7) as void_days,
         coalesce(s.discount_percent, 30) as discount_percent, coalesce(s.late_days, 7) as late_days
    into v_set
    from (select 1) x
    left join public.gym_cash_alert_settings s on s.gym_id = p_gym_id;
  select g.timezone into v_tz from public.gyms g where g.id = p_gym_id;

  -- Anulaciones de una misma persona, contadas en la ventana que termina en cada anulación (no en la hora
  -- del job): así no se esquiva espaciándolas. El origen es su última anulación que cruza el umbral, así
  -- una nueva que vuelve a cruzarlo da otra alerta y sin nada nuevo el unique la descarta.
  insert into public.cash_alerts (gym_id, kind, staff_user_id, source_id, metric, threshold, window_days)
  select distinct on (v.voided_by)
         p_gym_id, 'voids_by_staff', v.voided_by, v.payment_id, x.n, v_set.void_count, v_set.void_days
    from public.payment_voids v
    cross join lateral (
      select count(*)::int as n from public.payment_voids w
       where w.gym_id = p_gym_id and w.voided_by = v.voided_by
         and w.created_at > v.created_at - make_interval(days => v_set.void_days) and w.created_at <= v.created_at
    ) x
   where v.gym_id = p_gym_id and v.created_at > v_since and x.n >= v_set.void_count
   order by v.voided_by, v.created_at desc, v.payment_id desc
  on conflict (gym_id, kind, source_id) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  -- Descuento acumulado por cuota. Una corrección negativa baja la cuota igual que un descuento:
  -- si no contara, la alerta se esquivaría eligiendo "corrección".
  -- El tope evita que una cuota rara (de $1 con correcciones enormes) desborde el int y frene las demás alertas.
  insert into public.cash_alerts (gym_id, kind, staff_user_id, source_id, metric, threshold)
  select p_gym_id, 'big_discount', x.last_by, x.invoice_id, least(floor(x.pct), 100000)::int, v_set.discount_percent
    from (
      select i.id as invoice_id,
             sum(-a.amount) * 100 / i.amount as pct,
             (array_agg(a.created_by order by a.created_at desc, a.id desc))[1] as last_by
        from public.invoices i
        join public.invoice_adjustments a on a.invoice_id = i.id and a.gym_id = i.gym_id
       where i.gym_id = p_gym_id and i.amount > 0
         and a.kind in ('discount', 'correction') and a.amount < 0
         and exists (select 1 from public.invoice_adjustments r
                      where r.gym_id = p_gym_id and r.invoice_id = i.id
                        and r.kind in ('discount', 'correction') and r.amount < 0 and r.created_at > v_since)
       group by i.id, i.amount
    ) x
   where x.pct > v_set.discount_percent
  on conflict (gym_id, kind, source_id) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  -- Anulación tardía, en días del gimnasio: "a los 7 días" no alerta y "a los 8" sí, sin depender de la hora.
  insert into public.cash_alerts (gym_id, kind, staff_user_id, source_id, metric, threshold)
  select p_gym_id, 'late_void', x.voided_by, x.payment_id, x.days, v_set.late_days
    from (
      select v.voided_by, v.payment_id,
             (v.created_at at time zone v_tz)::date - (p.created_at at time zone v_tz)::date as days
        from public.payment_voids v
        join public.payments p on p.id = v.payment_id and p.gym_id = v.gym_id
       where v.gym_id = p_gym_id and v.created_at > v_since
    ) x
   where x.days > v_set.late_days
  on conflict (gym_id, kind, source_id) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  return v_total;
end $$;

-- 5. Diario 10:00 ART. Un aviso por día y por dueño, solo en la app y el celular (sin email ni nombres).
-- Un gimnasio que falla se cuenta y no frena al resto; en el detalle no van montos ni el error.
create or replace function private.job_cash_alerts()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run    bigint := private.job_start('cash_alerts');
  g        record;
  v_owner  uuid;
  v_n      integer;
  v_alerts integer := 0;
  v_err    integer := 0;
  v_gyms   integer := 0;
begin
  for g in
    select x.id, x.name, x.slug from public.gyms x
     where x.status = 'active'
       and private.gym_write_block(x.id) is distinct from 'suspended'
       and private.gym_has_feature(x.id, 'cash_alerts')
  loop
    begin
      v_n := private.cash_alerts_for(g.id);
      if v_n > 0 then
        for v_owner in
          select s.user_id from public.gym_staff s
           where s.gym_id = g.id and s.role = 'owner' and s.status = 'active'
        loop
          perform private.notify_user(v_owner, g.id, 'cash_alert.v1',
            jsonb_build_object('gym_name', g.name, 'slug', g.slug),
            'cash_alert:' || g.id || ':' || private.gym_today(g.id) || ':' || v_owner,
            array['in_app', 'push']);
        end loop;
      end if;
      v_alerts := v_alerts + v_n;
      v_gyms := v_gyms + 1;
    exception when others then
      v_err := v_err + 1;
    end;
  end loop;
  perform private.job_finish(v_run, v_alerts, v_err, 'gimnasios=' || v_gyms);
end $$;

call private.apply_grants();
