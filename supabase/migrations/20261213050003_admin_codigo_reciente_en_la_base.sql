-- =============================================================================
-- P2-09 / DEC-08 (decisión del dueño, 13/12/2026): el código del autenticador que la Admin pide antes de
-- las acciones graves ahora lo exige también la base, no solo la pantalla.
--
-- assert_platform_role ya exigía aal2 en TODAS las admin_*. Lo nuevo: las 8 que piden código en pantalla
-- (plan, prueba, precio especial, grupo beta, cortesía, estado, equipo de GymBrOS y acceso de emergencia)
-- exigen además que el JWT diga que el TOTP se verificó hace menos de 5 minutos. Supabase Auth guarda en el
-- claim amr cada método con su hora ({"method":"totp","timestamp":<epoch>}) y la actualiza en cada
-- verificación; la Server Action verifica el código (reauthenticate) y llama la RPC con la sesión nueva.
-- Llamarlas directo por PostgREST con una sesión aal2 vieja (robada) da REAUTH_REQUIRED. Mismo criterio que
-- set_my_phone con la contraseña (20261209050005).
-- Las 8 funciones son copia de su última versión (sacada de pg_get_functiondef) + una línea.
-- =============================================================================

create or replace function private.assert_recent_totp()
returns void language plpgsql set search_path = '' as $$
declare
  v_amr jsonb := (select auth.jwt()) -> 'amr';
begin
  -- Los case evitan que un amr raro (no lista, hora que no es número) rompa la consulta: cuenta como sin código.
  if not exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(v_amr) = 'array' then v_amr else '[]'::jsonb end) e
     where e ->> 'method' in ('totp', 'mfa/totp')
       and case when jsonb_typeof(e -> 'timestamp') = 'number' then (e ->> 'timestamp')::numeric end
           >= extract(epoch from now()) - 300
  ) then
    perform private.fail('REAUTH_REQUIRED');
  end if;
end $$;

