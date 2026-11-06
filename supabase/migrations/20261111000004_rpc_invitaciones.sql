-- T17 · Invitaciones del socio (link personal /i/<token>) y QR del gimnasio (/j/<token>).
-- El link personal (create_member_invite / accept_member_invite) ya está en 0007.

create or replace function public.create_join_link(p_gym_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_token text := private.new_token();
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  -- Un solo link vigente por gimnasio: el anterior se revoca.
  update public.gym_join_links set active = false, revoked_at = now()
   where gym_id = p_gym_id and active;

  insert into public.gym_join_links (gym_id, token_sha256, created_by)
  values (p_gym_id, private.sha256_hex(v_token), (select auth.uid()));

  perform private.audit('gym.join_link_create', p_gym_id, 'gym', p_gym_id);
  return v_token;
end $$;

-- Cualquiera logueado puede ver a qué gimnasio pertenece el QR, y nada más.
create or replace function public.preview_join_link(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  if (select auth.uid()) is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('preview_join:' || (select auth.uid()), 30, 3600);
  if p_token is null or char_length(p_token) not between 32 and 128 then
    perform private.fail('TOKEN_INVALID');
  end if;

  select g.name into v_name
    from public.gym_join_links l join public.gyms g on g.id = l.gym_id
   where l.token_sha256 = private.sha256_hex(p_token) and l.active;
  if v_name is null then perform private.fail('TOKEN_INVALID'); end if;

  return jsonb_build_object('gym_name', v_name);
end $$;

create or replace function public.request_join(p_token text, p_share_phone boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  v_gym     uuid;
  v_name    text;
  v_contact public.user_contacts%rowtype;
  v_id      uuid;
  v_staff   record;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if not exists (select 1 from public.profiles p where p.user_id = v_uid) then
    perform private.fail('PROFILE_REQUIRED');
  end if;

  select l.gym_id into v_gym
    from public.gym_join_links l
   where l.token_sha256 = private.sha256_hex(p_token) and l.active;
  if v_gym is null then perform private.fail('TOKEN_INVALID'); end if;

  if exists (select 1 from public.gym_members m where m.gym_id = v_gym and m.user_id = v_uid) then
    perform private.fail('ALREADY_LINKED');
  end if;

  -- Pedir dos veces no duplica: queda la solicitud pendiente que ya existía.
  select r.id into v_id from public.gym_join_requests r
   where r.gym_id = v_gym and r.user_id = v_uid and r.status = 'pending';
  if v_id is not null then
    return jsonb_build_object('status', 'pending');
  end if;

  select p.display_name into v_name from public.profiles p where p.user_id = v_uid;
  if coalesce(p_share_phone, false) then
    select * into v_contact from public.user_contacts c where c.user_id = v_uid and c.kind = 'phone';
  end if;

  insert into public.gym_join_requests (gym_id, user_id, display_name, phone_encrypted, phone_hmac, phone_hint)
  values (v_gym, v_uid, v_name,
          case when v_contact.user_id is null then null else v_contact.value_encrypted end,
          case when v_contact.user_id is null then null else v_contact.value_hmac end,
          case when v_contact.user_id is null then null else v_contact.value_hint end)
  returning id into v_id;

  -- Aviso en la app a recepción y dueños (sin datos de salud ni teléfonos).
  for v_staff in
    select s.user_id from public.gym_staff s
     where s.gym_id = v_gym and s.status = 'active' and s.role in ('owner', 'reception')
  loop
    perform private.notify_user(
      v_staff.user_id, v_gym, 'gym_join_request.v1',
      jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = v_gym), 'member_name', v_name),
      'join_request:' || v_id || ':' || v_staff.user_id, array['in_app']);
  end loop;

  return jsonb_build_object('status', 'pending');
end $$;

create or replace function public.resolve_join_request(
  p_gym_id uuid, p_request_id uuid, p_action text, p_link_member_id uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_req    public.gym_join_requests%rowtype;
  v_member uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);
  if p_action is null or p_action not in ('approve', 'reject') then
    perform private.fail('INVALID_INPUT', 'action');
  end if;

  select * into v_req from public.gym_join_requests r
   where r.id = p_request_id and r.gym_id = p_gym_id and r.status = 'pending'
   for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_action = 'reject' then
    update public.gym_join_requests
       set status = 'rejected', resolved_by = (select auth.uid()), resolved_at = now()
     where id = p_request_id;
    perform private.audit('member.join_resolve', p_gym_id, 'gym_join_request', p_request_id, null,
                          jsonb_build_object('action', 'reject'));
    return jsonb_build_object('status', 'rejected');
  end if;

  if p_link_member_id is not null then
    -- Vincular a la ficha que ya existía (socio cargado a mano sin cuenta).
    update public.gym_members m
       set user_id = v_req.user_id
     where m.id = p_link_member_id and m.gym_id = p_gym_id and m.status = 'active' and m.user_id is null;
    if not found then perform private.fail('NOT_FOUND', 'gym_member_unlinked'); end if;
    v_member := p_link_member_id;
  else
    insert into public.gym_members (gym_id, user_id, display_name, phone_encrypted, phone_hmac, phone_hint,
                                    source, created_by)
    values (p_gym_id, v_req.user_id, v_req.display_name, v_req.phone_encrypted, v_req.phone_hmac, v_req.phone_hint,
            'join_request', (select auth.uid()))
    returning id into v_member;
  end if;

  update public.gym_join_requests
     set status = 'approved', gym_member_id = v_member,
         resolved_by = (select auth.uid()), resolved_at = now()
   where id = p_request_id;

  perform private.audit('member.join_resolve', p_gym_id, 'gym_join_request', p_request_id, null,
                        jsonb_build_object('action', 'approve', 'linked', p_link_member_id is not null));
  return jsonb_build_object('status', 'approved', 'gym_member_id', v_member);
end $$;

call private.apply_grants();
