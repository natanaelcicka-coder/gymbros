-- Cortesía: el superadmin le regala a un gimnasio el plan más completo hasta una fecha. No toca plan_code,
-- status ni la prueba: va encima del plan. Vence sola por fecha (se calcula en vivo con el "hoy" del gimnasio).
-- Funciones y límites leen el plan efectivo; la plata sigue leyendo el plan propio y aprende que en cortesía
-- no se cobra (el ingreso mensual no la suma y una factura que la toca pide el monto a mano).

-- 1. Columnas: plan regalado, primer día y último día incluido (fechas en la zona horaria del gimnasio).
-- No se borran al vencer: quedan como "última cortesía" para la guardia de facturas y la ficha de la Admin.
-- atajo: solo se recuerda la última cortesía (el historial está en audit_logs, acción admin.gym_courtesy); pasar a una tabla gym_courtesies si se empiezan a dar cortesías separadas por pocos días y se factura atrasado.
alter table public.gym_saas_subscriptions
  add column courtesy_plan_code text references public.saas_plans(code),
  add column courtesy_from      date,
  add column courtesy_until     date,
  add constraint gym_saas_subscriptions_courtesy_trio check (
    (courtesy_plan_code is null) = (courtesy_from is null) and (courtesy_plan_code is null) = (courtesy_until is null)),
  add constraint gym_saas_subscriptions_courtesy_range check (courtesy_until >= courtesy_from);

-- 2. La ÚNICA definición de "cortesía vigente" y de "plan efectivo". Nadie más compara courtesy_until con hoy
-- (salvo la RPC que la escribe, sobre la fila que tiene bloqueada, y la tarea diaria para el aviso de 3 días).
create or replace function private.gym_courtesy_until(p_gym_id uuid)
returns date language sql stable security definer set search_path = '' as $$
  select s.courtesy_until
    from public.gym_saas_subscriptions s
    join public.gyms g on g.id = s.gym_id
   where s.gym_id = p_gym_id and s.courtesy_until >= (now() at time zone g.timezone)::date;
$$;

create or replace function private.gym_plan_code(p_gym_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when private.gym_courtesy_until(s.gym_id) is not null then s.courtesy_plan_code else s.plan_code end
    from public.gym_saas_subscriptions s
   where s.gym_id = p_gym_id;
$$;

-- 3. Plan efectivo. Cada función es copia de la vigente; cambia solo de qué plan lee funciones y límites.
-- Copia de 20261123000003.
create or replace function private.gym_has_feature(p_gym_id uuid, p_feature text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when c.beta
             then s.early_access and coalesce((select f2.enabled from public.saas_plan_features f2
                                               where f2.plan_code = private.gym_plan_code(s.gym_id) and f2.feature = 'early_access'), false)
             else coalesce(f.enabled, false) end
      from public.gym_saas_subscriptions s
      join public.saas_features c on c.code = p_feature
      left join public.saas_plan_features f on f.plan_code = private.gym_plan_code(s.gym_id) and f.feature = p_feature
     where s.gym_id = p_gym_id), false);
$$;

