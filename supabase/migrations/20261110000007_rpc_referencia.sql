-- =============================================================================
-- GymBrOS v1 · 0007 · RPC de referencia (escrituras)
-- Patrón OBLIGATORIO de toda RPC que escribe (copiarlo en las que falten):
--   1. security definer + set search_path = '' + nombres calificados
--   2. autorización primero: private.assert_gym_role / assert_platform_role
--   3. private.assert_gym_writable(gym) si toca datos operativos del gimnasio
--   4. validar TODOS los parámetros (null, rangos, largo, pertenencia al gimnasio)
--   5. bloquear la fila que serializa la operación (for update) si hay concurrencia
--   6. escribir + private.audit(...) + avisos, todo en la misma transacción
--   7. errores con private.fail('CODIGO') — la app traduce el código
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Estado de acceso del socio (semáforo de la recepción)
--   red    : sin membresía activa, pausada hoy, o deuda vencida más allá de la gracia
--   yellow : deuda que vence en los próximos due_soon_days o vencida dentro de la gracia
--   green  : al día
-- -----------------------------------------------------------------------------
create or replace function private.member_access_status(p_gym_member_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_gym       uuid;
  v_today     date;
  v_grace     integer;
  v_soon      integer;
  v_active    boolean;
  v_oldest    date;
begin
  select m.gym_id, private.gym_today(m.gym_id), s.grace_days, s.due_soon_days
    into v_gym, v_today, v_grace, v_soon
  from public.gym_members m
  join public.gym_settings s on s.gym_id = m.gym_id
  where m.id = p_gym_member_id;

  if v_gym is null then
    return 'red';
  end if;

  select exists (
    select 1 from public.memberships ms
    where ms.gym_member_id = p_gym_member_id and ms.status = 'active'
      and (ms.cancel_effective_date is null or ms.cancel_effective_date > v_today)
      and not (ms.paused_from is not null and v_today >= ms.paused_from and v_today < ms.paused_until)
  ) into v_active;

  if not v_active then
    return 'red';
  end if;

  select min(b.due_date) into v_oldest
  from public.invoice_balances b
  where b.gym_member_id = p_gym_member_id and b.status in ('open', 'partial');

  if v_oldest is null then
    return 'green';
  elsif v_oldest + v_grace < v_today then
    return 'red';
  elsif v_oldest <= v_today + v_soon then
    return 'yellow';
  end if;
  return 'green';
end $$;

-- Apto vigente (sí/no) — lo que puede ver la recepción
create or replace function private.medical_valid(p_gym_member_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select mc.expires_on >= private.gym_today(mc.gym_id)
    from public.medical_clearances mc
    where mc.gym_member_id = p_gym_member_id
    order by mc.created_at desc
    limit 1
  ), false);
$$;

-- -----------------------------------------------------------------------------
-- Sesión: a dónde puede entrar el usuario (se llama después del login)
-- -----------------------------------------------------------------------------
create or replace function public.my_workspaces()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id',        (select auth.uid()),
    'aal',            coalesce((select auth.jwt()) ->> 'aal', 'aal1'),
    'has_profile',    exists (select 1 from public.profiles p where p.user_id = (select auth.uid())),
    'has_phone',      exists (select 1 from public.user_contacts c where c.user_id = (select auth.uid()) and c.kind = 'phone'),
    'platform_role',  (select ps.role from public.platform_staff ps where ps.user_id = (select auth.uid()) and ps.active),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object('gym_id', g.id, 'gym_name', g.name, 'slug', g.slug, 'role', s.role) order by g.name)
      from public.gym_staff s join public.gyms g on g.id = s.gym_id
      where s.user_id = (select auth.uid()) and s.status = 'active'
    ), '[]'::jsonb),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object('gym_id', g.id, 'gym_name', g.name, 'slug', g.slug, 'gym_member_id', m.id) order by g.name)
      from public.gym_members m join public.gyms g on g.id = m.gym_id
      where m.user_id = (select auth.uid()) and m.status = 'active'
    ), '[]'::jsonb)
  );
