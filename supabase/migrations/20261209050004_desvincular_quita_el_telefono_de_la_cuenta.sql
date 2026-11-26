-- Revisión del 21/11: desvincular dejaba en la ficha el teléfono de la cuenta que se sacó (accept_member_invite y
-- resolve_join_request lo copian a la ficha). Con ese número, resolve_join_request le daba CONTACT_MISMATCH al
-- socio real y dejaba volver a vincularse a la cuenta sacada. Ahora, si el teléfono de la ficha es el de esa
-- cuenta, se borra junto con el vínculo.
-- atajo: no se sabe si el número lo copió la cuenta o lo cargó recepción; si era el mismo, también se borra y hay que volver a cargarlo.

-- Copia de 20261208000002: suma el borrado del teléfono de la ficha cuando coincide con el de la cuenta.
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
  select m.user_id into v_user from public.gym_members m
   where m.id = p_member_id and m.gym_id = p_gym_id
   for update;
  if v_user is null then perform private.fail('NOT_FOUND', 'gym_member_linked'); end if;

  update public.gym_members set user_id = null where id = p_member_id;

  -- El teléfono de la cuenta que se va no queda en la ficha: no era (o ya no se sabe si era) el del socio.
  update public.gym_members m
     set phone_encrypted = null, phone_hmac = null, phone_hint = null
   where m.id = p_member_id
     and m.phone_hmac = (select c.value_hmac from public.user_contacts c where c.user_id = v_user and c.kind = 'phone');
  v_phone := found;

  -- Un pase pendiente espera que lo acepte esa cuenta desde la app: ya no es de ella.
  update public.member_transfers set status = 'cancelled', resolved_at = now()
   where from_gym_id = p_gym_id and from_member_id = p_member_id and status = 'pending';
  get diagnostics v_cancelled = row_count;

  perform private.audit('member.unlink', p_gym_id, 'gym_member', p_member_id, nullif(btrim(coalesce(p_reason, '')), ''),
                        jsonb_build_object('user_id', v_user, 'cancelled_transfers', v_cancelled, 'phone_cleared', v_phone));
end $$;

call private.apply_grants();