create or replace function public.admin_change_gym_plan(p_gym_id uuid, p_plan_code text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_from   text;
  v_status text;
  v_use    integer;
  v_max    integer;
  v_old_price numeric(12,2);
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  perform private.assert_recent_totp();
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_plan_code is null or not exists (select 1 from public.saas_plans where code = p_plan_code) then
    perform private.fail('NOT_FOUND', 'plan');
  end if;

  select plan_code, status, price_override into v_from, v_status, v_old_price
    from public.gym_saas_subscriptions where gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  -- El precio especial se negoció para el plan anterior: con el mismo plan se queda.
  if v_from = p_plan_code then v_old_price := null; end if;

  if v_status = 'trialing' then
    update public.gym_saas_subscriptions
       set plan_code = p_plan_code, status = 'active', trial_ends_on = null,
           current_period_start = private.gym_today(p_gym_id),
           price_override = case when plan_code = p_plan_code then price_override end
     where gym_id = p_gym_id;
  elsif v_from <> p_plan_code then
    update public.gym_saas_subscriptions
       set plan_code = p_plan_code, current_period_start = private.gym_today(p_gym_id), price_override = null
     where gym_id = p_gym_id;
  end if;

  v_use := private.gym_active_member_count(p_gym_id);
  select max_active_members into v_max from public.saas_plans where code = p_plan_code;

  perform private.audit('admin.gym_plan', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_strip_nulls(jsonb_build_object('from', v_from, 'to', p_plan_code, 'active_members', v_use,
                                                             'trial_ended', v_status = 'trialing',
                                                             'price_override_cleared', v_old_price)), 'platform');

  -- Si el plan nuevo tiene menos lugares que el uso actual, se aplica igual y se avisa.
  return jsonb_build_object(
    'plan_code', p_plan_code,
    'active_members', v_use,
    'max_active_members', v_max,
    'over_limit', v_max is not null and v_use > v_max,
    'price_override_cleared', v_old_price is not null
  );
end $$;

create or replace function public.admin_extend_trial(p_gym_id uuid, p_until date, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_before date;
  v_status text;
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support']);
  perform private.assert_recent_totp();
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_until is null or p_until < private.gym_today(p_gym_id) then
    perform private.fail('INVALID_INPUT', 'until');
  end if;

  select trial_ends_on, status into v_before, v_status from public.gym_saas_subscriptions where gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_status <> 'trialing' then perform private.fail('NOT_IN_TRIAL'); end if;

  update public.gym_saas_subscriptions set trial_ends_on = p_until where gym_id = p_gym_id;

  perform private.audit('admin.gym_trial', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('from', v_before, 'to', p_until), 'platform');
  return jsonb_build_object('trial_ends_on', p_until);
end $$;

create or replace function public.admin_set_price_override(p_gym_id uuid, p_price numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_before numeric(12,2);
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  perform private.assert_recent_totp();
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_price is not null and (p_price < 0 or p_price > 100000000) then
    perform private.fail('INVALID_INPUT', 'price');
  end if;

  select price_override into v_before from public.gym_saas_subscriptions where gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  update public.gym_saas_subscriptions
     set price_override = p_price,
         current_period_start = case when price_override is distinct from p_price
                                     then private.gym_today(p_gym_id) else current_period_start end
   where gym_id = p_gym_id;

  perform private.audit('admin.gym_price', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('from', v_before, 'to', p_price), 'platform');
  return jsonb_build_object('price_override', p_price);
end $$;

create or replace function public.admin_set_early_access(p_gym_id uuid, p_enabled boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_from boolean;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  perform private.assert_recent_totp();
  if p_enabled is null then perform private.fail('INVALID_INPUT', 'enabled'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  select s.early_access into v_from from public.gym_saas_subscriptions s where s.gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_from = p_enabled then return; end if;

  update public.gym_saas_subscriptions set early_access = p_enabled where gym_id = p_gym_id;
  perform private.audit('admin.early_access', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('enabled', p_enabled), 'platform');
end $$;

create or replace function public.admin_set_gym_courtesy(p_gym_id uuid, p_until date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_name      text;
  v_slug      text;
  v_status    text;
  v_today     date;
  v_s         public.gym_saas_subscriptions%rowtype;
  v_active    boolean;
  v_plan      text;
  v_plan_name text;
  v_from      date;
begin
  -- Regalar servicio es solo del superadmin; assert_platform_role ya exige aal2.
  perform private.assert_platform_role(array['superadmin']);
  perform private.assert_recent_totp();
  if p_gym_id is null then perform private.fail('INVALID_INPUT', 'gym_id'); end if;

  select g.name, g.slug, g.status into v_name, v_slug, v_status from public.gyms g where g.id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND'); end if;
  v_today := private.gym_today(p_gym_id);
  -- Mismo candado que choose_saas_plan, admin_change_gym_plan, el canje de códigos y la tarea diaria.
  select * into v_s from public.gym_saas_subscriptions s where s.gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  v_active := coalesce(v_s.courtesy_until >= v_today, false);

  -- Quitar: vale aunque esté suspendido y no le avisa al gimnasio.
  if p_until is null then
    -- Sin cortesía vigente es un error: olvidarse la fecha la primera vez no puede responder "se quitó".
    if not v_active then perform private.fail('INVALID_INPUT', 'until'); end if;
    if v_s.courtesy_from < v_today then
      -- Quedan guardados los días ya regalados: la guardia de facturas los sigue cubriendo.
      update public.gym_saas_subscriptions set courtesy_until = v_today - 1 where gym_id = p_gym_id;
    else
      update public.gym_saas_subscriptions
         set courtesy_plan_code = null, courtesy_from = null, courtesy_until = null
       where gym_id = p_gym_id;
    end if;
    perform private.audit('admin.gym_courtesy', p_gym_id, 'gym', p_gym_id, null,
                          jsonb_build_object('from', v_s.courtesy_until, 'to', null), 'platform');
    return jsonb_build_object('courtesy_until', null);
  end if;

  if p_until < v_today or p_until > v_today + 366 then perform private.fail('INVALID_INPUT', 'until'); end if;
  -- Prueba y cortesía nunca conviven: la cortesía es para el que ya eligió plan.
  if v_s.status = 'trialing' then perform private.fail('GYM_IN_TRIAL'); end if;
  if v_status <> 'active' or v_s.status in ('suspended', 'cancelled') then perform private.fail('GYM_NOT_WRITABLE'); end if;

  if v_active and p_until = v_s.courtesy_until then
    -- Doble envío con la misma fecha: no escribe, no audita y no avisa.
    v_plan := v_s.courtesy_plan_code;
    v_from := v_s.courtesy_from;
    select sp.name into v_plan_name from public.saas_plans sp where sp.code = v_plan;
  else
    -- El plan más completo activo de hoy; queda guardado, así la vigente no cambia si mañana hay otro.
    select sp.code, sp.name into v_plan, v_plan_name
      from public.saas_plans sp where sp.active order by sp.sort_order desc limit 1;
    if not found then perform private.fail('NOT_FOUND', 'plan'); end if;

    update public.gym_saas_subscriptions
       set courtesy_plan_code = v_plan,
           -- Si la anterior sigue vigente o terminó ayer se conserva el "desde": la guardia de facturas
           -- cubre todo el tramo regalado.
           courtesy_from = case when courtesy_until >= v_today - 1 then courtesy_from else v_today end,
           courtesy_until = p_until,
           -- Que no herede una fecha vieja de exceso que lo deje en solo lectura el primer día sin cortesía.
           over_limit_since = null
     where gym_id = p_gym_id
    returning courtesy_from into v_from;

    perform private.audit('admin.gym_courtesy', p_gym_id, 'gym', p_gym_id, null,
                          jsonb_strip_nulls(jsonb_build_object('from', v_s.courtesy_until, 'to', p_until,
                                                               'plan', v_plan, 'base_plan', v_s.plan_code)), 'platform');
    -- La clave lleva el instante y no la fecha: volver a una fecha ya usada también tiene que avisar.
    perform private.notify_gym_owners(p_gym_id, 'courtesy_granted.v1',
      jsonb_build_object('gym_name', v_name, 'slug', v_slug, 'plan_name', v_plan_name,
                         'base_plan_name', (select sp.name from public.saas_plans sp where sp.code = v_s.plan_code),
                         'courtesy_until', p_until),
      'courtesy_granted:' || p_gym_id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  end if;

  return jsonb_build_object(
    'courtesy_until', p_until,
    'plan_name', v_plan_name,
    -- Facturas no anuladas que pisan la cortesía: la Admin lo avisa, acá no se anula nada.
    'open_invoices', (select count(*) from public.saas_invoice_balances b
                       where b.gym_id = p_gym_id and b.status <> 'void'
                         and b.period_start <= p_until and b.period_end >= v_from));
end $$;

create or replace function public.admin_set_gym_status(p_gym_id uuid, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_from  text;
  v_owner uuid;
  v_creator uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  perform private.assert_recent_totp();
  if p_status is null or p_status not in ('active', 'suspended', 'closed') then perform private.fail('INVALID_INPUT', 'status'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then perform private.fail('INVALID_INPUT', 'reason'); end if;

  select status, created_by into v_from, v_creator from public.gyms where id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_from = p_status then return; end if;
  -- Cerrado no ocupa el lugar Gratis de quien lo creó: al reabrirlo no puede quedar con dos en Gratis o en prueba.
  if v_from = 'closed'
     and exists (select 1 from public.gym_saas_subscriptions s
                  where s.gym_id = p_gym_id and (s.plan_code = 'free' or s.status = 'trialing') and s.status <> 'cancelled')
     and private.free_slot_taken(v_creator, p_gym_id) then
    perform private.fail('FREE_PLAN_ALREADY_USED');
  end if;

  update public.gyms set status = p_status where id = p_gym_id;
  insert into public.gym_status_events (gym_id, from_status, to_status, reason, actor_id)
  values (p_gym_id, v_from, p_status, btrim(p_reason), (select auth.uid()));
  perform private.audit('admin.gym_status', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('from', v_from, 'to', p_status), 'platform');

  -- Un gimnasio cerrado no manda nada más: lo que quedó en cola se saltea. El aviso del cierre se encola después.
  -- Salvo los avisos al dueño que no dependen de que siga abierto: que soporte entró a sus datos y un cambio de estado.
  if p_status = 'closed' then
    update public.notification_deliveries set status = 'skipped'
     where gym_id = p_gym_id and status = 'pending'
       and template not in ('support_access.v1', 'gym_status_changed.v1');
  end if;

  for v_owner in select user_id from public.gym_staff where gym_id = p_gym_id and role = 'owner' and status = 'active' loop
    perform private.notify_user(v_owner, p_gym_id, 'gym_status_changed.v1',
                                jsonb_build_object('status', p_status),
                                'gym_status:' || p_gym_id || ':' || extract(epoch from now())::bigint || ':' || v_owner);
  end loop;
end $$;

create or replace function public.admin_set_platform_staff(p_user_id uuid, p_role text, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin']);
  perform private.assert_recent_totp();
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_user_id is null then perform private.fail('INVALID_INPUT', 'user_id'); end if;
  if p_role is null or p_role not in ('superadmin', 'support', 'finance', 'readonly') then
    perform private.fail('INVALID_INPUT', 'role');
  end if;
  if p_active is null then perform private.fail('INVALID_INPUT', 'active'); end if;

  -- Nadie se saca a sí mismo el acceso: evita dejar la plataforma sin superadmin activo.
  if p_user_id = (select auth.uid()) and (not p_active or p_role <> 'superadmin') then
    perform private.fail('INVALID_INPUT', 'self');
  end if;

  -- Sin un factor ya verificado, la contraseña sola alcanzaría para activar uno propio y entrar a la Admin.
  if p_active and not exists (
    select 1 from auth.mfa_factors f where f.user_id = p_user_id and f.status = 'verified'
  ) then
    perform private.fail('INVALID_INPUT', 'no_mfa');
  end if;

  -- Un cambio de equipo por vez: el segundo espera y ve lo que dejó el primero.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('platform_staff'));

  insert into public.platform_staff (user_id, role, active)
  values (p_user_id, p_role, p_active)
  on conflict (user_id) do update set role = excluded.role, active = excluded.active;

  if not exists (select 1 from public.platform_staff where role = 'superadmin' and active) then
    perform private.fail('INVALID_INPUT', 'last_superadmin');
  end if;

  perform private.audit('admin.platform_staff_set', null, 'platform_staff', p_user_id, null,
                        jsonb_build_object('role', p_role, 'active', p_active), 'platform');
end $$;

create or replace function public.admin_open_access_grant(p_gym_id uuid, p_target_user_id uuid, p_data_scope text, p_reason text, p_minutes integer default 60)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_gym   text;
  v_owner uuid;
begin
  perform private.assert_platform_role(array['superadmin']);
  perform private.assert_recent_totp();
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 10 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_data_scope is null or p_data_scope not in ('contact', 'gym_detail') then
    perform private.fail('INVALID_INPUT', 'scope');
  end if;
  if p_minutes is null or p_minutes not between 1 and 60 then perform private.fail('INVALID_INPUT', 'minutes'); end if;
  if p_gym_id is null and p_target_user_id is null then perform private.fail('INVALID_INPUT', 'target'); end if;
  if p_gym_id is not null and not exists (select 1 from public.gyms where id = p_gym_id) then
    perform private.fail('NOT_FOUND', 'gym');
  end if;

  insert into public.admin_access_grants (staff_user_id, gym_id, target_user_id, data_scope, reason, approved_by, expires_at)
  values ((select auth.uid()), p_gym_id, p_target_user_id, p_data_scope, btrim(p_reason),
          (select auth.uid()), now() + make_interval(mins => p_minutes))
  returning id into v_id;

  if p_gym_id is not null then
    select name into v_gym from public.gyms where id = p_gym_id;
    for v_owner in
      select s.user_id from public.gym_staff s
       where s.gym_id = p_gym_id and s.role = 'owner' and s.status = 'active'
    loop
      perform private.notify_user(v_owner, p_gym_id, 'support_access.v1',
        jsonb_build_object('minutes', p_minutes, 'reason', btrim(p_reason), 'gym_name', v_gym),
        'support_access:' || v_id || ':' || v_owner);
    end loop;
  end if;

  if p_target_user_id is not null and (p_gym_id is null or p_target_user_id not in (
    select user_id from public.gym_staff where gym_id = p_gym_id and role = 'owner' and status = 'active'
  )) then
    perform private.notify_user(p_target_user_id, p_gym_id, 'support_access.v1',
      jsonb_build_object('minutes', p_minutes, 'reason', btrim(p_reason)),
      'support_access:' || v_id || ':' || p_target_user_id);
  end if;

  perform private.audit('admin.access_grant', p_gym_id, 'access_grant', v_id, btrim(p_reason),
                        jsonb_build_object('scope', p_data_scope, 'minutes', p_minutes), 'platform');
  return v_id;
end $$;

call private.apply_grants();
