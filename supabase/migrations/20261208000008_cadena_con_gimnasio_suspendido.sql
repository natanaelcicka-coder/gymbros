-- Auditoría 3 (#12): suspender o cerrar un gimnasio frena su cadena, sus links personales y los pases que salen de él.

-- Copia de 20261203000001: suma que el gimnasio del titular no esté suspendido ni cerrado.
create or replace function private.chain_writable(p_chain_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select c.status = 'active' and private.gym_has_feature(c.home_gym_id, 'chain')
                          and private.chain_holder_ok(c.id)
                          and private.gym_write_block(c.home_gym_id) is distinct from 'suspended'
                     from public.chains c where c.id = p_chain_id), false);
$$;

-- Copia de 20261116000001: suma assert_gym_not_suspended después de validar el código.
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

-- Copia de 20261203000001: al aceptar, el gimnasio de origen no puede estar suspendido (ahí se archiva la ficha).
create or replace function public.resolve_member_transfer(p_transfer_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_t public.member_transfers%rowtype;
begin
  if (select auth.uid()) is null then perform private.fail('UNAUTHENTICATED'); end if;
  -- Gimnasio de origen antes que el pase: el mismo orden que archive_gym_member y create_membership.
  perform 1 from public.gyms g
   where g.id = (select t.from_gym_id from public.member_transfers t where t.id = p_transfer_id) for update;
  select t.* into v_t from public.member_transfers t
    join public.gym_members m on m.id = t.from_member_id and m.gym_id = t.from_gym_id
   where t.id = p_transfer_id and t.status = 'pending' and m.user_id = (select auth.uid())
   for update of t;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if p_accept is null then perform private.fail('INVALID_INPUT', 'accept'); end if;

  if not p_accept then
    update public.member_transfers set status = 'rejected', resolved_at = now() where id = v_t.id;
    perform private.audit('member.transfer_reject', v_t.from_gym_id, 'gym_member', v_t.from_member_id, null,
                          jsonb_build_object('transfer_id', v_t.id));
    return jsonb_build_object('status', 'rejected');
  end if;

  perform private.assert_chain_writable(v_t.chain_id);
  perform private.assert_gym_not_suspended(v_t.from_gym_id);
  perform private.assert_gym_writable(v_t.to_gym_id);
  perform private.complete_member_transfer(v_t.id);
  return jsonb_build_object('status', 'completed', 'to_slug', (select g.slug from public.gyms g where g.id = v_t.to_gym_id));
end $$;

call private.apply_grants();
