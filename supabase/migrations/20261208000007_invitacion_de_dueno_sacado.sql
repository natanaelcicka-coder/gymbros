-- Auditoría 3, #7: sacar a un dueño (o bajarle el rol) no anulaba las invitaciones que dejó.
-- Con una invitación de dueño a otro email suyo, el sacado volvía al equipo y sacaba al que lo echó.
-- Ahora la invitación solo sirve mientras quien la creó siga siendo dueño activo del gimnasio.

-- Copia de 20261130000001_cortesia.sql: rechaza la invitación si quien la creó ya no es dueño activo.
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

call private.apply_grants();
