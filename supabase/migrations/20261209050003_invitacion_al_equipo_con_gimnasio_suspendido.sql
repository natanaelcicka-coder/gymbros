-- Revisión del 21/11: aceptar una invitación al equipo (del gimnasio o de la cadena) no miraba si el gimnasio
-- estaba suspendido o cerrado: una invitación vieja o filtrada sumaba gente a un gimnasio frenado.
-- Mismo criterio que accept_member_invite (20261208000008).

-- Copia de 20261208000007: suma assert_gym_not_suspended después del lock del gimnasio.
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
  -- Un gimnasio suspendido o cerrado no suma equipo (una invitación vieja o filtrada no da acceso).
  perform private.assert_gym_not_suspended(v_invite.gym_id);
  -- Después del lock del gimnasio, el mismo que toman revoke_staff y change_staff_role: así ve su cambio.
  -- La invitación vale lo que vale quien la creó: si ya no es dueño activo, no sirve (cubre sacarlo y bajarle el rol).
  if not exists (
    select 1 from public.gym_staff s
     where s.gym_id = v_invite.gym_id and s.user_id = v_invite.created_by
       and s.status = 'active' and s.role = 'owner'
  ) then
    perform private.fail('TOKEN_INVALID');
  end if;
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

-- Copia de 20261203000001: suma que el gimnasio del titular de la cadena no esté suspendido ni cerrado.
create or replace function public.accept_chain_staff_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_invite public.chain_staff_invites%rowtype;
  v_email  text;
  v_staff  uuid;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_token is null or char_length(p_token) not between 32 and 128 then perform private.fail('TOKEN_INVALID'); end if;
  if not exists (select 1 from public.profiles p where p.user_id = v_uid) then perform private.fail('PROFILE_REQUIRED'); end if;

  select i.* into v_invite from public.chain_staff_invites i
    join public.chains c on c.id = i.chain_id and c.status = 'active'
   where i.token_sha256 = private.sha256_hex(p_token)
     and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
   for update of i;
  if not found then perform private.fail('TOKEN_INVALID'); end if;

  select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null or private.sha256_hex(v_email) <> v_invite.email_sha256 then
    perform private.fail('EMAIL_MISMATCH');
  end if;

  -- Con el gimnasio del titular suspendido o cerrado la cadena está frenada: no suma gente.
  perform private.assert_gym_not_suspended((select c.home_gym_id from public.chains c where c.id = v_invite.chain_id));

  -- El titular no se pisa a sí mismo con una invitación.
  insert into public.chain_staff (chain_id, user_id, role, all_gyms)
  values (v_invite.chain_id, v_uid, v_invite.role, v_invite.all_gyms)
  on conflict (chain_id, user_id) do update
    set role = excluded.role, all_gyms = excluded.all_gyms, status = 'active', revoked_at = null
    where public.chain_staff.role <> 'holder'
  returning id into v_staff;

  if v_staff is not null then
    delete from public.chain_staff_gyms x where x.chain_staff_id = v_staff;
    -- Solo los gimnasios que siguen en la cadena.
    insert into public.chain_staff_gyms (chain_staff_id, gym_id)
    select v_staff, cg.gym_id from public.chain_gyms cg
     where cg.chain_id = v_invite.chain_id and cg.gym_id = any (v_invite.gym_ids);
  end if;

  update public.chain_staff_invites set accepted_at = now(), accepted_by = v_uid where id = v_invite.id;
  perform private.audit('chain.staff_join', null, 'chain', v_invite.chain_id, null,
                        jsonb_build_object('role', v_invite.role));
  return jsonb_build_object('chain_id', v_invite.chain_id);
end $$;

call private.apply_grants();
