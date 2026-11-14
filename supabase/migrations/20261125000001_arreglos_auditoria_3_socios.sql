-- Auditoría 3 · socios.
-- 1) Vincular un pedido de ingreso a una ficha con teléfono exige el mismo teléfono (CONTACT_MISMATCH).

-- Copia de 20261111000004: solo suma la comparación de teléfono al vincular.
create or replace function public.resolve_join_request(
  p_gym_id uuid, p_request_id uuid, p_action text, p_link_member_id uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_req    public.gym_join_requests%rowtype;
  v_member uuid;
  v_phone  text;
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
