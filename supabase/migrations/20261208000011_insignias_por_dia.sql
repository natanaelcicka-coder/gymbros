-- Auditoría 3, hallazgo 18: las insignias de entrenamientos cuentan días distintos y no ingresos. Volver a escanear
-- o tocar dos veces el ingreso en recepción el mismo día ya no regala niveles ni avisos.
-- Las insignias ya ganadas quedan como están (my_badges toma el nivel más alto entre lo ganado y lo que alcanza hoy).

-- Copia de 20261207000001_insignias.sql: visits, month, early, late y weekend cuentan días distintos (count distinct).
create or replace function private.badge_values(p_member_id uuid)
returns table (badge text, value integer, period text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz     text;
  v_today  date;
  v_since  date;
  v_anchor date;
begin
  select g.timezone into v_tz
    from public.gym_members m join public.gyms g on g.id = m.gym_id where m.id = p_member_id;
  if v_tz is null then return; end if;
  v_today := (now() at time zone v_tz)::date;
  v_since := private.member_since(p_member_id);
  -- La racha cuenta desde esta semana si ya vino; si no, desde la pasada (todavía está a tiempo).
  v_anchor := date_trunc('week', v_today)::date;
  if not exists (select 1 from public.checkins c
                  where c.gym_member_id = p_member_id and (c.created_at at time zone v_tz)::date >= v_anchor) then
    v_anchor := v_anchor - 7;
  end if;

  return query
  with c as (
    select (ck.created_at at time zone v_tz) as at from public.checkins ck where ck.gym_member_id = p_member_id
  ),
  weeks as (
    select w, row_number() over (order by w desc) as rn
      from (select distinct date_trunc('week', c.at)::date as w from c) d
     where w <= v_anchor
  ),
  -- Cuotas ya vencidas (o pagadas): a tiempo si lo pagado hasta el vencimiento cubre el total con ajustes.
  inv as (
    select i.due_date,
           coalesce((select sum(pa.amount) from public.payment_allocations pa
                       join public.payments p on p.id = pa.payment_id
                      where pa.invoice_id = i.id
                        and (p.paid_at at time zone v_tz)::date <= i.due_date
                        and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)), 0)
             >= i.amount + coalesce((select sum(x.amount) from public.invoice_adjustments x where x.invoice_id = i.id), 0)
             as on_time
      from public.invoices i
     where i.gym_member_id = p_member_id and i.voided_at is null
  ),
  ranked as (
    select inv.on_time, row_number() over (order by inv.due_date desc) as rn
      from inv where inv.due_date < v_today or inv.on_time
  )
  select 'visits', (select count(distinct c.at::date) from c)::integer, ''
  union all
  select 'tenure',
         case when v_since is null or v_since > v_today then 0
              else (extract(year from age(v_today, v_since)) * 12 + extract(month from age(v_today, v_since)))::integer end,
         ''
  union all
  select 'streak', (select count(*) from weeks where w = v_anchor - (rn::integer - 1) * 7)::integer, ''
  union all
  select 'month', (select count(distinct c.at::date) from c where c.at::date >= date_trunc('month', v_today)::date)::integer,
         to_char(v_today, 'YYYY-MM')
  union all
  select 'early', (select count(distinct c.at::date) from c where extract(hour from c.at) < 8)::integer, ''
  union all
  select 'late', (select count(distinct c.at::date) from c where extract(hour from c.at) >= 21)::integer, ''
  union all
  select 'weekend', (select count(distinct c.at::date) from c where extract(isodow from c.at) in (6, 7))::integer, ''
  union all
  select 'comeback', (select count(*) from public.member_badges b
                       where b.gym_member_id = p_member_id and b.badge = 'comeback')::integer, ''
  union all
  select 'punctual', coalesce((select min(rn) - 1 from ranked where not on_time),
                              (select count(*) from ranked))::integer, '';
end $$;

call private.apply_grants();
