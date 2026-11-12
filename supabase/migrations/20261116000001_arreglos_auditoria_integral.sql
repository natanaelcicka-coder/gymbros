-- Arreglos de la auditoría integral. Migración aditiva: redefine funciones partiendo de su
-- definición vigente, sin cambiar firmas ni lo que devuelven.

-- 1. Los helpers de private que escriben no validan quién llama: solo los llaman las RPC (security
--    definer, corren como dueño). authenticated conserva únicamente los que usan las políticas RLS.
create or replace procedure private.apply_grants()
language plpgsql set search_path = '' as $$
declare
  f record;
  v_has_anon boolean := exists (select 1 from pg_catalog.pg_roles where rolname = 'anon');
begin
  -- Tablas y vistas
  if v_has_anon then
    execute 'revoke all on all tables in schema public from anon';
  end if;
  execute 'revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated';
  execute 'grant select on all tables in schema public to authenticated';
  execute 'grant all on all tables in schema public to service_role';

  -- Funciones
  for f in
    select p.oid::regprocedure as sig, n.nspname, p.proname
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from public', f.sig);
    if v_has_anon then
      execute format('revoke all on function %s from anon', f.sig);
    end if;

    if f.nspname = 'public' and f.proname like 'svc\_%' then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    elsif f.nspname = 'private' and f.proname like 'job\_%' then
      execute format('revoke all on function %s from authenticated, service_role', f.sig);
    elsif f.nspname = 'private' and f.proname not in (
      'has_gym_role', 'is_gym_staff', 'is_linked_member', 'owns_gym_member',
      'can_view_avatar', 'is_platform_superadmin', 'try_uuid'
    ) then
      -- Si una política nueva usa otro helper de private, se suma a esta lista.
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;
  end loop;
end $$;
revoke all on procedure private.apply_grants() from public;

-- 2. set_plan_price no tenía RETURN (fallaba siempre) ni auditoría, ni respetaba la ventana de emisión.
create or replace function public.set_plan_price(
  p_gym_id uuid, p_plan_id uuid, p_amount numeric, p_valid_from date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_amount is null or p_amount <= 0 or p_amount > 9999999999.99 then perform private.fail('INVALID_INPUT', 'amount'); end if;
  if p_valid_from is null or p_valid_from < private.gym_today(p_gym_id) then
    perform private.fail('INVALID_INPUT', 'valid_from');
  end if;
  perform private.assert_price_date(p_gym_id, p_valid_from);
  if not exists (select 1 from public.gym_plans p where p.id = p_plan_id and p.gym_id = p_gym_id) then
    perform private.fail('NOT_FOUND');
  end if;

  insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from, created_by)
  values (p_gym_id, p_plan_id, p_amount, p_valid_from, (select auth.uid()))
  returning id into v_id;

  -- Auditoría sin montos (AGENTS.md §2.6).
  perform private.audit('plan.price_set', p_gym_id, 'gym_plan_price', v_id);
  return v_id;
exception when unique_violation then
  perform private.fail('ALREADY_EXISTS', 'price');
end $$;

