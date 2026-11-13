-- Fase 2 · Códigos de promoción, fin de la prueba, "Elegí tu plan" y solo lectura por exceso de socios.
-- Nada de esto toca el dinero de los socios: solo lo que GymBrOS le cobra al gimnasio.

-- -----------------------------------------------------------------------------
-- Tablas
-- -----------------------------------------------------------------------------
create table public.promo_codes (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{2,30}[A-Z0-9]$'),
  kind             text not null check (kind in ('free_days', 'percent_off')),
  plan_code        text references public.saas_plans (code),
  free_days        integer check (free_days between 1 and 365),
  percent_off      integer check (percent_off between 1 and 100),
  discount_months  integer check (discount_months between 1 and 24),
  expires_on       date,               -- último día válido, en hora de Argentina
  max_redemptions  integer check (max_redemptions > 0),
  active           boolean not null default true,
  note             text check (char_length(note) <= 200),
  created_by       uuid not null references auth.users (id),
  created_at       timestamptz not null default now(),
  check (
    (kind = 'free_days' and plan_code is not null and free_days is not null
       and percent_off is null and discount_months is null)
    or (kind = 'percent_off' and percent_off is not null and discount_months is not null
       and plan_code is null and free_days is null)
  )
);

create table public.promo_redemptions (
  id             uuid primary key default gen_random_uuid(),
  promo_code_id  uuid not null references public.promo_codes (id),
  gym_id         uuid not null references public.gyms (id) on delete restrict,
  redeemed_by    uuid not null references auth.users (id),
  redeemed_at    timestamptz not null default now(),
  unique (promo_code_id, gym_id)
);
create index promo_redemptions_gym on public.promo_redemptions (gym_id);

alter table public.gym_saas_subscriptions
  add column discount_percent integer check (discount_percent between 1 and 100),
  -- Primer y último día (inclusive) del descuento: N meses son N facturas, ni una más ni una de antes.
  add column discount_from    date,
  add column discount_until   date,
  add column over_limit_since date,
  add constraint gym_saas_subscriptions_discount_pair check (
    (discount_percent is null) = (discount_until is null) and (discount_percent is null) = (discount_from is null));

-- Los códigos son secretos: sin políticas, la app no los lee (la Admin va por RPC).
alter table public.promo_codes       enable row level security;
alter table public.promo_redemptions enable row level security;
create policy promo_redemptions_select on public.promo_redemptions for select to authenticated
using (private.has_gym_role(gym_id, array['owner']));

-- -----------------------------------------------------------------------------
-- Qué bloquea la escritura: null | 'suspended' | 'over_limit'
-- -----------------------------------------------------------------------------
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
  left join public.saas_plans p on p.code = s.plan_code;
$$;

