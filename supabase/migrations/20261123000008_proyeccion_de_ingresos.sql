-- P5 · Proyección de ingresos: en Reportes (y en el informe semanal) cobrado hasta hoy, pendiente de las
-- cuotas ya emitidas y una estimación a fin de mes como rango. El rango sale solo con 3 meses cerrados.
-- Mismas fórmulas que Reportes (invoiced / collected de private.gym_report). La Admin nunca la lee
-- (guardia en 00_guardias).

-- 1. Catálogo: el label es el texto de "Próximamente" de Max. Nace fuera del beta (prelanzamiento,
-- decisión del dueño 13/11). Local: lo mismo en seed.sql.
insert into public.saas_features (code, label, sort_order, beta) values
  ('revenue_projection', 'Proyección de ingresos', 110, false);
insert into public.saas_plan_features (plan_code, feature, enabled)
select p.code, 'revenue_projection', p.code = 'max' from public.saas_plans p
on conflict (plan_code, feature) do update set enabled = excluded.enabled;

-- 2. La cuenta, con un día fijo (el test lo pasa; la RPC y el informe, el día del gimnasio).
-- Para cada uno de los 3 meses cerrados: qué parte de lo pendiente "a esta misma altura del mes" se cobró
-- después. Rango = cobrado + pendiente × la peor y la mejor de esas tasas. Todo en numeric.
create or replace function private.revenue_projection_core(p_gym_id uuid, p_today date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz        text;
  v_d         integer := extract(day from p_today)::int;
  v_s         date;
  v_e         date;
  v_cut       date;
  v_inv       numeric;
  v_before    numeric;
  v_after     numeric;
  v_invoiced  numeric;
  v_collected numeric;
  v_pending   numeric;
  v_rates     numeric[] := '{}';
  v_hist      integer := 0;
  v_min       numeric;
  v_max       numeric;
begin
  select g.timezone into v_tz from public.gyms g where g.id = p_gym_id;

  -- k = 3..1 son los meses cerrados (del más viejo al más nuevo); k = 0, el mes actual.
  for k in reverse 3..0 loop
    v_s   := (date_trunc('month', p_today::timestamp) - make_interval(months => k))::date;
    v_e   := (v_s + interval '1 month')::date;
    v_cut := least(v_s + v_d, v_e);  -- inicio del día siguiente a "esta misma altura del mes"

    -- Emitido: la misma fórmula que 'invoiced' de private.gym_report.
    select coalesce(sum(b.amount + b.adjustments), 0) into v_inv
      from public.invoice_balances b
     where b.gym_id = p_gym_id and b.status <> 'void' and b.period_start >= v_s and b.period_start < v_e;
    -- Cobrado antes y después del corte: la misma fórmula que 'collected' (sin anulados), en una pasada.
    select coalesce(sum(p.amount) filter (where p.paid_at < v_cut::timestamp at time zone v_tz), 0),
           coalesce(sum(p.amount) filter (where p.paid_at >= v_cut::timestamp at time zone v_tz), 0)
      into v_before, v_after
      from public.payments p
     where p.gym_id = p_gym_id
       and p.paid_at >= v_s::timestamp at time zone v_tz and p.paid_at < v_e::timestamp at time zone v_tz
       and not exists (select 1 from public.payment_voids v where v.payment_id = p.id);

    if k = 0 then
      v_invoiced := v_inv;
      v_collected := v_before;
    elsif v_inv > 0 then
      v_hist := v_hist + 1;
      -- Recortada a [0, 1]; si a esa altura no quedaba nada pendiente, vale 1.
      v_rates := v_rates || case when v_inv - v_before <= 0 then 1::numeric
                                 else least(1, greatest(0, v_after / (v_inv - v_before))) end;
    end if;
  end loop;

  v_pending := greatest(v_invoiced - v_collected, 0);
  if v_hist = 3 then
    v_min := round(v_collected + v_pending * (select min(r) from unnest(v_rates) r), 2);
    v_max := round(v_collected + v_pending * (select max(r) from unnest(v_rates) r), 2);
  end if;

  return jsonb_build_object(
    'month_start', date_trunc('month', p_today::timestamp)::date,
    'today', p_today,
    'invoiced', v_invoiced::numeric(12,2)::text,
    'collected', v_collected::numeric(12,2)::text,
    'pending', v_pending::numeric(12,2)::text,
    'history_months', v_hist,
    'rates_percent', (select coalesce(jsonb_agg(round(u.r * 100)::int order by u.o), '[]'::jsonb)
                        from unnest(v_rates) with ordinality u(r, o)),
    'min', v_min::numeric(12,2)::text,
    'max', v_max::numeric(12,2)::text,
    'imported_recently', exists (
      select 1 from public.member_imports mi
       where mi.gym_id = p_gym_id
         and mi.created_at >= (p_today - interval '4 months')::timestamp at time zone v_tz)
  );
end $$;

-- 3. Lo que pregunta Reportes: solo el dueño, con la función.
create or replace function public.revenue_projection(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_feature(p_gym_id, 'revenue_projection');
  return private.revenue_projection_core(p_gym_id, private.gym_today(p_gym_id));
end $$;

-- 4. Copia de 20261123000004 (private.owner_report_for): solo suma 'projection' al payload del informe
-- semanal si el gimnasio tiene revenue_projection.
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
  v_proj    jsonb;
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

  -- Solo el semanal: el mensual sale el día 1, con el mes recién cerrado.
  if v_freq = 'weekly' and private.gym_has_feature(p_gym_id, 'revenue_projection') then
    v_proj := private.revenue_projection_core(p_gym_id, p_today);
  end if;

  for v_owner in
    select s.user_id from public.gym_staff s
     where s.gym_id = p_gym_id and s.role = 'owner' and s.status = 'active'
       and not exists (select 1 from public.owner_report_optouts o where o.gym_id = p_gym_id and o.user_id = s.user_id)
  loop
    perform private.notify_user(v_owner, p_gym_id, 'owner_report.v1',
      jsonb_build_object('gym_name', v_gym.name, 'slug', v_gym.slug, 'frequency', v_freq,
                         'period_start', v_from, 'period_end', v_to, 'figures', v_figures)
      || case when v_proj is null then '{}'::jsonb else jsonb_build_object('projection', v_proj) end,
      'owner_report:' || v_run || ':' || v_owner,
      array['email']);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

call private.apply_grants();
