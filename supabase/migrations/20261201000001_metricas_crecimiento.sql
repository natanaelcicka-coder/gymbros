-- Métricas de crecimiento para la Admin (Inicio y ficha del gimnasio): series por mes y por semana.
-- Solo conteos y la plata de GymBrOS (facturas y pagos SaaS); nunca montos ni datos de los socios.
-- Los cortes de mes y semana son en hora argentina: la plataforma se mira desde acá aunque un gimnasio tenga otra zona.

-- Los check-ins de toda la plataforma por fecha: sin esto, cada visita al Inicio recorre la tabla entera.
create index if not exists checkins_created_at on public.checkins (created_at);

create or replace function public.admin_growth(p_gym_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz     constant text := 'America/Argentina/Buenos_Aires';
  v_today  date := (now() at time zone v_tz)::date;
  -- 12 meses y 12 semanas de lunes a domingo; el mes y la semana actuales van incluidos (en curso).
  v_month0 date := (date_trunc('month', v_today::timestamp) - interval '11 months')::date;
  v_week0  date := date_trunc('week', v_today::timestamp)::date - 77;
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_gym_id is not null and not exists (select 1 from public.gyms g where g.id = p_gym_id) then
    perform private.fail('NOT_FOUND');
  end if;

  with
  months as (select generate_series(v_month0::timestamp, v_today::timestamp, interval '1 month')::date as d),
  weeks  as (select generate_series(v_week0::timestamp, v_today::timestamp, interval '7 days')::date as d),
  -- Altas de gimnasios de toda la historia: el acumulado de cada mes las necesita.
  gyms_by_month as (
    select date_trunc('month', g.created_at at time zone v_tz)::date as d, count(*)::int as n
      from public.gyms g
     where p_gym_id is null or g.id = p_gym_id
     group by 1),
  members_by_month as (
    select date_trunc('month', gm.created_at at time zone v_tz)::date as d, count(*)::int as n
      from public.gym_members gm
     where (p_gym_id is null or gm.gym_id = p_gym_id) and gm.created_at >= v_month0::timestamp at time zone v_tz
     group by 1),
  -- Lo facturado cuenta en el mes del período que cubre la factura; las anuladas no cuentan.
  billed_by_month as (
    select date_trunc('month', i.period_start::timestamp)::date as d, sum(i.amount) as amount
      from public.saas_invoices i
     where (p_gym_id is null or i.gym_id = p_gym_id) and i.voided_at is null and i.period_start >= v_month0
     group by 1),
  collected_by_month as (
    select date_trunc('month', sp.paid_at at time zone v_tz)::date as d, sum(sp.amount) as amount
      from public.saas_payments sp
     where (p_gym_id is null or sp.gym_id = p_gym_id) and sp.paid_at >= v_month0::timestamp at time zone v_tz
     group by 1),
  checkins_by_week as (
    select date_trunc('week', c.created_at at time zone v_tz)::date as d, count(*)::int as n
      from public.checkins c
     where (p_gym_id is null or c.gym_id = p_gym_id) and c.created_at >= v_week0::timestamp at time zone v_tz
     group by 1),
  -- La última foto diaria de cada gimnasio en cada semana, sumadas.
  members_by_week as (
    select last.d, sum(last.active_members)::int as n
      from (select distinct on (s.gym_id, date_trunc('week', s.snapshot_date::timestamp))
                   date_trunc('week', s.snapshot_date::timestamp)::date as d, s.active_members
              from public.usage_snapshots s
             where (p_gym_id is null or s.gym_id = p_gym_id) and s.snapshot_date >= v_week0
             order by s.gym_id, date_trunc('week', s.snapshot_date::timestamp), s.snapshot_date desc) last
     group by last.d)
  select jsonb_build_object(
    'months', (
      select jsonb_agg(jsonb_build_object(
               'month', m.d,
               'new_gyms', coalesce(g.n, 0),
               'total_gyms', (select coalesce(sum(t.n), 0)::int from gyms_by_month t where t.d <= m.d),
               'new_members', coalesce(gm.n, 0),
               'billed', coalesce(b.amount, 0)::numeric(12,2)::text,
               'collected', coalesce(cl.amount, 0)::numeric(12,2)::text
             ) order by m.d)
        from months m
        left join gyms_by_month g on g.d = m.d
        left join members_by_month gm on gm.d = m.d
        left join billed_by_month b on b.d = m.d
        left join collected_by_month cl on cl.d = m.d),
    'weeks', (
      select jsonb_agg(jsonb_build_object(
               'week', w.d,
               'checkins', coalesce(c.n, 0),
               -- Sin fotos esa semana (antes de que existiera el gimnasio o la tarea), null: "sin dato", no cero.
               'active_members', mw.n
             ) order by w.d)
        from weeks w
        left join checkins_by_week c on c.d = w.d
        left join members_by_week mw on mw.d = w.d)
  ) into v_result;

  return v_result;
end $$;

call private.apply_grants();
