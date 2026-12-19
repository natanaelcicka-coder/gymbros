-- Decisión del dueño (13/12/2026): al terminar la prueba, el equipo y las sedes de más QUEDAN, pero no se suma
-- gente ni sedes mientras el gimnasio esté por encima del tope de su plan. invite_staff, accept_staff_invite y
-- assert_branch_slot ya comparan lo existente contra el plan efectivo; lo que faltaba es que elegir un plan más chico
-- al salir de la prueba (Max con 7 de equipo y 3 sedes → Estándar) no frene con PLAN_TOO_SMALL por el equipo o las
-- sedes. Los socios activos siguen frenando: tienen su propia regla (solo lectura tras 7 días).
-- Si la prueba vence sola, el job deja al gimnasio en Gratis (active) con lo de más: por eso, fuera de la prueba, el
-- equipo y las sedes frenan solo en una bajada real (el tope nuevo es menor que el del plan actual). Gratis → Estándar
-- con 7 de equipo se puede; Max → Estándar estando activo sigue pidiendo sacar gente antes (20261209050001).

-- Copia de 20261209040003_elegir_el_mismo_plan_no_arranca_periodo.sql: en prueba solo cuentan los socios activos, y
-- fuera de ella el equipo y las sedes cuentan solo si el plan nuevo tiene un tope menor que el actual.
create or replace function public.choose_saas_plan(p_gym_id uuid, p_plan_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date;
  v_from  text;
  v_p     public.saas_plans%rowtype;
  v_cur   public.saas_plans%rowtype;
  v_s     public.gym_saas_subscriptions%rowtype;
  v_old_price numeric(12,2);
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  -- No pasa por assert_gym_writable: elegir un plan más grande es la salida de la solo lectura.
  if not exists (select 1 from public.gyms g where g.id = p_gym_id and g.status = 'active') then
    perform private.fail('GYM_NOT_WRITABLE');
  end if;
  perform private.rate_limit('choose_plan:' || (select auth.uid()), 10, 86400);

  select * into v_p from public.saas_plans sp where sp.code = p_plan_code and sp.active;
  if not found then perform private.fail('NOT_FOUND', 'plan'); end if;

  select * into v_s from public.gym_saas_subscriptions s where s.gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  -- Una suscripción suspendida o cancelada no se destraba eligiendo plan.
  if v_s.status not in ('trialing', 'active', 'past_due') then perform private.fail('GYM_NOT_WRITABLE'); end if;

  if v_s.plan_code = p_plan_code and v_s.status = 'active' then
    return jsonb_build_object('plan_code', v_s.plan_code, 'status', v_s.status);
  end if;

  if p_plan_code = 'free'
     and private.free_slot_taken((select g.created_by from public.gyms g where g.id = p_gym_id), p_gym_id) then
    perform private.fail('FREE_PLAN_ALREADY_USED');
  end if;
  -- El equipo y las sedes de más quedan (invite_staff y assert_branch_slot ya no dejan sumar): frenan solo si el plan
  -- nuevo los achica respecto del actual, y nunca al salir de la prueba. Plan actual sin fila = sin tope.
  select * into v_cur from public.saas_plans sp where sp.code = v_s.plan_code;
  if private.gym_active_member_count(p_gym_id) > coalesce(v_p.max_active_members, 2147483647)
     or (v_s.status <> 'trialing'
         and ((coalesce(v_p.max_branches, 2147483647) < coalesce(v_cur.max_branches, 2147483647)
               and (select count(*) from public.gym_branches b where b.gym_id = p_gym_id and b.active)
                     > coalesce(v_p.max_branches, 2147483647))
              or (coalesce(v_p.max_staff, 2147483647) < coalesce(v_cur.max_staff, 2147483647)
                  and (select count(*) from public.gym_staff st where st.gym_id = p_gym_id and st.status = 'active')
                        > coalesce(v_p.max_staff, 2147483647)))) then
    perform private.fail('PLAN_TOO_SMALL');
  end if;

  v_today := private.gym_today(p_gym_id);
  v_from := v_s.plan_code;
  v_old_price := case when v_from <> p_plan_code then v_s.price_override end;
  update public.gym_saas_subscriptions
     set plan_code = p_plan_code,
         -- past_due sigue past_due: la deuda con GymBrOS no se borra cambiando de plan.
         status = case when status = 'past_due' then 'past_due' else 'active' end,
         trial_ends_on = null, over_limit_since = null,
         -- El período arranca solo si cambia el plan o termina la prueba: reelegir el mismo plan con deuda no lo mueve.
         current_period_start = case when plan_code <> p_plan_code or status = 'trialing'
                                     then v_today else current_period_start end,
         -- El precio especial se negoció para el plan anterior: con otro plan rige el de lista.
         price_override = case when plan_code = p_plan_code then price_override end
   where gym_id = p_gym_id
  returning * into v_s;

  perform private.audit('saas.plan_choose', p_gym_id, 'gym', p_gym_id, null,
                        jsonb_strip_nulls(jsonb_build_object('from', v_from, 'to', p_plan_code,
                                                             'price_override_cleared', v_old_price)));
  return jsonb_build_object('plan_code', v_s.plan_code, 'status', v_s.status);
end $$;

call private.apply_grants();
