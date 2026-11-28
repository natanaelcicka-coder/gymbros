-- Ronda 2 de la cuarta auditoría (28/11): "En riesgo" mostraba como abandono al socio que vuelve con un plan
-- nuevo, y repetía a los morosos que todavía están dentro de la gracia (amarillo, pero ya en Morosos).

-- Copia de 20261209030003_en_riesgo_sin_nuevos_ni_morosos.sql: solo suma el inicio del plan y las cuotas vencidas.
create or replace function public.list_at_risk(p_gym_id uuid, p_days integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_days integer;
  v_today date;
  v_items jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);

  v_days := coalesce(
    p_days,
    (select s.inactivity_alert_days from public.gym_settings s where s.gym_id = p_gym_id),
    10
  );
  if v_days not between 1 and 365 then perform private.fail('INVALID_INPUT', 'days'); end if;
  v_today := private.gym_today(p_gym_id);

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
              -- Un plan que arrancó hace menos de N días (socio que vuelve) todavía no pudo "dejar de venir".
              -- Alcanza con una activa vieja: un cambio de plan programado no esconde al socio.
              and ms.start_date < v_today - v_days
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
         -- Con una cuota vencida ya está en Morosos, aunque siga dentro de la gracia (misma regla que list_debtors).
         and not exists (
           select 1 from public.invoice_balances b
            where b.gym_id = m.gym_id and b.gym_member_id = m.id
              and b.status in ('open', 'partial')
              and b.due_date < v_today
              and not exists (
                select 1 from public.memberships ms
                 where ms.id = b.membership_id
                   and ms.cancel_effective_date is not null and b.period_start >= ms.cancel_effective_date)
         )
    ) t;

  return v_items;
end $$;

call private.apply_grants();
