-- Ronda 2 de la cuarta auditoría (28/11): el informe recuperado mandaba un período viejo si el dueño pasaba
-- de semanal a mensual a mitad de mes, o si el gimnasio subía a Max un jueves.

-- Copia de 20261209030004_informe_al_dueno_recupera_periodo.sql: solo suma el tope de 3 días de recuperación.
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
  v_anchor  date;
  v_n       integer := 0;
begin
  select g.* into v_gym from public.gyms g where g.id = p_gym_id;
  if not found or v_gym.status <> 'active'
     or private.gym_write_block(p_gym_id) is not distinct from 'suspended'
     or not private.gym_has_feature(p_gym_id, 'owner_report') then
    return 0;
  end if;

  v_freq := coalesce((select r.frequency from public.owner_report_settings r where r.gym_id = p_gym_id), 'weekly');
  -- El período sale del último lunes o del último día 1, no de "hoy": si la tarea no corrió ese día,
  -- el informe sale en la corrida siguiente.
  if v_freq = 'weekly' then
    v_anchor := date_trunc('week', p_today::timestamp)::date;
    v_from := v_anchor - 7;  v_to := v_anchor - 1;
    v_pfrom := v_anchor - 14; v_pto := v_anchor - 8;
  elsif v_freq = 'monthly' then
    v_anchor := date_trunc('month', p_today::timestamp)::date;
    v_from := (v_anchor - interval '1 month')::date;  v_to := v_anchor - 1;
    v_pfrom := (v_anchor - interval '2 months')::date; v_pto := v_from - 1;
  else
    return 0;
  end if;
  -- Ya enviado (el caso de todos los días que no son lunes ni 1), o un período en que el gimnasio no existía.
  -- Se recupera hasta 3 días después del cierre: más tarde es un cambio de frecuencia o un Max recién
  -- prendido, y saldría un período viejo (o ya cubierto por el resumen semanal) con la foto de hoy.
  if p_today > v_to + 3
     or (v_gym.created_at at time zone v_gym.timezone)::date > v_to
     or exists (select 1 from public.owner_report_runs r
                 where r.gym_id = p_gym_id and r.frequency = v_freq and r.period_start = v_from) then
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
