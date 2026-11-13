-- Sumar socios: el QR del gimnasio se puede volver a mostrar, las vistas previas funcionan sin sesión
-- y la invitación personal dice a quién vincula y sale por email.

-- 1. El link del QR es público por diseño (va impreso en la pared): se guarda para volver a mostrarlo
--    sin regenerarlo. La búsqueda sigue por sha256, y al revocarlo se borra el token.
alter table public.gym_join_links add column token text check (token ~ '^[0-9a-f]{64}$');

create or replace function public.create_join_link(p_gym_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_token text := private.new_token();
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);
  perform private.rate_limit('join_link_create:' || (select auth.uid()), 10, 3600);

  -- Dos "Generar QR" a la vez no pueden dejar dos links vigentes.
  perform 1 from public.gyms g where g.id = p_gym_id for update;

  update public.gym_join_links set active = false, revoked_at = now(), token = null
   where gym_id = p_gym_id and active;

  insert into public.gym_join_links (gym_id, token_sha256, token, created_by)
  values (p_gym_id, private.sha256_hex(v_token), v_token, (select auth.uid()));

  perform private.audit('gym.join_link_create', p_gym_id, 'gym', p_gym_id);
  return v_token;
end $$;

-- El QR vigente para mostrarlo en Sumar socios. null: no hay link; token null: es de antes de guardarlo
-- y solo se puede regenerar.
create or replace function public.get_join_link(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_link public.gym_join_links%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  select * into v_link from public.gym_join_links l
   where l.gym_id = p_gym_id and l.active
   order by l.created_at desc limit 1;
  if not found then return null; end if;
  return jsonb_build_object('token', v_link.token, 'created_at', v_link.created_at);
end $$;

-- 2. Vista previa del QR: solo nombre y logo del gimnasio. También sin sesión (anon): es la bienvenida de
--    quien escanea el cartel y todavía no tiene cuenta. anon la ejecuta solo si figura en la lista de anon de
--    private.apply_grants (20261121000001): si no, cada migración le vuelve a sacar el permiso.
create or replace function public.preview_join_link(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_gym record;
begin
  if v_uid is not null then
    perform private.rate_limit('preview_join:' || v_uid, 30, 3600);
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then perform private.fail('TOKEN_INVALID'); end if;

  select g.name, g.logo_path into v_gym
    from public.gym_join_links l join public.gyms g on g.id = l.gym_id
   where l.token_sha256 = private.sha256_hex(p_token) and l.active;
  if not found then perform private.fail('TOKEN_INVALID'); end if;

  -- atajo: sin sesión el tope es por QR (no hay usuario ni IP acá) y solo cuenta tokens válidos, así uno
  -- inventado no escribe nada; si un QR muy visitado lo toca, pasar el tope por IP al servidor.
  if v_uid is null then
    perform private.rate_limit('preview_join_anon:' || private.sha256_hex(p_token), 600, 3600);
  end if;

  return jsonb_build_object('gym_name', v_gym.name, 'gym_logo_path', v_gym.logo_path);
end $$;

-- 3. Vista previa de la invitación personal: "Vas a vincularte a <gym> como <Juan P.>". Solo nombre e
--    inicial del apellido: quien abre el link confirma que es para él sin ver la ficha. También anon (ver 2).
create or replace function public.preview_member_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_row   record;
  v_words text[];
begin
  if v_uid is not null then
    perform private.rate_limit('preview_invite:' || v_uid, 30, 3600);
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then perform private.fail('TOKEN_INVALID'); end if;

  select g.name as gym_name, g.logo_path, m.display_name into v_row
    from public.gym_member_invites i
    join public.gym_members m on m.gym_id = i.gym_id and m.id = i.gym_member_id
    join public.gyms g on g.id = i.gym_id
   where i.token_sha256 = private.sha256_hex(p_token)
     and i.accepted_at is null and i.revoked_at is null and i.expires_at >= now()
     and m.status = 'active' and m.user_id is null;
  if not found then perform private.fail('TOKEN_INVALID'); end if;

  -- Mismo atajo que el QR: tope por invitación válida.
  if v_uid is null then
    perform private.rate_limit('preview_invite_anon:' || private.sha256_hex(p_token), 60, 3600);
  end if;

  v_words := regexp_split_to_array(btrim(v_row.display_name), '\s+');
  return jsonb_build_object(
    'gym_name', v_row.gym_name,
    'gym_logo_path', v_row.logo_path,
    'member_name', case when cardinality(v_words) > 1
                        then v_words[1] || ' ' || upper(left(v_words[cardinality(v_words)], 1)) || '.'
                        else v_words[1] end);
end $$;

-- 4. Invitación personal: si la ficha tiene email, sale member_invite.v1 por la bandeja de salida. El worker
--    descifra la dirección en el servidor. El link va en el payload, que solo lee service_role (sin RLS).
create or replace function public.create_member_invite(p_gym_id uuid, p_gym_member_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_token  text := private.new_token();
  v_invite uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);
  -- Cada invitación puede mandar un email: el tope frena que alguien llene la casilla del socio.
  perform private.rate_limit('member_invite:' || (select auth.uid()), 30, 3600);
  if not exists (select 1 from public.gym_members
                 where id = p_gym_member_id and gym_id = p_gym_id and status = 'active' and user_id is null) then
    perform private.fail('NOT_FOUND', 'gym_member_unlinked');
  end if;

  update public.gym_member_invites set revoked_at = now()
  where gym_member_id = p_gym_member_id and accepted_at is null and revoked_at is null;

  insert into public.gym_member_invites (gym_id, gym_member_id, token_sha256, expires_at, created_by)
  values (p_gym_id, p_gym_member_id, private.sha256_hex(v_token), now() + interval '7 days', (select auth.uid()))
  returning id into v_invite;

  perform private.notify_member(
    p_gym_id, p_gym_member_id, 'member_invite.v1',
    jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = p_gym_id), 'path', '/i/' || v_token),
    'member_invite:' || v_invite);

  perform private.audit('member.invite_create', p_gym_id, 'gym_member', p_gym_member_id);
  return v_token;                         -- el servidor arma el link /i/<token> y el QR
end $$;

call private.apply_grants();
