-- Revisión 28/11: desvincular comparaba el teléfono de la ficha con el que la cuenta tiene HOY. Si la cuenta lo
-- cambió después de vincularse, el número copiado quedaba en la ficha (CONTACT_MISMATCH para el socio real), y si
-- recepción había cargado el mismo número, se borraba. Ahora la ficha guarda si su teléfono vino de la cuenta.

alter table public.gym_members add column phone_from_account boolean not null default false;

-- Fichas ya vinculadas: se marca lo que antes se hubiera borrado (mismo teléfono que la cuenta).
-- atajo: en las viejas no se sabe quién cargó el número; se mantiene el criterio anterior solo para ellas.
update public.gym_members m set phone_from_account = true
  from public.user_contacts c
 where c.user_id = m.user_id and c.kind = 'phone' and c.value_hmac = m.phone_hmac;

-- Si otra RPC cambia el teléfono (recepción lo corrige, un pase lo copia) sin tocar la marca, ese número ya no es el
-- de la cuenta: la marca se apaga sola y desvincular no borra un número que cargó el gimnasio.
create or replace function private.gym_members_phone_from_account()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.phone_hmac is distinct from old.phone_hmac and new.phone_from_account is not distinct from old.phone_from_account then
    new.phone_from_account := false;
  end if;
  return new;
end $$;
create trigger gym_members_phone_from_account before update of phone_hmac on public.gym_members
  for each row execute function private.gym_members_phone_from_account();

-- Copia de 20261208000008: marca la ficha cuando el teléfono lo puso la cuenta (la ficha no tenía).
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
  -- Un gimnasio suspendido o cerrado no suma cuentas (un link viejo o filtrado no vincula).
  perform private.assert_gym_not_suspended(inv.gym_id);
  if exists (select 1 from public.gym_members where gym_id = inv.gym_id and user_id = v_uid) then
    perform private.fail('ALREADY_LINKED');
  end if;

  -- Si la ficha no tiene teléfono, se completa con el del usuario (consentimiento: al aceptar)
  select * into v_c from public.user_contacts where user_id = v_uid and kind = 'phone';

  update public.gym_members set
    user_id            = v_uid,
    source             = case when source = 'manual' then 'invite' else source end,
    phone_encrypted    = coalesce(phone_encrypted, v_c.value_encrypted),
    phone_hmac         = coalesce(phone_hmac, v_c.value_hmac),
    phone_hint         = coalesce(phone_hint, v_c.value_hint),
    phone_from_account = phone_from_account or (phone_hmac is null and v_c.value_hmac is not null)
  where id = inv.gym_member_id and user_id is null and status = 'active';
  if not found then perform private.fail('TOKEN_INVALID'); end if;

  update public.gym_member_invites set accepted_at = now(), accepted_by = v_uid where id = inv.id;
  perform private.audit('member.invite_accept', inv.gym_id, 'gym_member', inv.gym_member_id);
  return jsonb_build_object('gym_id', inv.gym_id, 'gym_member_id', inv.gym_member_id);
end $$;

