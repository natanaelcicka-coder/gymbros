-- Cuarta auditoría (25/11) B9: "En riesgo" listaba como "Nunca vino" a todo socio recién cargado o importado,
-- y repetía a los morosos y a los pausados; la pantalla dice "con el plan al día pero sin venir".

-- Copia de 20261111000014_rpc_riesgo.sql: solo suma las dos últimas condiciones del where.
create or replace function public.list_at_risk(p_gym_id uuid, p_days integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_days integer;
  v_items jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);

  v_days := coalesce(
    p_days,
    (select s.inactivity_alert_days from public.gym_settings s where s.gym_id = p_gym_id),
    10
  );
  if v_days not between 1 and 365 then perform private.fail('INVALID_INPUT', 'days'); end if;

  select coalesce(
           jsonb_agg(
             row_to_json(t)::jsonb
             order by t.last_checkin_at nulls first, t.display_name
           ),
           '[]'::jsonb
         )
    into v_items
    from (
      select m.id as gym_member_id,
             m.display_name,
             m.phone_hint,
             (m.user_id is not null) as linked,
             (select pl.name
                from public.memberships ms
                join public.gym_plans pl on pl.id = ms.plan_id
               where ms.gym_id = m.gym_id and ms.gym_member_id = m.id and ms.status = 'active'
               order by ms.start_date desc
               limit 1) as plan_name,
             (select max(k.created_at) from public.checkins k
               where k.gym_id = m.gym_id and k.gym_member_id = m.id) as last_checkin_at
        from public.gym_members m
       where m.gym_id = p_gym_id
         and m.status = 'active'
         and exists (
           select 1 from public.memberships ms
            where ms.gym_id = m.gym_id and ms.gym_member_id = m.id and ms.status = 'active'
         )
         and not exists (
           select 1 from public.checkins k
            where k.gym_id = m.gym_id and k.gym_member_id = m.id
              and k.created_at >= now() - make_interval(days => v_days)
         )
         -- Una ficha cargada hace menos de N días todavía no pudo "dejar de venir".
         and m.created_at < now() - make_interval(days => v_days)
         -- En rojo (mora, pausa o baja) ya está en Morosos o no se lo espera: acá va quien tiene el plan al día.
         and private.member_access_status(m.id) <> 'red'
    ) t;

  return v_items;
end $$;

call private.apply_grants();