-- Copia de 20261122000001.
create or replace function private.gym_write_block(p_gym_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when g.id is null or g.status <> 'active' or coalesce(s.status, '') not in ('trialing', 'active', 'past_due')
      then 'suspended'
    -- En vivo: apenas baja al límite, se destraba (sin esperar a la tarea diaria).
    when s.over_limit_since is not null and p.max_active_members is not null
         and (now() at time zone g.timezone)::date >= s.over_limit_since + 7
      then case when private.gym_active_member_count(g.id) > p.max_active_members then 'over_limit' end
  end
  from (select p_gym_id as id) x
  left join public.gyms g on g.id = x.id
  left join public.gym_saas_subscriptions s on s.gym_id = x.id
  left join public.saas_plans p on p.code = private.gym_plan_code(s.gym_id);
$$;

-- Copia de 20261121000003.
create or replace function private.assert_branch_slot(p_gym_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_active integer;
  v_limit  integer;
begin
  select count(*) into v_active from public.gym_branches b where b.gym_id = p_gym_id and b.active;

  -- La primera sede entra siempre; las siguientes son una función del plan.
  if v_active >= 1 and not private.gym_has_feature(p_gym_id, 'multi_branch') then
    perform private.fail('BRANCHES_NOT_IN_PLAN');
  end if;

  select coalesce(p.max_branches, 2147483647) into v_limit
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = private.gym_plan_code(s.gym_id)
   where s.gym_id = p_gym_id;
  if v_active + 1 > coalesce(v_limit, 1) then
    perform private.fail('BRANCH_LIMIT_REACHED');
  end if;
end $$;

-- Copia de 20261123000002.
create or replace function private.assert_export_slot(p_gym_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_max integer;
begin
  -- atajo: Free sin CSV igual exporta mientras está en solo lectura por exceso de socios, para poder llevarse
  -- sus datos (decisión del 13/11 que espera la confirmación del dueño); si cambia, se borra este if.
  if private.gym_write_block(p_gym_id) is distinct from 'over_limit' then
    perform private.assert_feature(p_gym_id, 'csv_export');
  end if;
  -- Una exportación a la vez por gimnasio. Advisory y no `gyms for update`: la exportación puede tardar y
  -- ese lock frenaría las altas (create_membership y el número de socio también lockean gyms).
  perform pg_advisory_xact_lock(hashtextextended('export:' || p_gym_id::text, 0));
  select p.max_csv_exports_per_day into v_max
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = private.gym_plan_code(s.gym_id)
   where s.gym_id = p_gym_id;
  if v_max is not null and private.gym_exports_today(p_gym_id) >= v_max then
    perform private.fail('EXPORT_LIMIT_REACHED');
  end if;
end $$;

-- Copia de 20261110000007.
create or replace function public.create_membership(p_gym_id uuid, p_gym_member_id uuid, p_plan_id uuid, p_start_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_plan    public.gym_plans%rowtype;
  v_today   date;
  v_max     integer;
  v_id      uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  v_today := private.gym_today(p_gym_id);
  if p_start_date is null or p_start_date < v_today - 31 or p_start_date > v_today + 365 then
    perform private.fail('INVALID_INPUT', 'start_date');
  end if;
  if not exists (select 1 from public.gym_members where id = p_gym_member_id and gym_id = p_gym_id and status = 'active') then
    perform private.fail('NOT_FOUND', 'gym_member');
  end if;
  select * into v_plan from public.gym_plans where id = p_plan_id and gym_id = p_gym_id and active;
  if not found then perform private.fail('NOT_FOUND', 'plan'); end if;
  if not exists (select 1 from public.gym_plan_prices where plan_id = p_plan_id and valid_from <= p_start_date) then
    perform private.fail('NO_PRICE');
  end if;

  -- Límite del plan: se serializa por gimnasio para que dos altas simultáneas no lo superen
  perform 1 from public.gyms where id = p_gym_id for update;
  select sp.max_active_members into v_max
  from public.gym_saas_subscriptions s join public.saas_plans sp on sp.code = private.gym_plan_code(s.gym_id)
  where s.gym_id = p_gym_id;
  if v_max is not null
     and not exists (select 1 from public.memberships where gym_member_id = p_gym_member_id and status = 'active')
     and private.gym_active_member_count(p_gym_id) >= v_max then
    perform private.fail('PLAN_LIMIT_REACHED');
  end if;

  begin
    insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date, created_by)
    values (p_gym_id, p_gym_member_id, p_plan_id, p_start_date,
            private.membership_anchor(p_start_date, v_plan.billing_anchor, v_plan.fixed_day),
            (select auth.uid()))
    returning id into v_id;
  exception when unique_violation then
    perform private.fail('ALREADY_EXISTS', 'membership');
  end;

  perform private.emit_invoices_for_membership(v_id);
  perform private.audit('membership.create', p_gym_id, 'membership', v_id);
  return v_id;
end $$;

-- Copia de 20261123000002.
create or replace function public.invite_staff(p_gym_id uuid, p_email_sha256 text, p_email_hint text, p_role text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_max   integer;
  v_count integer;
  v_token text;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  perform private.rate_limit('invite_staff:' || v_uid, 20, 3600);

  if p_role is null or p_role not in ('owner', 'reception', 'trainer') then
    perform private.fail('INVALID_INPUT', 'role');
  end if;
  if p_email_sha256 is null or p_email_sha256 !~ '^[0-9a-f]{64}$' then
    perform private.fail('INVALID_INPUT', 'email');
  end if;
  if p_email_hint is null or char_length(p_email_hint) not between 3 and 80 then
    perform private.fail('INVALID_INPUT', 'email_hint');
  end if;

  -- Cuentan el staff activo y las invitaciones vigentes (03 §5.2). El lock serializa dos invitaciones a la vez.
  perform 1 from public.gyms g where g.id = p_gym_id for update;
  select coalesce(p.max_staff, 2147483647) into v_max
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = private.gym_plan_code(s.gym_id)
   where s.gym_id = p_gym_id;

  select (select count(*) from public.gym_staff s where s.gym_id = p_gym_id and s.status = 'active')
       + (select count(*) from public.gym_staff_invites i
           where i.gym_id = p_gym_id and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
             -- Reenviar a un email con invitación pendiente la reemplaza: no suma.
             and i.email_sha256 <> p_email_sha256)
    into v_count;
  if v_count >= coalesce(v_max, 2147483647) then
    perform private.fail('STAFF_LIMIT_REACHED');
  end if;

  if exists (
    select 1 from public.gym_staff s join auth.users u on u.id = s.user_id
     where s.gym_id = p_gym_id and s.status = 'active'
       and private.sha256_hex(lower(u.email)) = p_email_sha256
  ) then
    perform private.fail('ALREADY_EXISTS', 'staff');
  end if;

  -- Una invitación vigente por email: la anterior se revoca.
  update public.gym_staff_invites
     set revoked_at = now()
   where gym_id = p_gym_id and email_sha256 = p_email_sha256
     and accepted_at is null and revoked_at is null;

  -- gen_random_uuid() es de pg_catalog (gen_random_bytes es de pgcrypto y no siempre está).
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  insert into public.gym_staff_invites (gym_id, role, email_sha256, email_hint, token_sha256, expires_at, created_by)
  values (p_gym_id, p_role, p_email_sha256, p_email_hint, private.sha256_hex(v_token), now() + interval '7 days', v_uid);

  perform private.audit('staff.invite', p_gym_id, 'gym_staff_invite', null, null,
                        jsonb_build_object('role', p_role));
  return v_token;
end $$;

-- Copia de 20261123000002.
create or replace function public.accept_staff_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_invite public.gym_staff_invites%rowtype;
  v_email  text;
  v_slug   text;
  v_max    integer;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_token is null or char_length(p_token) not between 32 and 128 then
    perform private.fail('TOKEN_INVALID');
  end if;
  if not exists (select 1 from public.profiles p where p.user_id = v_uid) then
    perform private.fail('PROFILE_REQUIRED');
  end if;

  select * into v_invite
    from public.gym_staff_invites i
   where i.token_sha256 = private.sha256_hex(p_token)
     and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
   for update;
  if not found then perform private.fail('TOKEN_INVALID'); end if;

  select lower(u.email) into v_email
    from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null or private.sha256_hex(v_email) <> v_invite.email_sha256 then
    perform private.fail('EMAIL_MISMATCH');
  end if;

  -- Mismo lock que invite_staff: dos aceptaciones a la vez no pasan juntas el tope.
  perform 1 from public.gyms g where g.id = v_invite.gym_id for update;
  select p.max_staff into v_max
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = private.gym_plan_code(s.gym_id)
   where s.gym_id = v_invite.gym_id;
  -- Quien ya está activo y acepta otro rol no suma.
  if (select count(*) from public.gym_staff s
       where s.gym_id = v_invite.gym_id and s.status = 'active' and s.user_id <> v_uid)
     >= coalesce(v_max, 2147483647) then
    perform private.fail('STAFF_INVITE_OVER_LIMIT');
  end if;

  insert into public.gym_staff (gym_id, user_id, role)
  values (v_invite.gym_id, v_uid, v_invite.role)
  on conflict (gym_id, user_id) do update
    set role = excluded.role, status = 'active', revoked_at = null;

  update public.gym_staff_invites
     set accepted_at = now(), accepted_by = v_uid
   where id = v_invite.id;

  perform private.audit('staff.join', v_invite.gym_id, 'gym_staff', null, null,
                        jsonb_build_object('role', v_invite.role));

  select g.slug into v_slug from public.gyms g where g.id = v_invite.gym_id;
  return jsonb_build_object('gym_id', v_invite.gym_id, 'slug', v_slug);
end $$;

-- Copia de 20261123000003: plan_code, plan_name y límites pasan a ser los del plan efectivo.
create or replace function public.my_gym_plan(p_gym_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_plan  public.saas_plans%rowtype;
  v_early boolean;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);

  select p.* into v_plan
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = private.gym_plan_code(s.gym_id)
   where s.gym_id = p_gym_id;
  select s.early_access and private.gym_has_feature(p_gym_id, 'early_access') into v_early
    from public.gym_saas_subscriptions s where s.gym_id = p_gym_id;

  return jsonb_build_object(
    'plan_code', v_plan.code,
    'plan_name', v_plan.name,
    'early_access', coalesce(v_early, false),
    'features', coalesce((
      select jsonb_object_agg(f.code, jsonb_build_object(
               'enabled', private.gym_has_feature(p_gym_id, f.code),
               'label', f.label,
               'beta', f.beta,
               'min_plan', (select p.name from public.saas_plans p
                              join public.saas_plan_features pf on pf.plan_code = p.code
                             where pf.feature = f.code and pf.enabled and p.active
                             order by p.sort_order limit 1)))
        from public.saas_features f), '{}'::jsonb),
    'limits', jsonb_build_object(
      'members', jsonb_build_object('used', private.gym_active_member_count(p_gym_id),
                                    'max', v_plan.max_active_members),
      -- Mismo conteo que invite_staff: staff activo + invitaciones vigentes.
      'staff', jsonb_build_object(
        'used', (select count(*) from public.gym_staff s where s.gym_id = p_gym_id and s.status = 'active')
              + (select count(*) from public.gym_staff_invites i
                  where i.gym_id = p_gym_id and i.accepted_at is null and i.revoked_at is null
                    and i.expires_at > now()),
        'max', v_plan.max_staff),
      'branches', jsonb_build_object(
        'used', (select count(*) from public.gym_branches b where b.gym_id = p_gym_id and b.active),
        'max', v_plan.max_branches),
      'csv_exports_today', jsonb_build_object('used', private.gym_exports_today(p_gym_id),
                                              'max', v_plan.max_csv_exports_per_day)));
end $$;

-- Copia de 20261122000001: plan_code, plan_name y max_active_members son los efectivos; suma courtesy_until
-- (null si no está vigente: el cliente no compara fechas) y el plan propio para el cartel.
create or replace function public.my_gym_access(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_status   text;
  v_sub      text;
  v_plan     text;
  v_end      date;
  v_name     text;
  v_max      integer;
  v_trial    date;
  v_over     date;
  v_discount integer;
  v_until    date;
  v_block    text;
  v_base_name text;
  v_base_max  integer;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);

  select g.status, s.status, p.code, s.current_period_end, p.name, p.max_active_members,
         s.trial_ends_on, s.over_limit_since, s.discount_percent, s.discount_until, bp.name, bp.max_active_members
    into v_status, v_sub, v_plan, v_end, v_name, v_max, v_trial, v_over, v_discount, v_until, v_base_name, v_base_max
    from public.gyms g
    left join public.gym_saas_subscriptions s on s.gym_id = g.id
    left join public.saas_plans p on p.code = private.gym_plan_code(s.gym_id)
    left join public.saas_plans bp on bp.code = s.plan_code
   where g.id = p_gym_id;
  v_block := private.gym_write_block(p_gym_id);

  return jsonb_build_object(
    'status', v_status,
    'subscription_status', v_sub,
    'plan_code', v_plan,
    'plan_name', v_name,
    'period_end', v_end,
    'active_members', private.gym_active_member_count(p_gym_id),
    'max_active_members', v_max,
    'trial_ends_on', v_trial,
    'over_limit_since', v_over,
    'read_only_on', v_over + 7,
    'write_block', v_block,
    'discount_percent', v_discount,
    'discount_until', v_until,
    'writable', v_block is null,
    'courtesy_until', private.gym_courtesy_until(p_gym_id),
    'base_plan_name', v_base_name,
    'base_max_active_members', v_base_max
  );
end $$;

-- Copia de 20261122000001: el exceso se mide contra el plan efectivo y suma el aviso de 3 días antes del fin
-- de la cortesía (una vez por fecha).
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
        update public.gym_saas_subscriptions
           set plan_code = 'free', status = 'active', current_period_start = r.today, price_override = null
         where gym_id = r.id
        returning * into v_s;
        perform private.notify_gym_owners(r.id, 'trial_ended.v1',
          jsonb_build_object('gym_name', r.name, 'slug', r.slug),
          'trial_ended:' || r.id || ':' || v_s.trial_ends_on);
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

-- 4. Plata y Admin.
-- Copia de 20261122000001: un período que toca la última cortesía (vigente o pasada) no se emite con el precio
-- automático. Precio, descuento y plan de la factura siguen siendo los del plan propio.
create or replace function public.admin_issue_saas_invoice(p_gym_id uuid, p_period_start date, p_period_end date, p_due_date date, p_amount numeric default null::numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_amount numeric(12,2);
  v_currency text;
  v_id uuid;
  v_discount integer;
  v_discount_from date;
  v_discount_until date;
  v_c_from date;
  v_c_until date;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_period_start is null or p_period_end is null or p_due_date is null then
    perform private.fail('INVALID_INPUT', 'dates');
  end if;
  if p_period_end <= p_period_start or (p_period_end - p_period_start) > 366 then
    perform private.fail('INVALID_INPUT', 'period');
  end if;

  select coalesce(s.price_override, sp.monthly_price), g.currency, s.discount_percent, s.discount_from, s.discount_until,
         s.courtesy_from, s.courtesy_until
    into v_amount, v_currency, v_discount, v_discount_from, v_discount_until, v_c_from, v_c_until
    from public.gym_saas_subscriptions s
    join public.saas_plans sp on sp.code = s.plan_code
    join public.gyms g on g.id = s.gym_id
   where s.gym_id = p_gym_id;
  if v_amount is null then perform private.fail('NOT_FOUND', 'gym'); end if;
  -- En cortesía no se cobra: el mes partido lo decide el superadmin escribiendo el monto (puede ser 0).
  if p_amount is null and v_c_from is not null and p_period_start <= v_c_until and p_period_end >= v_c_from then
    perform private.fail('GYM_IN_COURTESY');
  end if;

  if p_amount is not null then
    if p_amount < 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;
    v_amount := p_amount;
  elsif v_discount is not null and p_period_start between v_discount_from and v_discount_until then
    v_amount := round(v_amount * (100 - v_discount) / 100.0, 2);
  end if;

  if exists (select 1 from public.saas_invoices
              where gym_id = p_gym_id and period_start = p_period_start and voided_at is null) then
    perform private.fail('ALREADY_EXISTS');
  end if;

  insert into public.saas_invoices (gym_id, plan_code, period_start, period_end, due_date, amount, currency, issued_by)
  select p_gym_id, s.plan_code, p_period_start, p_period_end, p_due_date, v_amount, v_currency, (select auth.uid())
    from public.gym_saas_subscriptions s where s.gym_id = p_gym_id
  returning id into v_id;

  perform private.audit('admin.saas_invoice', p_gym_id, 'saas_invoice', v_id, null,
                        jsonb_build_object('amount', v_amount), 'platform');
  return jsonb_build_object('invoice_id', v_id);
end $$;

-- Copia de 20261122000001: el ingreso mensual no suma a los gimnasios en cortesía, gyms_at_limit mira el plan
-- efectivo y gyms_in_courtesy explica la baja. gyms_by_plan sigue contando el plan propio.
create or replace function public.admin_overview()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;

  select jsonb_build_object(
    'mrr', (
      select coalesce(sum(case
               when s.discount_percent is not null and s.discount_until >= (now() at time zone g.timezone)::date
                 then round(coalesce(s.price_override, p.monthly_price) * (100 - s.discount_percent) / 100.0, 2)
               else coalesce(s.price_override, p.monthly_price) end), 0)::numeric(12,2)::text
        from public.gym_saas_subscriptions s
        join public.saas_plans p on p.code = s.plan_code
        join public.gyms g on g.id = s.gym_id
       where s.status in ('active', 'past_due')
         and private.gym_courtesy_until(s.gym_id) is null
    ),
    'gyms_by_status', (
      select coalesce(jsonb_object_agg(t.status, t.n), '{}'::jsonb)
        from (select g.status, count(*)::int n from public.gyms g group by g.status) t
    ),
    'gyms_by_plan', (
      select coalesce(jsonb_object_agg(t.plan_code, t.n), '{}'::jsonb)
        from (select s.plan_code, count(*)::int n from public.gym_saas_subscriptions s group by s.plan_code) t
    ),
    'saas_invoices_overdue', (
      select count(*)::int
        from public.saas_invoice_balances b
        join public.gyms g on g.id = b.gym_id
       where b.status in ('open', 'partial')
         and b.due_date < (now() at time zone g.timezone)::date
    ),
    'gyms_at_limit', (
      select count(*)::int
        from public.gym_saas_subscriptions s
        join public.saas_plans p on p.code = private.gym_plan_code(s.gym_id)
       where p.max_active_members is not null
         and private.gym_active_member_count(s.gym_id) >= ceil(p.max_active_members * 0.9)
    ),
    'gyms_trialing', (
      select count(*)::int
        from public.gym_saas_subscriptions s
        join public.gyms g on g.id = s.gym_id
       where g.status = 'active' and s.status = 'trialing'
    ),
    -- Mismo filtro que mrr: el contador explica toda la baja del ingreso mensual, también la de un suspendido.
    'gyms_in_courtesy', (
      select count(*)::int
        from public.gym_saas_subscriptions s
       where s.status in ('active', 'past_due') and private.gym_courtesy_until(s.gym_id) is not null
    ),
    'gyms_read_only_over_limit', (
      select count(*)::int
        from public.gym_saas_subscriptions s
       where s.over_limit_since is not null and private.gym_write_block(s.gym_id) = 'over_limit'
    ),
    'gyms_in_over_limit_grace', (
      select count(*)::int
        from public.gym_saas_subscriptions s
        join public.gyms g on g.id = s.gym_id
       where g.status = 'active' and s.over_limit_since is not null
         and (now() at time zone g.timezone)::date < s.over_limit_since + 7
    ),
    'gyms_without_checkins_7d', (
      select count(*)::int from public.gyms g
       where g.status = 'active'
         and not exists (select 1 from public.checkins k
                          where k.gym_id = g.id and k.created_at > now() - interval '7 days')
    ),
    'active_access_grants', (
      select count(*)::int from public.admin_access_grants
       where closed_at is null and expires_at > now()
    ),
    'jobs_with_error_24h', (
      select count(*)::int from public.job_runs
       where ok = false and started_at > now() - interval '24 hours'
    ),
    'failed_deliveries', (
      select count(*)::int from public.notification_deliveries where status = 'failed'
    )
  ) into v_result;

  perform private.audit('admin.overview', null, 'platform', null, null, '{}'::jsonb, 'platform');
  return v_result;
end $$;

-- Copia de 20261123000003: suma la cortesía (fechas crudas de la última, si está vigente y el plan efectivo).
-- Las claves de antes siguen siendo del plan propio.
create or replace function public.admin_gym_detail(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_gym_id is null then perform private.fail('INVALID_INPUT', 'gym_id'); end if;

  select jsonb_build_object(
    'gym_id', g.id,
    'name', g.name,
    'slug', g.slug,
    'status', g.status,
    'timezone', g.timezone,
    'created_at', g.created_at,
    'plan_code', s.plan_code,
    'plan_name', p.name,
    'subscription_status', s.status,
    'trial_ends_on', s.trial_ends_on,
    'current_period_end', s.current_period_end,
    'price_override', s.price_override,
    'monthly_price', p.monthly_price,
    'active_members', (
      select count(distinct m.id) from public.gym_members m
      join public.memberships ms on ms.gym_member_id = m.id and ms.status = 'active'
      where m.gym_id = g.id and m.status = 'active'
    ),
    'max_active_members', p.max_active_members,
    'staff_count', (select count(*) from public.gym_staff st where st.gym_id = g.id and st.status = 'active'),
    'branch_count', (select count(*) from public.gym_branches b where b.gym_id = g.id and b.active),
    'invoices', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.invoice_id, 'period_start', i.period_start, 'period_end', i.period_end,
               'amount', i.amount, 'paid', i.paid, 'balance', i.balance,
               'status', i.status, 'due_date', i.due_date, 'arca_cae', i.arca_cae) order by i.period_start desc)
      from (select * from public.saas_invoice_balances b where b.gym_id = g.id order by b.period_start desc limit 12) i
    ), '[]'::jsonb)
  ) || jsonb_build_object(
    -- Perfil público del gimnasio (el @usuario es 'slug', que ya está arriba).
    'city', g.city,
    'currency', g.currency,
    'listed', g.listed,
    'join_from_search', g.join_from_search,
    'has_logo', g.logo_path is not null,
    'member_records_active', (select count(*) from public.gym_members m where m.gym_id = g.id and m.status = 'active'),
    'member_records_archived', (select count(*) from public.gym_members m where m.gym_id = g.id and m.status = 'archived'),
    'members_linked', (select count(*) from public.gym_members m
                        where m.gym_id = g.id and m.status = 'active' and m.user_id is not null),
    'members_new_30d', (select count(*) from public.gym_members m
                         where m.gym_id = g.id and m.created_at >= now() - interval '30 days'),
    'checkins_7d', (select count(*) from public.checkins k
                     where k.gym_id = g.id and k.created_at >= now() - interval '7 days'),
    'checkins_30d', (select count(*) from public.checkins k
                      where k.gym_id = g.id and k.created_at >= now() - interval '30 days'),
    'last_checkin_at', (select max(k.created_at) from public.checkins k where k.gym_id = g.id),
    'join_requests_pending', (select count(*) from public.gym_join_requests r
                               where r.gym_id = g.id and r.status = 'pending'),
    -- Solo la cantidad de planes: los precios del gimnasio no se leen.
    'active_plans', (select count(*) from public.gym_plans pl where pl.gym_id = g.id and pl.active),
    'staff_by_role', jsonb_build_object(
      'owner', (select count(*) from public.gym_staff st where st.gym_id = g.id and st.status = 'active' and st.role = 'owner'),
      'reception', (select count(*) from public.gym_staff st where st.gym_id = g.id and st.status = 'active' and st.role = 'reception'),
      'trainer', (select count(*) from public.gym_staff st where st.gym_id = g.id and st.status = 'active' and st.role = 'trainer')
    ),
    -- Última acción de alguien del gimnasio: la plataforma (esta misma consulta) y las tareas no cuentan.
    'last_activity_at', (select max(a.occurred_at) from public.audit_logs a
                          where a.gym_id = g.id and a.actor_kind = 'user')
  ) || jsonb_build_object(
    'discount_percent', s.discount_percent,
    'discount_until', s.discount_until,
    'over_limit_since', s.over_limit_since,
    'early_access', s.early_access,
    'write_block', private.gym_write_block(g.id),
    'courtesy_from', s.courtesy_from,
    'courtesy_until', s.courtesy_until,
    'courtesy_active', private.gym_courtesy_until(g.id) is not null,
    'effective_plan_name', ep.name,
    'effective_max_active_members', ep.max_active_members,
    'promos', coalesce((
      select jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'redeemed_at', r.redeemed_at)
                       order by r.redeemed_at desc)
        from public.promo_redemptions r
        join public.promo_codes c on c.id = r.promo_code_id
       where r.gym_id = g.id
    ), '[]'::jsonb)
  ) into v_result
  from public.gyms g
  join public.gym_saas_subscriptions s on s.gym_id = g.id
  join public.saas_plans p on p.code = s.plan_code
  left join public.saas_plans ep on ep.code = private.gym_plan_code(g.id)
  where g.id = p_gym_id;

  if v_result is null then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('admin.gym_detail', p_gym_id, 'gym', p_gym_id, null, '{}'::jsonb, 'platform');
  return v_result;