create or replace function private.assert_gym_writable(p_gym_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_block text := private.gym_write_block(p_gym_id);
begin
  if v_block = 'suspended' then
    perform private.fail('GYM_NOT_WRITABLE');
  elsif v_block = 'over_limit' then
    perform private.fail('GYM_OVER_LIMIT');
  end if;
end $$;

-- Para lo que baja socios activos: en solo lectura por exceso tiene que poder hacerse.
create or replace function private.assert_gym_not_suspended(p_gym_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.gym_write_block(p_gym_id) = 'suspended' then
    perform private.fail('GYM_NOT_WRITABLE');
  end if;
end $$;

-- Copia de 20261114000001: solo cambia assert_gym_writable → assert_gym_not_suspended.
create or replace function public.cancel_membership(
  p_gym_id uuid, p_membership_id uuid, p_effective_date date, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
  v_name  text;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_not_suspended(p_gym_id);

  perform 1 from public.gym_members gm
   where gm.id = (select m.gym_member_id from public.memberships m where m.id = p_membership_id and m.gym_id = p_gym_id)
     for update;
  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_effective_date is null or p_effective_date < greatest(v_today, v_ms.start_date) then
    perform private.fail('INVALID_INPUT', 'effective_date');
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 300 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  -- Las cuotas pagadas o del período en curso quedan; las de períodos posteriores a la baja sin pagos se anulan.
  update public.memberships
     set cancel_effective_date = p_effective_date,
         cancel_reason = btrim(p_reason),
         cancelled_by = (select auth.uid()),
         status = case when p_effective_date <= v_today then 'ended' else status end,
         ended_at = case when p_effective_date <= v_today then now() else ended_at end
   where id = p_membership_id;
  perform private.void_unpaid_invoices(p_membership_id, p_effective_date, null, 'Baja del plan');

  select p.name into v_name from public.gym_plans p where p.id = v_ms.plan_id;
  perform private.notify_member(
    p_gym_id, v_ms.gym_member_id, 'membership_cancelled.v1',
    jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = p_gym_id),
                       'plan_name', v_name, 'effective_date', p_effective_date),
    'membership_cancel:' || p_membership_id);

  perform private.audit('membership.cancel', p_gym_id, 'membership', p_membership_id, btrim(p_reason));
end $$;

-- Copia de 20261111000003: archivar no sube el conteo (exige que no tenga planes activos) y el dueño
-- decidió que en solo lectura se puede archivar.
create or replace function public.archive_gym_member(p_gym_id uuid, p_member_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_not_suspended(p_gym_id);

  if exists (select 1 from public.memberships ms
              where ms.gym_id = p_gym_id and ms.gym_member_id = p_member_id and ms.status = 'active') then
    perform private.fail('HAS_ACTIVE_MEMBERSHIP');
  end if;

  update public.gym_members set status = 'archived'
   where id = p_member_id and gym_id = p_gym_id and status = 'active';
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('member.archive', p_gym_id, 'gym_member', p_member_id, nullif(btrim(coalesce(p_reason, '')), ''));
end $$;

-- Copia de 20261121000003: desactivar una sede sin tocar nada más baja el uso, así que anda en solo lectura
-- (si no, un gimnasio con 2 sedes tras una prueba de Max no podría elegir Estándar ni Plus).
create or replace function public.update_branch(
  p_branch_id uuid, p_name text, p_address text, p_active boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_gym_id uuid;
  v_was_active boolean;
  v_name text;
  v_address text;
begin
  select b.gym_id, b.active, b.name, b.address into v_gym_id, v_was_active, v_name, v_address
    from public.gym_branches b where b.id = p_branch_id;
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.assert_gym_role(v_gym_id, array['owner']);
  if p_active is false and v_was_active and btrim(coalesce(p_name, '')) = v_name
     and nullif(btrim(coalesce(p_address, '')), '') is not distinct from v_address then
    perform private.assert_gym_not_suspended(v_gym_id);
  else
    perform private.assert_gym_writable(v_gym_id);
  end if;

  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    perform private.fail('INVALID_INPUT', 'name');
  end if;
  if p_address is not null and char_length(p_address) > 200 then
    perform private.fail('INVALID_INPUT', 'address');
  end if;
  if p_active is null then perform private.fail('INVALID_INPUT', 'active'); end if;

  perform 1 from public.gyms g where g.id = v_gym_id for update;
  select b.active into v_was_active from public.gym_branches b where b.id = p_branch_id;
  -- Reactivar una sede es sumar una: sin esto, un plan sin sedes las prendería de a una.
  if p_active and not v_was_active then
    perform private.assert_branch_slot(v_gym_id);
  end if;
  if not p_active and (
    select count(*) from public.gym_branches b where b.gym_id = v_gym_id and b.active and b.id <> p_branch_id
  ) = 0 then
    perform private.fail('INVALID_INPUT', 'last_branch');
  end if;

  update public.gym_branches
     set name = btrim(p_name), address = nullif(btrim(coalesce(p_address, '')), ''), active = p_active
   where id = p_branch_id;

  perform private.audit('gym.branch_update', v_gym_id, 'gym_branch', p_branch_id,
                        null, jsonb_build_object('active', p_active));
end $$;

-- -----------------------------------------------------------------------------
-- Un solo gimnasio Free por dueño. Cuenta también el que está en prueba: al terminar pasa a Gratis.
-- -----------------------------------------------------------------------------
create or replace function private.free_slot_taken(p_owner uuid, p_except_gym uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.gyms g join public.gym_saas_subscriptions s on s.gym_id = g.id
     where g.created_by = p_owner and g.id is distinct from p_except_gym
       and (s.plan_code = 'free' or s.status = 'trialing') and s.status <> 'cancelled'
  );
$$;

-- Copia de 20261110000007: solo cambia el control del gimnasio Free (ahora private.free_slot_taken).
create or replace function public.create_gym(
  p_name text, p_slug text, p_branch_name text,
  p_timezone text default 'America/Argentina/Buenos_Aires'
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_org    uuid;
  v_gym    uuid;
  v_dummy  timestamp;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if not exists (select 1 from public.profiles where user_id = v_uid) then perform private.fail('PROFILE_REQUIRED'); end if;
  perform private.rate_limit('create_gym:' || v_uid, 3, 86400);

  if p_name is null or char_length(btrim(p_name)) not between 2 and 120 then perform private.fail('INVALID_INPUT', 'name'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then perform private.fail('INVALID_INPUT', 'slug'); end if;
  if p_branch_name is null or char_length(btrim(p_branch_name)) not between 1 and 80 then perform private.fail('INVALID_INPUT', 'branch_name'); end if;
  begin
    v_dummy := now() at time zone p_timezone;
  exception when others then
    perform private.fail('INVALID_INPUT', 'timezone');
  end;

  -- Un solo gimnasio Free por dueño (control de abuso)
  if private.free_slot_taken(v_uid, null) then
    perform private.fail('FREE_PLAN_ALREADY_USED');
  end if;

  insert into public.organizations (name, created_by) values (btrim(p_name), v_uid) returning id into v_org;
  begin
    insert into public.gyms (organization_id, name, slug, timezone, created_by)
    values (v_org, btrim(p_name), p_slug, p_timezone, v_uid) returning id into v_gym;
  exception when unique_violation then
    perform private.fail('SLUG_TAKEN');
  end;
  insert into public.gym_settings (gym_id) values (v_gym);
  insert into public.gym_branches (gym_id, name) values (v_gym, btrim(p_branch_name));
  insert into public.gym_staff (gym_id, user_id, role) values (v_gym, v_uid, 'owner');
  insert into public.gym_saas_subscriptions (gym_id, plan_code, status, current_period_start)
  values (v_gym, 'free', 'active', private.gym_today(v_gym));

  perform private.audit('gym.create', v_gym, 'gym', v_gym);
  return v_gym;
end $$;

-- -----------------------------------------------------------------------------
-- Códigos de promoción (app)
-- -----------------------------------------------------------------------------

-- null si el código se puede usar; si no, 'expired' o 'exhausted'.
create or replace function private.promo_code_problem(p_code public.promo_codes)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p_code.expires_on is not null
         and p_code.expires_on < (now() at time zone 'America/Argentina/Buenos_Aires')::date then 'expired'
    when p_code.max_redemptions is not null
         and (select count(*) from public.promo_redemptions r where r.promo_code_id = p_code.id) >= p_code.max_redemptions
      then 'exhausted'
  end;
$$;

create or replace function public.check_promo_code(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_p      public.promo_codes%rowtype;
  v_reason text;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('promo_check:' || v_uid, 30, 3600);

  -- Un código pausado responde igual que uno que no existe.
  select * into v_p from public.promo_codes c
   where c.code = upper(btrim(coalesce(p_code, ''))) and c.active;
  v_reason := case when v_p.id is null then 'not_found' else private.promo_code_problem(v_p) end;

  return jsonb_build_object(
    'valid', v_reason is null,
    'reason', v_reason,
    'kind', v_p.kind,
    'plan_code', v_p.plan_code,
    'plan_name', (select sp.name from public.saas_plans sp where sp.code = v_p.plan_code),
    'free_days', v_p.free_days,
    'percent_off', v_p.percent_off,
    'discount_months', v_p.discount_months,
    'expires_on', v_p.expires_on
  );
end $$;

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

-- -----------------------------------------------------------------------------
-- "Elegí tu plan": el dueño cambia de plan solo, con efecto inmediato. La factura la emite el equipo.
-- -----------------------------------------------------------------------------
create or replace function public.choose_saas_plan(p_gym_id uuid, p_plan_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date;
  v_from  text;
  v_p     public.saas_plans%rowtype;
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
  if private.gym_active_member_count(p_gym_id) > coalesce(v_p.max_active_members, 2147483647)
     or (select count(*) from public.gym_branches b where b.gym_id = p_gym_id and b.active)
        > coalesce(v_p.max_branches, 2147483647)
     or (select count(*) from public.gym_staff st where st.gym_id = p_gym_id and st.status = 'active')
        > coalesce(v_p.max_staff, 2147483647) then
    perform private.fail('PLAN_TOO_SMALL');
  end if;

  v_today := private.gym_today(p_gym_id);
  v_from := v_s.plan_code;
  v_old_price := case when v_from <> p_plan_code then v_s.price_override end;
  update public.gym_saas_subscriptions
     set plan_code = p_plan_code,
         -- past_due sigue past_due: la deuda con GymBrOS no se borra cambiando de plan.
         status = case when status = 'past_due' then 'past_due' else 'active' end,
         trial_ends_on = null, current_period_start = v_today, over_limit_since = null,
         -- El precio especial se negoció para el plan anterior: con otro plan rige el de lista.
         price_override = case when plan_code = p_plan_code then price_override end
   where gym_id = p_gym_id
  returning * into v_s;

  perform private.audit('saas.plan_choose', p_gym_id, 'gym', p_gym_id, null,
                        jsonb_strip_nulls(jsonb_build_object('from', v_from, 'to', p_plan_code,
                                                             'price_override_cleared', v_old_price)));
  return jsonb_build_object('plan_code', v_s.plan_code, 'status', v_s.status);
end $$;

-- -----------------------------------------------------------------------------
-- Estado del plan para el panel (banner y bloqueos). Copia de 20261111000016 con los campos nuevos.
-- -----------------------------------------------------------------------------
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
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);

  select g.status, s.status, s.plan_code, s.current_period_end, p.name, p.max_active_members,
         s.trial_ends_on, s.over_limit_since, s.discount_percent, s.discount_until
    into v_status, v_sub, v_plan, v_end, v_name, v_max, v_trial, v_over, v_discount, v_until
    from public.gyms g
    left join public.gym_saas_subscriptions s on s.gym_id = g.id
    left join public.saas_plans p on p.code = s.plan_code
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
    'writable', v_block is null
  );
end $$;

-- -----------------------------------------------------------------------------
-- Tarea diaria: fin de la prueba, aviso de prueba por vencer y exceso de socios.
-- -----------------------------------------------------------------------------
create or replace function private.notify_gym_owners(p_gym_id uuid, p_template text, p_payload jsonb, p_dedupe_key text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
begin
  for v_owner in
    select st.user_id from public.gym_staff st where st.gym_id = p_gym_id and st.role = 'owner' and st.status = 'active'
  loop
    -- dedupe_key es único en toda la tabla: lleva el usuario para que cada dueño reciba el suyo.
    perform private.notify_user(v_owner, p_gym_id, p_template, p_payload, p_dedupe_key || ':' || v_owner);
  end loop;
end $$;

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
      select sp.max_active_members, sp.name into v_max, v_plan from public.saas_plans sp where sp.code = v_s.plan_code;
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

      v_n := v_n + 1;
    exception when others then
      v_err := v_err + 1;
      v_last := sqlerrm;
    end;
  end loop;
  perform private.job_finish(v_run, v_n, v_err, v_last);
end $$;

-- -----------------------------------------------------------------------------
-- Admin: lo que cambia en las funciones que ya existían
-- -----------------------------------------------------------------------------

-- Copia de 20261117000001: el monto por defecto descuenta el % si el período empieza dentro del descuento.
create or replace function public.admin_issue_saas_invoice(
  p_gym_id uuid, p_period_start date, p_period_end date, p_due_date date, p_amount numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amount numeric(12,2);
  v_currency text;
  v_id uuid;
  v_discount integer;
  v_discount_from date;
  v_discount_until date;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_period_start is null or p_period_end is null or p_due_date is null then
    perform private.fail('INVALID_INPUT', 'dates');
  end if;
  if p_period_end <= p_period_start or (p_period_end - p_period_start) > 366 then
    perform private.fail('INVALID_INPUT', 'period');
  end if;

  select coalesce(s.price_override, sp.monthly_price), g.currency, s.discount_percent, s.discount_from, s.discount_until
    into v_amount, v_currency, v_discount, v_discount_from, v_discount_until
    from public.gym_saas_subscriptions s
    join public.saas_plans sp on sp.code = s.plan_code
    join public.gyms g on g.id = s.gym_id
   where s.gym_id = p_gym_id;
  if v_amount is null then perform private.fail('NOT_FOUND', 'gym'); end if;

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

-- Copia de 20261111000021: MRR con el descuento vigente y conteos de prueba y exceso.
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
        join public.saas_plans p on p.code = s.plan_code
       where p.max_active_members is not null
         and private.gym_active_member_count(s.gym_id) >= ceil(p.max_active_members * 0.9)
    ),
    'gyms_trialing', (
      select count(*)::int
        from public.gym_saas_subscriptions s
        join public.gyms g on g.id = s.gym_id
       where g.status = 'active' and s.status = 'trialing'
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

-- Copia de 20261117000001 con descuento, exceso y códigos usados al final.
create or replace function public.admin_gym_detail(p_gym_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
    'write_block', private.gym_write_block(g.id),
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
  where g.id = p_gym_id;

  if v_result is null then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('admin.gym_detail', p_gym_id, 'gym', p_gym_id, null, '{}'::jsonb, 'platform');
  return v_result;
end $$;

-- Copia de 20261111000017: solo se extiende una prueba que está corriendo.
create or replace function public.admin_extend_trial(p_gym_id uuid, p_until date, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_before date;
  v_status text;
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support']);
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

-- Copia de 20261111000017: si el gimnasio estaba en prueba, el plan que pone el equipo la termina
-- (si no, la tarea diaria lo pasaría a Gratis al vencer la prueba).
create or replace function public.admin_change_gym_plan(p_gym_id uuid, p_plan_code text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_from   text;
  v_status text;
  v_use    integer;
  v_max    integer;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_plan_code is null or not exists (select 1 from public.saas_plans where code = p_plan_code) then
    perform private.fail('NOT_FOUND', 'plan');
  end if;

  select plan_code, status into v_from, v_status from public.gym_saas_subscriptions where gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if v_status = 'trialing' then
    update public.gym_saas_subscriptions
       set plan_code = p_plan_code, status = 'active', trial_ends_on = null,
           current_period_start = private.gym_today(p_gym_id)
     where gym_id = p_gym_id;
  else
    update public.gym_saas_subscriptions set plan_code = p_plan_code where gym_id = p_gym_id;
  end if;

  v_use := private.gym_active_member_count(p_gym_id);
  select max_active_members into v_max from public.saas_plans where code = p_plan_code;

  perform private.audit('admin.gym_plan', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('from', v_from, 'to', p_plan_code, 'active_members', v_use,
                                           'trial_ended', v_status = 'trialing'), 'platform');

  -- Si el plan nuevo tiene menos lugares que el uso actual, se aplica igual y se avisa.
  return jsonb_build_object(
    'plan_code', p_plan_code,
    'active_members', v_use,
    'max_active_members', v_max,
    'over_limit', v_max is not null and v_use > v_max
  );
end $$;

-- -----------------------------------------------------------------------------
-- Admin: códigos de promoción y embudo de altas
-- -----------------------------------------------------------------------------
create or replace function public.admin_create_promo_code(
  p_code text, p_kind text, p_plan_code text, p_free_days integer, p_percent_off integer,
  p_discount_months integer, p_expires_on date, p_max_redemptions integer, p_note text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id   uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);

  if v_code !~ '^[A-Z0-9][A-Z0-9-]{2,30}[A-Z0-9]$' then perform private.fail('INVALID_INPUT', 'code'); end if;
  if p_kind is null or p_kind not in ('free_days', 'percent_off') then perform private.fail('INVALID_INPUT', 'kind'); end if;
  if p_kind = 'free_days' then
    -- Días gratis de un plan pago y vigente: los del plan Gratis no tienen sentido.
    if p_plan_code is null or p_plan_code = 'free'
       or not exists (select 1 from public.saas_plans sp where sp.code = p_plan_code and sp.active) then
      perform private.fail('INVALID_INPUT', 'plan_code');
    end if;
    if p_free_days is null or p_free_days not between 1 and 365 then perform private.fail('INVALID_INPUT', 'free_days'); end if;
  else
    if p_percent_off is null or p_percent_off not between 1 and 100 then perform private.fail('INVALID_INPUT', 'percent_off'); end if;
    if p_discount_months is null or p_discount_months not between 1 and 24 then
      perform private.fail('INVALID_INPUT', 'discount_months');
    end if;
  end if;
  if p_expires_on is not null and p_expires_on < (now() at time zone 'America/Argentina/Buenos_Aires')::date then
    perform private.fail('INVALID_INPUT', 'expires_on');
  end if;
  if p_max_redemptions is not null and p_max_redemptions not between 1 and 100000 then
    perform private.fail('INVALID_INPUT', 'max_redemptions');
  end if;
  if char_length(v_note) > 200 then perform private.fail('INVALID_INPUT', 'note'); end if;

  -- Los campos del otro tipo se ignoran: el formulario puede mandarlos todos.
  begin
    insert into public.promo_codes (code, kind, plan_code, free_days, percent_off, discount_months,
                                    expires_on, max_redemptions, note, created_by)
    values (v_code, p_kind,
            case when p_kind = 'free_days' then p_plan_code end,
            case when p_kind = 'free_days' then p_free_days end,
            case when p_kind = 'percent_off' then p_percent_off end,
            case when p_kind = 'percent_off' then p_discount_months end,
            p_expires_on, p_max_redemptions, v_note, (select auth.uid()))
    returning id into v_id;
  exception when unique_violation then
    perform private.fail('ALREADY_EXISTS');
  end;

  perform private.audit('admin.promo_create', null, 'promo_code', v_id, null,
                        jsonb_build_object('code', v_code, 'kind', p_kind), 'platform');
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.admin_set_promo_code_active(p_id uuid, p_active boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if p_id is null then perform private.fail('INVALID_INPUT', 'id'); end if;
  if p_active is null then perform private.fail('INVALID_INPUT', 'active'); end if;

  update public.promo_codes set active = p_active where id = p_id;
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('admin.promo_active', null, 'promo_code', p_id, null,
                        jsonb_build_object('active', p_active), 'platform');
  return jsonb_build_object('id', p_id, 'active', p_active);
end $$;

create or replace function public.admin_list_promo_codes()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support', 'readonly']);

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', c.id, 'code', c.code, 'kind', c.kind, 'plan_code', c.plan_code,
             'plan_name', (select sp.name from public.saas_plans sp where sp.code = c.plan_code),
             'free_days', c.free_days, 'percent_off', c.percent_off, 'discount_months', c.discount_months,
             'expires_on', c.expires_on, 'max_redemptions', c.max_redemptions, 'active', c.active,
             'note', c.note, 'created_by', c.created_by, 'created_at', c.created_at,
             'redemptions', (select count(*)::int from public.promo_redemptions r where r.promo_code_id = c.id),
             'last_redeemed_at', (select max(r.redeemed_at) from public.promo_redemptions r where r.promo_code_id = c.id)
           ) order by c.created_at desc)
      from public.promo_codes c
  ), '[]'::jsonb);
end $$;

create or replace function public.admin_promo_redemptions(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support', 'readonly']);
  if p_id is null then perform private.fail('INVALID_INPUT', 'id'); end if;
  if not exists (select 1 from public.promo_codes c where c.id = p_id) then perform private.fail('NOT_FOUND'); end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('gym_id', g.id, 'gym_name', g.name, 'slug', g.slug, 'redeemed_at', r.redeemed_at)
                     order by r.redeemed_at desc)
      from public.promo_redemptions r
      join public.gyms g on g.id = r.gym_id
     where r.promo_code_id = p_id
  ), '[]'::jsonb);
end $$;

-- Embudo de altas: hasta qué paso llegó cada gimnasio creado en los últimos p_days días.
-- Solo existencia de filas; nunca precios ni plata de los gimnasios (AGENTS.md §2.7).
create or replace function public.admin_signup_funnel(p_days integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_since  timestamptz;
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support', 'readonly']);
  if p_days is null or p_days not between 1 and 365 then perform private.fail('INVALID_INPUT', 'days'); end if;
  v_since := now() - make_interval(days => p_days);

  with f as (
    select g.id, g.name, g.slug, g.created_at, s.plan_code, sp.name as plan_name, s.status,
           exists (select 1 from public.gym_plans pl where pl.gym_id = g.id) as has_plan,
           exists (select 1 from public.gym_members m where m.gym_id = g.id) as has_member,
           exists (select 1 from public.checkins k where k.gym_id = g.id) as has_checkin,
           exists (select 1 from public.gym_members m where m.gym_id = g.id and m.user_id is not null) as has_linked,
           coalesce(sp.monthly_price > 0 and s.status = 'active', false) as paid,
           (select c.code from public.promo_redemptions r join public.promo_codes c on c.id = r.promo_code_id
             where r.gym_id = g.id order by r.redeemed_at limit 1) as promo_code
      from public.gyms g
      left join public.gym_saas_subscriptions s on s.gym_id = g.id
      left join public.saas_plans sp on sp.code = s.plan_code
     where g.created_at >= v_since
  ), steps as (
    select f.*, case when f.paid then 'pago' when f.has_checkin then 'checkin' when f.has_member then 'socio'
                     when f.has_plan then 'plan' else 'alta' end as step
      from f
  )
  select jsonb_build_object(
    'since', v_since,
    'created', count(*)::int,
    'with_plan', (count(*) filter (where has_plan))::int,
    'with_member', (count(*) filter (where has_member))::int,
    'with_checkin', (count(*) filter (where has_checkin))::int,
    'with_linked_member', (count(*) filter (where has_linked))::int,
    'paid', (count(*) filter (where paid))::int,
    'trialing', (count(*) filter (where status = 'trialing'))::int,
    'with_promo', (count(*) filter (where promo_code is not null))::int,
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
               'gym_id', t.id, 'name', t.name, 'slug', t.slug, 'created_at', t.created_at,
               'plan_code', t.plan_code, 'plan_name', t.plan_name, 'status', t.status, 'step', t.step,
               'promo_code', t.promo_code)
             order by t.created_at desc)
        from (select * from steps order by created_at desc limit 30) t
    ), '[]'::jsonb)
  ) into v_result
  from steps;

  return v_result;
end $$;

call private.apply_grants();
