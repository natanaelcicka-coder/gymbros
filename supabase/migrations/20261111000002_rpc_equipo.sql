-- T15 · Equipo del gimnasio: invitar, aceptar, revocar y cambiar roles.
-- El token de la invitación se guarda hasheado; el email se compara por sha256 del email verificado.

create or replace function public.invite_staff(
  p_gym_id uuid, p_email_sha256 text, p_email_hint text, p_role text
) returns text language plpgsql security definer set search_path = '' as $$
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

  -- Cuentan el staff activo y las invitaciones vigentes (03 §5.2).
  select coalesce(p.max_staff, 2147483647) into v_max
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = s.plan_code
   where s.gym_id = p_gym_id;

  select (select count(*) from public.gym_staff s where s.gym_id = p_gym_id and s.status = 'active')
       + (select count(*) from public.gym_staff_invites i
           where i.gym_id = p_gym_id and i.accepted_at is null and i.revoked_at is null and i.expires_at > now())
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

create or replace function public.accept_staff_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_invite public.gym_staff_invites%rowtype;
  v_email  text;
  v_slug   text;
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

create or replace function public.revoke_staff_invite(p_gym_id uuid, p_invite_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);

  update public.gym_staff_invites
     set revoked_at = now()
   where id = p_invite_id and gym_id = p_gym_id and accepted_at is null and revoked_at is null;
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('staff.invite_revoke', p_gym_id, 'gym_staff_invite', p_invite_id);
end $$;

create or replace function public.change_staff_role(p_gym_id uuid, p_staff_id uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_current public.gym_staff%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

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