-- Copia de 20261208000002: la ficha nueva que sale del pedido marca que su teléfono es el de la cuenta.
create or replace function public.resolve_join_request(
  p_gym_id uuid, p_request_id uuid, p_action text, p_link_member_id uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_req         public.gym_join_requests%rowtype;
  v_member      uuid;
  v_phone       text;
  v_reactivated boolean := false;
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

  -- Socio que vuelve: su ficha ya está vinculada a esta cuenta, con su historia. Se reactiva antes de las dos ramas.
  select m.id into v_member from public.gym_members m
   where m.gym_id = p_gym_id and m.user_id = v_req.user_id
   for update;
  if v_member is not null then
    update public.gym_members set status = 'active' where id = v_member and status = 'archived';
    v_reactivated := found;
    if v_reactivated then
      perform private.audit('member.unarchive', p_gym_id, 'gym_member', v_member, 'Volvió a pedir el ingreso');
    end if;
  elsif p_link_member_id is not null then
    -- El pedido llega por internet y el nombre no prueba quién es: si la ficha tiene teléfono, tiene que coincidir.
    -- atajo: una ficha sin teléfono se sigue vinculando solo por el nombre; si molesta, exigir el link personal.
    select m.phone_hmac into v_phone from public.gym_members m
     where m.id = p_link_member_id and m.gym_id = p_gym_id
     for update;
    if v_phone is not null and v_phone is distinct from v_req.phone_hmac then
      perform private.fail('CONTACT_MISMATCH');
    end if;

    -- Vincular a la ficha que ya existía (socio cargado a mano sin cuenta).
    update public.gym_members m
       set user_id = v_req.user_id
     where m.id = p_link_member_id and m.gym_id = p_gym_id and m.status = 'active' and m.user_id is null;
    if not found then perform private.fail('NOT_FOUND', 'gym_member_unlinked'); end if;
    v_member := p_link_member_id;
  else
    insert into public.gym_members (gym_id, user_id, display_name, phone_encrypted, phone_hmac, phone_hint,
                                    phone_from_account, source, created_by)
    values (p_gym_id, v_req.user_id, v_req.display_name, v_req.phone_encrypted, v_req.phone_hmac, v_req.phone_hint,
            v_req.phone_hmac is not null, 'join_request', (select auth.uid()))
    returning id into v_member;
  end if;

  update public.gym_join_requests
     set status = 'approved', gym_member_id = v_member,
         resolved_by = (select auth.uid()), resolved_at = now()
   where id = p_request_id;

  perform private.audit('member.join_resolve', p_gym_id, 'gym_join_request', p_request_id, null,
                        jsonb_build_object('action', 'approve', 'linked', coalesce(v_member = p_link_member_id, false),
                                           'reactivated', v_reactivated));
  return jsonb_build_object('status', 'approved', 'gym_member_id', v_member);
end $$;

-- Copia de 20261209050004: borra el teléfono según la marca de la ficha, no contra el contacto actual de la cuenta.
create or replace function public.unlink_gym_member(p_gym_id uuid, p_member_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user      uuid;
  v_cancelled integer;
  v_phone     boolean;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_not_suspended(p_gym_id);
  if p_member_id is null then perform private.fail('INVALID_INPUT', 'member_id'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) > 300 then perform private.fail('INVALID_INPUT', 'reason'); end if;

  -- El gimnasio primero, como request/resolve_member_transfer: no se cruza con aceptar un pase al mismo tiempo.
  perform 1 from public.gyms g where g.id = p_gym_id for update;
  select m.user_id, m.phone_from_account into v_user, v_phone from public.gym_members m
   where m.id = p_member_id and m.gym_id = p_gym_id
   for update;
  if v_user is null then perform private.fail('NOT_FOUND', 'gym_member_linked'); end if;

  -- El teléfono que copió la cuenta que se va no queda en la ficha: no era el del socio. El de recepción queda.
  update public.gym_members m
     set user_id = null, phone_from_account = false,
         phone_encrypted = case when v_phone then null else m.phone_encrypted end,
         phone_hmac      = case when v_phone then null else m.phone_hmac end,
         phone_hint      = case when v_phone then null else m.phone_hint end
   where m.id = p_member_id;

  -- Un pase pendiente espera que lo acepte esa cuenta desde la app: ya no es de ella.
  update public.member_transfers set status = 'cancelled', resolved_at = now()
   where from_gym_id = p_gym_id and from_member_id = p_member_id and status = 'pending';
  get diagnostics v_cancelled = row_count;

  perform private.audit('member.unlink', p_gym_id, 'gym_member', p_member_id, nullif(btrim(coalesce(p_reason, '')), ''),
                        jsonb_build_object('user_id', v_user, 'cancelled_transfers', v_cancelled, 'phone_cleared', v_phone));
end $$;

call private.apply_grants();