-- 3. Con null explícito, `not in` y `!~` dan NULL y la validación no cortaba.
create or replace function public.reveal_member_contact(p_gym_id uuid, p_gym_member_id uuid, p_kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_value text;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.rate_limit('reveal:' || (select auth.uid()), 60, 3600);
  if p_kind is null or p_kind not in ('phone', 'email') then perform private.fail('INVALID_INPUT', 'kind'); end if;

  select case p_kind when 'phone' then m.phone_encrypted else m.email_encrypted end into v_value
  from public.gym_members m where m.id = p_gym_member_id and m.gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('member.contact_revealed', p_gym_id, 'gym_member', p_gym_member_id, null,
                        jsonb_build_object('kind', p_kind));
  return v_value;
end $$;

create or replace function public.set_my_phone(p_encrypted text, p_hmac text, p_hint text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('set_phone:' || v_uid, 5, 3600);
  if p_encrypted is null or p_encrypted not like 'v1:%' or p_hmac is null or p_hmac !~ '^[0-9a-f]{64}$' or p_hint is null or p_hint !~ '^[0-9]{2,4}$' then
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

create or replace function public.preview_price_increase(
  p_gym_id uuid, p_plan_ids uuid[], p_percent numeric, p_valid_from date, p_round_to numeric default 1
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_plan uuid;
  v_old  numeric;
  v_new  numeric;
  v_out  jsonb := '[]'::jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);

  if p_plan_ids is null or array_length(p_plan_ids, 1) is null then perform private.fail('INVALID_INPUT', 'plans'); end if;
  if p_percent is null or p_percent < -50 or p_percent > 300 then perform private.fail('INVALID_INPUT', 'percent'); end if;
  perform private.assert_price_date(p_gym_id, p_valid_from);
  p_round_to := coalesce(p_round_to, 1); -- con null explícito la cuenta de abajo daba null
  if coalesce(p_round_to, 1) not in (1, 10, 100, 500, 1000) then perform private.fail('INVALID_INPUT', 'round_to'); end if;

  foreach v_plan in array p_plan_ids loop
    select pr.amount into v_old from public.gym_plan_prices pr
     where pr.gym_id = p_gym_id and pr.plan_id = v_plan and pr.valid_from <= p_valid_from - 1
     order by pr.valid_from desc limit 1;
    if v_old is null then perform private.fail('NO_PRICE'); end if;

    v_new := round(v_old * (1 + p_percent / 100) / p_round_to) * p_round_to;
    v_out := v_out || jsonb_build_object(
      'plan_id', v_plan,
      'plan_name', (select p.name from public.gym_plans p where p.id = v_plan),
      'old_amount', v_old,
      'new_amount', v_new
    );
  end loop;

  return v_out;
end $$;

create or replace function public.schedule_price_increase(
  p_gym_id uuid, p_plan_ids uuid[], p_percent numeric, p_valid_from date,
  p_round_to numeric default 1, p_notify boolean default true
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  v_plan    uuid;
  v_old     numeric;
  v_new     numeric;
  v_price   uuid;
  v_out     jsonb := '[]'::jsonb;
  v_member  record;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_plan_ids is null or array_length(p_plan_ids, 1) is null then perform private.fail('INVALID_INPUT', 'plans'); end if;
  if p_percent is null or p_percent < -50 or p_percent > 300 then perform private.fail('INVALID_INPUT', 'percent'); end if;
  perform private.assert_price_date(p_gym_id, p_valid_from);
  p_round_to := coalesce(p_round_to, 1); -- con null explícito la cuenta de abajo daba null
  if coalesce(p_round_to, 1) not in (1, 10, 100, 500, 1000) then perform private.fail('INVALID_INPUT', 'round_to'); end if;

  foreach v_plan in array p_plan_ids loop
    if not exists (select 1 from public.gym_plans p where p.id = v_plan and p.gym_id = p_gym_id) then
      perform private.fail('NOT_FOUND', 'plan');
    end if;

    select amount into v_old from public.gym_plan_prices pr
     where pr.gym_id = p_gym_id and pr.plan_id = v_plan and pr.valid_from <= p_valid_from - 1
     order by pr.valid_from desc limit 1;
    if v_old is null then perform private.fail('NO_PRICE'); end if;

    -- redondeo al múltiplo de p_round_to más cercano
    v_new := round(v_old * (1 + p_percent / 100) / p_round_to) * p_round_to;
    if v_new <= 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;

    insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from, created_by)
    values (p_gym_id, v_plan, v_new, p_valid_from, v_uid)
    returning id into v_price;

    if coalesce(p_notify, true) then
      for v_member in
        select ms.gym_member_id from public.memberships ms
         where ms.gym_id = p_gym_id and ms.plan_id = v_plan and ms.status = 'active'
      loop
        perform private.notify_member(
          p_gym_id, v_member.gym_member_id, 'price_increase.v1',
          jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = p_gym_id),
                             'plan_name', (select p.name from public.gym_plans p where p.id = v_plan),
                             'amount', v_new, 'valid_from', p_valid_from),
          'price:' || v_price || ':' || v_member.gym_member_id);
      end loop;
    end if;

    v_out := v_out || jsonb_build_object('plan_id', v_plan, 'old_amount', v_old, 'new_amount', v_new);
  end loop;

  -- Auditoría sin montos (AGENTS.md §2.6).
  perform private.audit('plan.price_increase', p_gym_id, 'gym', p_gym_id, null,
                        jsonb_build_object('plans', array_length(p_plan_ids, 1), 'percent', p_percent));
  return v_out;
end $$;