$$;

-- -----------------------------------------------------------------------------
-- Onboarding de la persona
-- -----------------------------------------------------------------------------
create or replace function public.upsert_my_profile(
  p_display_name text, p_adult_declared boolean, p_terms_version text, p_privacy_version text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 80 then
    perform private.fail('INVALID_INPUT', 'display_name');
  end if;
  if p_adult_declared is not true then perform private.fail('ADULT_REQUIRED'); end if;
  if p_terms_version is null or p_privacy_version is null then perform private.fail('INVALID_INPUT', 'versions'); end if;

  insert into public.profiles (user_id, display_name, adult_declared_at, terms_version, terms_accepted_at,
                               privacy_version, privacy_accepted_at)
  values (v_uid, btrim(p_display_name), now(), p_terms_version, now(), p_privacy_version, now())
  on conflict (user_id) do update set
    display_name        = excluded.display_name,
    terms_version       = excluded.terms_version,
    terms_accepted_at   = case when public.profiles.terms_version is distinct from excluded.terms_version
                               then now() else public.profiles.terms_accepted_at end,
    privacy_version     = excluded.privacy_version,
    privacy_accepted_at = case when public.profiles.privacy_version is distinct from excluded.privacy_version
                               then now() else public.profiles.privacy_accepted_at end;
end $$;

-- El servidor cifra el teléfono y calcula el HMAC; acá solo se guarda.
-- Cambiar el teléfono borra la verificación anterior.
create or replace function public.set_my_phone(p_encrypted text, p_hmac text, p_hint text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('set_phone:' || v_uid, 5, 3600);
  if p_encrypted is null or p_encrypted not like 'v1:%' or p_hmac !~ '^[0-9a-f]{64}$' or p_hint !~ '^[0-9]{2,4}$' then
    perform private.fail('INVALID_INPUT');
  end if;

  insert into public.user_contacts (user_id, kind, value_encrypted, value_hmac, value_hint)
  values (v_uid, 'phone', p_encrypted, p_hmac, p_hint)
  on conflict (user_id, kind) do update set
    value_encrypted     = excluded.value_encrypted,
    value_hmac          = excluded.value_hmac,
    value_hint          = excluded.value_hint,
    verified_at         = case when public.user_contacts.value_hmac = excluded.value_hmac
                               then public.user_contacts.verified_at end,
    verification_method = case when public.user_contacts.value_hmac = excluded.value_hmac
                               then public.user_contacts.verification_method end,
    verified_by         = case when public.user_contacts.value_hmac = excluded.value_hmac
                               then public.user_contacts.verified_by end;

  perform private.audit('contact.phone_set', null, 'user', v_uid);
end $$;

-- -----------------------------------------------------------------------------
-- Alta de gimnasio (el dueño debe tener MFA activo)
-- -----------------------------------------------------------------------------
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
  if exists (
    select 1 from public.gyms g join public.gym_saas_subscriptions s on s.gym_id = g.id
    where g.created_by = v_uid and s.plan_code = 'free' and s.status <> 'cancelled'
  ) then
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
-- Alta de socio (ficha). Detecta duplicados por teléfono o email dentro del
-- gimnasio; si hay y no se forzó, NO crea y devuelve los candidatos.
-- -----------------------------------------------------------------------------
create or replace function public.create_gym_member(
  p_gym_id uuid, p_display_name text,
  p_phone_encrypted text default null, p_phone_hmac text default null, p_phone_hint text default null,
  p_email_encrypted text default null, p_email_hmac text default null, p_email_hint text default null,
  p_allow_duplicate boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id   uuid;
  v_dups jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 120 then
    perform private.fail('INVALID_INPUT', 'display_name');
  end if;
  if p_phone_hmac is null and p_email_hmac is null then
    perform private.fail('INVALID_INPUT', 'phone_or_email_required');
  end if;

  -- Serializa altas concurrentes del mismo contacto en el mismo gimnasio
  perform pg_advisory_xact_lock(hashtextextended(p_gym_id::text || coalesce(p_phone_hmac, p_email_hmac), 0));

  if not coalesce(p_allow_duplicate, false) then
    select jsonb_agg(jsonb_build_object('gym_member_id', m.id, 'display_name', m.display_name,
                                        'phone_hint', m.phone_hint, 'email_hint', m.email_hint))
      into v_dups
    from public.gym_members m
    where m.gym_id = p_gym_id and m.status = 'active'
      and ((p_phone_hmac is not null and m.phone_hmac = p_phone_hmac)
        or (p_email_hmac is not null and m.email_hmac = p_email_hmac));
    if v_dups is not null then
      return jsonb_build_object('status', 'duplicate', 'candidates', v_dups);
    end if;
  end if;

  insert into public.gym_members (gym_id, display_name, phone_encrypted, phone_hmac, phone_hint,
                                  email_encrypted, email_hmac, email_hint, source, created_by)
  values (p_gym_id, btrim(p_display_name), p_phone_encrypted, p_phone_hmac, p_phone_hint,
          p_email_encrypted, p_email_hmac, p_email_hint, 'manual', (select auth.uid()))
  returning id into v_id;

  perform private.audit('member.create', p_gym_id, 'gym_member', v_id);
  return jsonb_build_object('status', 'created', 'gym_member_id', v_id);
end $$;

-- Ver el teléfono o email COMPLETO: devuelve el cifrado y deja auditoría.
-- El servidor lo descifra y lo muestra; nunca se cachea.
create or replace function public.reveal_member_contact(p_gym_id uuid, p_gym_member_id uuid, p_kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_value text;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.rate_limit('reveal:' || (select auth.uid()), 60, 3600);
  if p_kind not in ('phone', 'email') then perform private.fail('INVALID_INPUT', 'kind'); end if;

  select case p_kind when 'phone' then m.phone_encrypted else m.email_encrypted end into v_value
  from public.gym_members m where m.id = p_gym_member_id and m.gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('member.contact_revealed', p_gym_id, 'gym_member', p_gym_member_id, null,
                        jsonb_build_object('kind', p_kind));
  return v_value;
end $$;

-- -----------------------------------------------------------------------------
-- Emisión de cuotas de UNA membresía hasta "hoy + invoice_lead_days"
-- -----------------------------------------------------------------------------
create or replace function private.emit_invoices_for_membership(p_membership_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  m        public.memberships%rowtype;
  pl       public.gym_plans%rowtype;
  v_lead   integer;
  v_today  date;
  v_start  date;
  v_end    date;
  v_price  public.gym_plan_prices%rowtype;
  v_emitted integer := 0;
  v_loops  integer := 0;
begin
  select * into m from public.memberships where id = p_membership_id for update;
  if not found or m.status <> 'active' then
    return 0;
  end if;
  select * into pl from public.gym_plans where id = m.plan_id;
  select s.invoice_lead_days into v_lead from public.gym_settings s where s.gym_id = m.gym_id;
  v_today := private.gym_today(m.gym_id);

  loop
    v_loops := v_loops + 1;
    exit when v_loops > 36;                                   -- tope de seguridad
    v_start := private.period_start(m.anchor_date, pl.period_unit, pl.period_count, m.periods_emitted);
    exit when v_start > v_today + v_lead;
    exit when m.cancel_effective_date is not null and v_start >= m.cancel_effective_date;
    v_end := private.period_start(m.anchor_date, pl.period_unit, pl.period_count, m.periods_emitted + 1);

    -- Períodos que empiezan dentro de una pausa no se cobran
    if not (m.paused_from is not null and v_start >= m.paused_from and v_start < m.paused_until) then
      select * into v_price from public.gym_plan_prices
      where plan_id = m.plan_id and valid_from <= v_start
      order by valid_from desc limit 1;
      if not found then
        perform private.fail('NO_PRICE', m.plan_id::text);
      end if;

      insert into public.invoices (gym_id, gym_member_id, membership_id, period_index, period_start,
                                   period_end, due_date, amount, currency, plan_price_id)
      values (m.gym_id, m.gym_member_id, m.id, m.periods_emitted, v_start,
              v_end, greatest(v_start, m.start_date), v_price.amount, v_price.currency, v_price.id)
      on conflict (membership_id, period_index) do nothing;
      v_emitted := v_emitted + 1;
    end if;

    m.periods_emitted := m.periods_emitted + 1;
  end loop;

  update public.memberships set periods_emitted = m.periods_emitted where id = m.id;
  if v_emitted > 0 then
    perform private.apply_member_credit(m.gym_id, m.gym_member_id);
  end if;
  return v_emitted;
end $$;

-- -----------------------------------------------------------------------------
-- Alta de membresía (respeta el límite del plan SaaS)
-- -----------------------------------------------------------------------------
create or replace function public.create_membership(
  p_gym_id uuid, p_gym_member_id uuid, p_plan_id uuid, p_start_date date
) returns uuid language plpgsql security definer set search_path = '' as $$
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
  from public.gym_saas_subscriptions s join public.saas_plans sp on sp.code = s.plan_code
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

-- -----------------------------------------------------------------------------
-- Registrar un pago (idempotente). Se imputa FIFO a las cuotas abiertas;
-- el sobrante queda como saldo a favor y se usa en las próximas cuotas.
-- -----------------------------------------------------------------------------
create or replace function public.register_payment(
  p_gym_id uuid, p_gym_member_id uuid, p_amount numeric, p_method text, p_paid_at timestamptz,
  p_idempotency_key uuid, p_reference text default null, p_notes text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id       uuid;
  v_currency text;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  if p_idempotency_key is null then perform private.fail('INVALID_INPUT', 'idempotency_key'); end if;
  if p_amount is null or p_amount <= 0 or p_amount > 9999999999.99 or p_amount <> round(p_amount, 2) then
    perform private.fail('INVALID_INPUT', 'amount');
  end if;
  if p_method is null or p_method not in ('cash', 'transfer', 'mercadopago_gym', 'card', 'other') then
    perform private.fail('INVALID_INPUT', 'method');
  end if;
  if p_paid_at is null or p_paid_at > now() + interval '5 minutes' or p_paid_at < now() - interval '400 days' then
    perform private.fail('INVALID_INPUT', 'paid_at');
  end if;
  if char_length(p_reference) > 120 or char_length(p_notes) > 500 then
    perform private.fail('INVALID_INPUT', 'text_too_long');
  end if;

  -- Serializa por socio (pagos, anulaciones y emisión concurrentes)
  perform 1 from public.gym_members where id = p_gym_member_id and gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND', 'gym_member'); end if;

  select id into v_id from public.payments where gym_id = p_gym_id and idempotency_key = p_idempotency_key;
  if found then
    return v_id;                               -- reintento: mismo resultado, sin duplicar
  end if;

  select currency into v_currency from public.gyms where id = p_gym_id;
  insert into public.payments (gym_id, gym_member_id, amount, currency, method, paid_at,
                               reference, notes, registered_by, idempotency_key)
  values (p_gym_id, p_gym_member_id, p_amount, v_currency, p_method, p_paid_at,
          nullif(btrim(p_reference), ''), nullif(btrim(p_notes), ''), (select auth.uid()), p_idempotency_key)
  returning id into v_id;

  perform private.apply_member_credit(p_gym_id, p_gym_member_id);
  -- Sin montos en la auditoría: la Admin no debe ver el dinero de los gimnasios
  perform private.audit('payment.register', p_gym_id, 'payment', v_id);
  return v_id;
end $$;

create or replace function public.void_payment(p_gym_id uuid, p_payment_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_member uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 300 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  select gym_member_id into v_member from public.payments where id = p_payment_id and gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND', 'payment'); end if;
  perform 1 from public.gym_members where id = v_member for update;

  if exists (select 1 from public.payment_voids where payment_id = p_payment_id) then
    perform private.fail('ALREADY_VOIDED');
  end if;
  insert into public.payment_voids (payment_id, gym_id, reason, voided_by)
  values (p_payment_id, p_gym_id, btrim(p_reason), (select auth.uid()));

  -- Las cuotas que pagaba quedan abiertas; si hay otro saldo a favor, se reimputa
  perform private.apply_member_credit(p_gym_id, v_member);
  perform private.audit('payment.void', p_gym_id, 'payment', p_payment_id, btrim(p_reason));
end $$;

-- -----------------------------------------------------------------------------
-- Check-in
-- -----------------------------------------------------------------------------
create or replace function public.issue_checkin_token(p_branch_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_gym     uuid;
  v_token   text;
  v_expires timestamptz := now() + interval '45 seconds';
begin
  select gym_id into v_gym from public.gym_branches where id = p_branch_id and active;
  if v_gym is null then perform private.fail('NOT_FOUND', 'branch'); end if;
  perform private.assert_gym_role(v_gym, array['owner', 'reception']);
  perform private.assert_gym_writable(v_gym);
  perform private.rate_limit('checkin_token:' || p_branch_id, 10, 60);

  v_token := private.new_token();
  insert into public.checkin_tokens (gym_id, branch_id, token_sha256, expires_at, created_by)
  values (v_gym, p_branch_id, private.sha256_hex(v_token), v_expires, (select auth.uid()));
  return jsonb_build_object('token', v_token, 'expires_at', v_expires);
end $$;

-- El socio escanea el QR de la tablet. Devuelve el semáforo.
create or replace function public.checkin_by_qr(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  t         public.checkin_tokens%rowtype;
  v_member  public.gym_members%rowtype;
  v_status  text;
  v_recent  public.checkins%rowtype;
  v_gymname text;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('checkin:' || v_uid, 10, 60);
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then perform private.fail('TOKEN_INVALID'); end if;

  select * into t from public.checkin_tokens where token_sha256 = private.sha256_hex(p_token);
  if not found or t.expires_at < now() then perform private.fail('TOKEN_INVALID'); end if;
  perform private.assert_gym_writable(t.gym_id);

  select * into v_member from public.gym_members
  where gym_id = t.gym_id and user_id = v_uid and status = 'active';
  if not found then perform private.fail('NOT_A_MEMBER'); end if;

  select name into v_gymname from public.gyms where id = t.gym_id;

  -- Doble escaneo en 2 minutos: devuelve el mismo check-in
  select * into v_recent from public.checkins
  where gym_member_id = v_member.id and created_at > now() - interval '2 minutes'
  order by created_at desc limit 1;
  if found then
    return jsonb_build_object('status', v_recent.access_status, 'gym_name', v_gymname,
                              'checkin_id', v_recent.id, 'repeated', true);
  end if;

  v_status := private.member_access_status(v_member.id);
  insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_by)
  values (t.gym_id, t.branch_id, v_member.id, 'qr', v_status, v_uid)
  returning * into v_recent;

  return jsonb_build_object('status', v_status, 'gym_name', v_gymname,
                            'checkin_id', v_recent.id, 'repeated', false);
end $$;

-- Check-in manual desde la recepción (socio sin app o sin celular)
create or replace function public.checkin_manual(p_gym_id uuid, p_gym_member_id uuid, p_branch_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_id     uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);
  if not exists (select 1 from public.gym_branches where id = p_branch_id and gym_id = p_gym_id and active) then
    perform private.fail('NOT_FOUND', 'branch');
  end if;
  if not exists (select 1 from public.gym_members where id = p_gym_member_id and gym_id = p_gym_id and status = 'active') then
    perform private.fail('NOT_FOUND', 'gym_member');
  end if;

  v_status := private.member_access_status(p_gym_member_id);
  insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_by)
  values (p_gym_id, p_branch_id, p_gym_member_id, 'manual', v_status, (select auth.uid()))
  returning id into v_id;
  return jsonb_build_object('status', v_status, 'checkin_id', v_id);
end $$;

-- Lo que muestra la tablet: últimos check-ins de la sucursal (polling cada 2 s)
create or replace function public.recent_checkins(p_branch_id uuid, p_since timestamptz)
returns table (checkin_id uuid, display_name text, access_status text, medical_valid boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_gym uuid;
begin
  select gym_id into v_gym from public.gym_branches where id = p_branch_id;
  if v_gym is null then perform private.fail('NOT_FOUND', 'branch'); end if;
  perform private.assert_gym_role(v_gym, array['owner', 'reception']);

  return query
  select c.id, m.display_name, c.access_status, private.medical_valid(m.id), c.created_at
  from public.checkins c join public.gym_members m on m.id = c.gym_member_id
  where c.branch_id = p_branch_id
    and c.created_at > greatest(p_since, now() - interval '10 minutes')
  order by c.created_at desc
  limit 20;
end $$;

-- -----------------------------------------------------------------------------
-- Invitación personal: crear (staff) y aceptar (socio)
-- -----------------------------------------------------------------------------
create or replace function public.create_member_invite(p_gym_id uuid, p_gym_member_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_token text := private.new_token();
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);
  if not exists (select 1 from public.gym_members
                 where id = p_gym_member_id and gym_id = p_gym_id and status = 'active' and user_id is null) then
    perform private.fail('NOT_FOUND', 'gym_member_unlinked');
  end if;

  update public.gym_member_invites set revoked_at = now()
  where gym_member_id = p_gym_member_id and accepted_at is null and revoked_at is null;

  insert into public.gym_member_invites (gym_id, gym_member_id, token_sha256, expires_at, created_by)
  values (p_gym_id, p_gym_member_id, private.sha256_hex(v_token), now() + interval '7 days', (select auth.uid()));
  perform private.audit('member.invite_create', p_gym_id, 'gym_member', p_gym_member_id);
  return v_token;                         -- el servidor arma el link /i/<token> y el QR
end $$;

create or replace function public.accept_member_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := (select auth.uid());
  inv    public.gym_member_invites%rowtype;
  v_c    public.user_contacts%rowtype;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('accept_invite:' || v_uid, 10, 3600);
  if not exists (select 1 from public.profiles where user_id = v_uid) then perform private.fail('PROFILE_REQUIRED'); end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then perform private.fail('TOKEN_INVALID'); end if;

  select * into inv from public.gym_member_invites
  where token_sha256 = private.sha256_hex(p_token) for update;
  if not found or inv.revoked_at is not null or inv.accepted_at is not null or inv.expires_at < now() then
    perform private.fail('TOKEN_INVALID');
  end if;
  if exists (select 1 from public.gym_members where gym_id = inv.gym_id and user_id = v_uid) then
    perform private.fail('ALREADY_LINKED');
  end if;

  -- Si la ficha no tiene teléfono, se completa con el del usuario (consentimiento: al aceptar)
  select * into v_c from public.user_contacts where user_id = v_uid and kind = 'phone';

  update public.gym_members set
    user_id         = v_uid,
    source          = case when source = 'manual' then 'invite' else source end,
    phone_encrypted = coalesce(phone_encrypted, v_c.value_encrypted),
    phone_hmac      = coalesce(phone_hmac, v_c.value_hmac),
    phone_hint      = coalesce(phone_hint, v_c.value_hint)
  where id = inv.gym_member_id and user_id is null;
  if not found then perform private.fail('TOKEN_INVALID'); end if;

  update public.gym_member_invites set accepted_at = now(), accepted_by = v_uid where id = inv.id;
  perform private.audit('member.invite_accept', inv.gym_id, 'gym_member', inv.gym_member_id);
  return jsonb_build_object('gym_id', inv.gym_id, 'gym_member_id', inv.gym_member_id);
end $$;

-- -----------------------------------------------------------------------------
-- Worker de avisos (solo service_role, prefijo svc_)
-- -----------------------------------------------------------------------------
create or replace function public.svc_claim_deliveries(p_limit integer default 50)
returns setof public.notification_deliveries
language sql security definer set search_path = '' as $$
  update public.notification_deliveries d
     set status = 'sending', locked_until = now() + interval '2 minutes', attempts = d.attempts + 1
   where d.id in (
     select x.id from public.notification_deliveries x
     where (x.status = 'pending' or (x.status = 'sending' and x.locked_until < now()))
       and x.not_before <= now() and x.attempts < 5
     order by x.not_before
     limit least(greatest(p_limit, 1), 200)
     for update skip locked)
  returning d.*;
$$;

create or replace function public.svc_complete_delivery(
  p_id uuid, p_status text, p_provider_message_id text default null, p_error text default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('sent', 'failed', 'skipped') then perform private.fail('INVALID_INPUT', 'status'); end if;
  update public.notification_deliveries d set
    status              = case when p_status = 'failed' and d.attempts < 5 then 'pending' else p_status end,
    not_before          = case when p_status = 'failed' then now() + make_interval(mins => d.attempts * d.attempts)
                               else d.not_before end,
    provider_message_id = coalesce(p_provider_message_id, d.provider_message_id),
    last_error          = left(p_error, 500),
    sent_at             = case when p_status = 'sent' then now() else d.sent_at end,
    locked_until        = null
  where d.id = p_id;
end $$;

-- -----------------------------------------------------------------------------
-- Admin (ejemplos). Patrón: assert_platform_role + auditoría + columnas mínimas.
-- PROHIBIDO en admin_*: leer payments, payment_*, invoices, invoice_*,
-- gym_plan_prices, memberships.amount... (lo verifica un test).
-- -----------------------------------------------------------------------------
create or replace function public.admin_list_gyms(p_search text default null, p_limit integer default 50, p_offset integer default 0)
returns table (gym_id uuid, name text, slug text, status text, plan_code text, saas_status text,
               active_members integer, max_active_members integer, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support', 'readonly']);
  perform private.audit('admin.list_gyms', null, 'gym', null, null, '{}'::jsonb, 'platform');
  return query
  select g.id, g.name, g.slug, g.status, s.plan_code, s.status,
         private.gym_active_member_count(g.id), sp.max_active_members, g.created_at
  from public.gyms g
  join public.gym_saas_subscriptions s on s.gym_id = g.id
  join public.saas_plans sp on sp.code = s.plan_code
  where p_search is null or g.name ilike '%' || p_search || '%' or g.slug ilike '%' || p_search || '%'
  order by g.created_at desc
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

create or replace function public.admin_set_gym_status(p_gym_id uuid, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_from  text;
  v_owner uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  if p_status not in ('active', 'suspended', 'closed') then perform private.fail('INVALID_INPUT', 'status'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then perform private.fail('INVALID_INPUT', 'reason'); end if;

  select status into v_from from public.gyms where id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_from = p_status then return; end if;

  update public.gyms set status = p_status where id = p_gym_id;
  insert into public.gym_status_events (gym_id, from_status, to_status, reason, actor_id)
  values (p_gym_id, v_from, p_status, btrim(p_reason), (select auth.uid()));
  perform private.audit('admin.gym_status', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('from', v_from, 'to', p_status), 'platform');

  for v_owner in select user_id from public.gym_staff where gym_id = p_gym_id and role = 'owner' and status = 'active' loop
    perform private.notify_user(v_owner, p_gym_id, 'gym_status_changed.v1',
                                jsonb_build_object('status', p_status),
                                'gym_status:' || p_gym_id || ':' || extract(epoch from now())::bigint || ':' || v_owner);
  end loop;
end $$;

call private.apply_grants();
