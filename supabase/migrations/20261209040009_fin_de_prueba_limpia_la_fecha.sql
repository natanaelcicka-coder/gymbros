-- Auditoría 4 (menor): cuando la tarea diaria terminaba una prueba dejaba trial_ends_on con la fecha vieja, y la
-- ficha de la Admin seguía mostrando "Prueba hasta" en un gimnasio que ya estaba en Gratis. choose_saas_plan y
-- admin_change_gym_plan ya la limpiaban.

-- Copia de 20261130000001_cortesia.sql: al pasar a Gratis limpia trial_ends_on (el aviso se arma antes, con la fecha).
create or replace function private.job_saas_lifecycle()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run   bigint := private.job_start('saas_lifecycle');
  r       record;
  v_s     public.gym_saas_subscriptions%rowtype;
  v_max   integer;
  v_plan  text;
  v_count integer;
  v_n     integer := 0;
  v_err   integer := 0;
  v_last  text;
  v_base_max  integer;
  v_base_name text;
begin
  for r in
    select g.id, g.name, g.slug, (now() at time zone g.timezone)::date as today
      from public.gyms g
      join public.gym_saas_subscriptions s on s.gym_id = g.id
     where g.status = 'active'
  loop
    begin
      select * into v_s from public.gym_saas_subscriptions s where s.gym_id = r.id for update;

      -- 1. Prueba vencida sin plan elegido → plan Gratis.
      if v_s.status = 'trialing' and v_s.trial_ends_on < r.today then
        perform private.audit('saas.trial_ended', r.id, 'gym', r.id, null,
          jsonb_strip_nulls(jsonb_build_object('from', v_s.plan_code, 'to', 'free',
                                               'price_override_cleared', v_s.price_override)), 'system');
        -- El aviso va antes del update: su clave usa la fecha de fin de la prueba, que abajo se limpia.
        perform private.notify_gym_owners(r.id, 'trial_ended.v1',
          jsonb_build_object('gym_name', r.name, 'slug', r.slug),
          'trial_ended:' || r.id || ':' || v_s.trial_ends_on);
        update public.gym_saas_subscriptions
           set plan_code = 'free', status = 'active', trial_ends_on = null, current_period_start = r.today,
               price_override = null
         where gym_id = r.id
        returning * into v_s;
      -- 2. Prueba por vencer en 3 días.
      elsif v_s.status = 'trialing' and v_s.trial_ends_on = r.today + 3 then
        perform private.notify_gym_owners(r.id, 'trial_ending.v1',
          jsonb_build_object('gym_name', r.name, 'slug', r.slug, 'trial_ends_on', v_s.trial_ends_on,
                             'plan_name', (select sp.name from public.saas_plans sp where sp.code = v_s.plan_code)),
          'trial_ending:' || r.id || ':' || v_s.trial_ends_on);
      end if;

      -- 3. Exceso de socios activos sobre el plan.
      select sp.max_active_members, sp.name into v_max, v_plan from public.saas_plans sp where sp.code = private.gym_plan_code(r.id);
      v_count := private.gym_active_member_count(r.id);
      if v_max is not null and v_count > v_max then
        if v_s.over_limit_since is null then
          update public.gym_saas_subscriptions set over_limit_since = r.today where gym_id = r.id;
          perform private.notify_gym_owners(r.id, 'plan_over_limit.v1',
            jsonb_build_object('gym_name', r.name, 'slug', r.slug, 'plan_name', v_plan,
                               'active_members', v_count, 'max_active_members', v_max,
                               'read_only_on', to_char(r.today + 7, 'DD/MM')),
            'over_limit:' || r.id || ':' || r.today);
        end if;
      elsif v_s.over_limit_since is not null then
        update public.gym_saas_subscriptions set over_limit_since = null where gym_id = r.id;
      end if;

      -- 4. Cortesía por terminar en 3 días: dice a qué plan vuelve y, si hoy lo supera, con cuántos socios.
      if v_s.courtesy_until = r.today + 3 then
        select sp.max_active_members, sp.name into v_base_max, v_base_name
          from public.saas_plans sp where sp.code = v_s.plan_code;
        perform private.notify_gym_owners(r.id, 'courtesy_ending.v1',
          jsonb_build_object('gym_name', r.name, 'slug', r.slug, 'courtesy_until', v_s.courtesy_until,
                             'plan_name', (select sp.name from public.saas_plans sp where sp.code = v_s.courtesy_plan_code),
                             'base_plan_name', v_base_name)
          || case when v_base_max is not null and v_count > v_base_max
                  then jsonb_build_object('active_members', v_count, 'max_active_members', v_base_max)
                  else '{}'::jsonb end,
          'courtesy_ending:' || r.id || ':' || v_s.courtesy_until);
      end if;

      v_n := v_n + 1;
    exception when others then
      v_err := v_err + 1;
      v_last := sqlerrm;
    end;
  end loop;
  perform private.job_finish(v_run, v_n, v_err, v_last);
end $$;

-- Las pruebas que ya terminaron con la tarea vieja quedaron con la fecha puesta.
update public.gym_saas_subscriptions set trial_ends_on = null where status <> 'trialing' and trial_ends_on is not null;

call private.apply_grants();