end $$;

-- Copia de 20261110000007: el tope de socios es el del plan efectivo (plan_code sigue siendo el propio).
create or replace function public.admin_list_gyms(p_search text default null::text, p_limit integer default 50, p_offset integer default 0)
returns table(gym_id uuid, name text, slug text, status text, plan_code text, saas_status text, active_members integer, max_active_members integer, created_at timestamp with time zone) language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support', 'readonly']);
  perform private.audit('admin.list_gyms', null, 'gym', null, null, '{}'::jsonb, 'platform');
  return query
  select g.id, g.name, g.slug, g.status, s.plan_code, s.status,
         private.gym_active_member_count(g.id), sp.max_active_members, g.created_at
  from public.gyms g
  join public.gym_saas_subscriptions s on s.gym_id = g.id
  join public.saas_plans sp on sp.code = private.gym_plan_code(g.id)
  where p_search is null or g.name ilike '%' || p_search || '%' or g.slug ilike '%' || p_search || '%'
  order by g.created_at desc
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

-- 5. Promos. Copia de 20261122000001: durante la cortesía no se canjean códigos (no gasta días gratis ni
-- meses de descuento mientras no paga), con el código y el texto que ya existen.
create or replace function public.redeem_promo_code(p_gym_id uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_today date;
  v_p     public.promo_codes%rowtype;
  v_s     public.gym_saas_subscriptions%rowtype;
  v_found boolean;
  v_max   integer;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  -- No pasa por assert_gym_writable: canjear un código puede sacarlo del exceso.
  if not exists (select 1 from public.gyms g where g.id = p_gym_id and g.status = 'active') then
    perform private.fail('GYM_NOT_WRITABLE');
  end if;
  perform private.rate_limit('promo_redeem:' || v_uid, 10, 3600);

  -- Los PROMO_* vuelven como {error} y no con private.fail: la excepción revertiría la suma al tope
  -- y se podrían adivinar códigos sin límite.
  select * into v_p from public.promo_codes c
   where c.code = upper(btrim(coalesce(p_code, ''))) and c.active
     for update;
  if not found then return jsonb_build_object('error', 'PROMO_INVALID'); end if;

  select * into v_s from public.gym_saas_subscriptions s where s.gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  v_today := private.gym_today(p_gym_id);
  if private.gym_courtesy_until(p_gym_id) is not null then
    return jsonb_build_object('error', 'PROMO_ALREADY_ACTIVE');
  end if;

  if exists (select 1 from public.promo_redemptions r where r.promo_code_id = v_p.id and r.gym_id = p_gym_id) then
    return jsonb_build_object('error', 'PROMO_ALREADY_USED');
  end if;
  case private.promo_code_problem(v_p)
    when 'expired' then return jsonb_build_object('error', 'PROMO_EXPIRED');
    when 'exhausted' then return jsonb_build_object('error', 'PROMO_EXHAUSTED');
    else null;
  end case;

  if v_p.kind = 'free_days' then
    if v_s.status = 'trialing' then return jsonb_build_object('error', 'PROMO_ALREADY_ACTIVE'); end if;
    select true, sp.max_active_members into v_found, v_max
      from public.saas_plans sp where sp.code = v_p.plan_code and sp.active;
    if v_s.plan_code <> 'free' or v_s.status <> 'active' or v_found is null then
      return jsonb_build_object('error', 'PROMO_NOT_APPLICABLE');
    end if;
    update public.gym_saas_subscriptions
       set plan_code = v_p.plan_code, status = 'trialing',
           trial_ends_on = v_today + v_p.free_days,
           -- Solo destraba el exceso si el plan de la prueba le alcanza.
           over_limit_since = case when v_max is null or private.gym_active_member_count(p_gym_id) <= v_max
                                   then null else over_limit_since end
     where gym_id = p_gym_id
    returning * into v_s;
  else
    if v_s.discount_until is not null and v_s.discount_until >= v_today then
      return jsonb_build_object('error', 'PROMO_ALREADY_ACTIVE');
    end if;
    update public.gym_saas_subscriptions
       set discount_percent = v_p.percent_off,
           discount_from = v_today,
           discount_until = (v_today + make_interval(months => v_p.discount_months))::date - 1
     where gym_id = p_gym_id
    returning * into v_s;
  end if;

  insert into public.promo_redemptions (promo_code_id, gym_id, redeemed_by) values (v_p.id, p_gym_id, v_uid);
  perform private.audit('saas.promo_redeem', p_gym_id, 'promo_code', v_p.id, null,
                        jsonb_build_object('code', v_p.code, 'kind', v_p.kind));

  return jsonb_build_object(
    'kind', v_p.kind,
    'plan_code', v_s.plan_code,
    'trial_ends_on', v_s.trial_ends_on,
    'discount_percent', v_s.discount_percent,
    'discount_until', v_s.discount_until
  );
end $$;

-- 6. Dar, cambiar o quitar (p_until null) la cortesía. Solo superadmin, con segundo factor y sin motivo
-- (decisión del dueño del 14/11/2026). Facturas ya emitidas no se tocan: solo devuelve cuántas la pisan.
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

call private.apply_grants();