-- 4. La auditoría y los registros de solo inserción tampoco se vacían con TRUNCATE (ni con la secret key).
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function private.forbid_change();
create trigger saas_payments_no_truncate before truncate on public.saas_payments
  for each statement execute function private.forbid_change();
create trigger gym_status_events_no_truncate before truncate on public.gym_status_events
  for each statement execute function private.forbid_change();

-- 5. Una invitación pendiente no vincula a una ficha que el gimnasio ya archivó.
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
  where id = inv.gym_member_id and user_id is null and status = 'active';
  if not found then perform private.fail('TOKEN_INVALID'); end if;

  update public.gym_member_invites set accepted_at = now(), accepted_by = v_uid where id = inv.id;
  perform private.audit('member.invite_accept', inv.gym_id, 'gym_member', inv.gym_member_id);
  return jsonb_build_object('gym_id', inv.gym_id, 'gym_member_id', inv.gym_member_id);
end $$;

-- 6. Una pausa ya terminada no bloquea la siguiente (nada limpia paused_from cuando vence).
create or replace function public.pause_membership(
  p_gym_id uuid, p_membership_id uuid, p_from date, p_until date
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  -- Mismo orden de bloqueo que el cobro: primero la ficha del socio, después la membresía.
  perform 1 from public.gym_members gm
   where gm.id = (select m.gym_member_id from public.memberships m where m.id = p_membership_id and m.gym_id = p_gym_id)
     for update;
  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_from is null or p_from < v_today then perform private.fail('INVALID_INPUT', 'from'); end if;
  if p_until is null or p_until <= p_from then perform private.fail('INVALID_INPUT', 'until'); end if;
  if p_until - p_from > 180 then perform private.fail('INVALID_INPUT', 'too_long'); end if;
  -- Una pausa en curso no se pisa: se reanuda primero.
  if v_ms.paused_from is not null and v_ms.paused_from <= v_today and v_ms.paused_until > v_today then
    perform private.fail('ALREADY_EXISTS', 'pause');
  end if;

  update public.memberships
     set paused_from = p_from, paused_until = p_until
   where id = p_membership_id;
  perform private.void_unpaid_invoices(p_membership_id, p_from, p_until, 'Pausa del plan');

  perform private.audit('membership.pause', p_gym_id, 'membership', p_membership_id);
end $$;

-- 7. Dos dueños que se sacan a la vez bloqueaban filas distintas y los dos pasaban el control de
--    último dueño: se serializa por gimnasio antes de contar.
create or replace function public.change_staff_role(p_gym_id uuid, p_staff_id uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_current public.gym_staff%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  perform 1 from public.gyms where id = p_gym_id for update;

  if p_role is null or p_role not in ('owner', 'reception', 'trainer') then
    perform private.fail('INVALID_INPUT', 'role');
  end if;

  select * into v_current
    from public.gym_staff s
   where s.id = p_staff_id and s.gym_id = p_gym_id and s.status = 'active'
   for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  -- Si deja de ser dueño, tienen que quedar otros dueños activos.
  if v_current.role = 'owner' and p_role <> 'owner' and (
    select count(*) from public.gym_staff s
     where s.gym_id = p_gym_id and s.status = 'active' and s.role = 'owner' and s.id <> p_staff_id
  ) = 0 then
    perform private.fail('LAST_OWNER');
  end if;

  update public.gym_staff set role = p_role where id = p_staff_id;
  perform private.audit('staff.role', p_gym_id, 'gym_staff', p_staff_id, null,
                        jsonb_build_object('role', p_role));
end $$;

create or replace function public.revoke_staff(p_gym_id uuid, p_staff_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_current public.gym_staff%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  perform 1 from public.gyms where id = p_gym_id for update;

  select * into v_current
    from public.gym_staff s
   where s.id = p_staff_id and s.gym_id = p_gym_id and s.status = 'active'
   for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if v_current.role = 'owner' and (
    select count(*) from public.gym_staff s
     where s.gym_id = p_gym_id and s.status = 'active' and s.role = 'owner' and s.id <> p_staff_id
  ) = 0 then
    perform private.fail('LAST_OWNER');
  end if;

  update public.gym_staff set status = 'revoked', revoked_at = now() where id = p_staff_id;
  perform private.audit('staff.revoke', p_gym_id, 'gym_staff', p_staff_id);
end $$;

call private.apply_grants();
