-- Decisión del dueño (13/12): si la recepción verificó en persona un número en la cuenta equivocada, el dueño
-- real del número queda con PHONE_TAKEN y nada lo deshacía. El dueño del gimnasio puede quitar esa verificación,
-- solo si la hizo su gimnasio: no la de otro gimnasio ni la que hizo la persona sola.
--
-- Se puede pedir desde la ficha de la cuenta verificada o desde la del dueño real del número (la que da
-- PHONE_TAKEN): en los dos casos se busca la verificación de ese número.
--
-- "La hizo este gimnasio": verify_member_phone_in_person escribe verified_at = now(), verified_by = quien verificó
-- y la auditoría en la misma transacción. Se busca esa fila de auditoría (mismo gimnasio, misma persona, mismo
-- instante). La auditoría no se borra ni se edita, así que el rastro no se pierde.

create or replace function public.clear_member_phone_verification(p_gym_id uuid, p_gym_member_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_member  public.gym_members%rowtype;
  v_hmac    text;
  v_contact public.user_contacts%rowtype;
  v_holder  uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  if p_gym_member_id is null then perform private.fail('INVALID_INPUT', 'member'); end if;

  select * into v_member from public.gym_members m where m.id = p_gym_member_id and m.gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_member.user_id is null then perform private.fail('INVALID_INPUT', 'member_unlinked'); end if;

  select c.value_hmac into v_hmac from public.user_contacts c where c.user_id = v_member.user_id and c.kind = 'phone';
  if not found then perform private.fail('INVALID_INPUT', 'no_phone'); end if;

  -- Verificado hay a lo sumo uno por número (user_contacts_verified_unique): el de esta cuenta o el de otra.
  select * into v_contact from public.user_contacts c
   where c.kind = 'phone' and c.value_hmac = v_hmac and c.verified_at is not null
   for update;
  if not found or v_contact.verification_method is distinct from 'staff_in_person' then
    perform private.fail('PHONE_NOT_VERIFIED_HERE');
  end if;

  select a.target_id into v_holder from public.audit_logs a
   where a.gym_id = p_gym_id and a.action = 'contact.verify_in_person' and a.target_type = 'gym_member'
     and a.actor_id = v_contact.verified_by and a.occurred_at = v_contact.verified_at
   limit 1;
  if v_holder is null then perform private.fail('PHONE_NOT_VERIFIED_HERE'); end if;

  update public.user_contacts c
     set verified_at = null, verification_method = null, verified_by = null
   where c.id = v_contact.id;

  perform private.audit('contact.unverify_in_person', p_gym_id, 'gym_member', v_holder, null,
                        jsonb_build_object('requested_from', p_gym_member_id));
end $$;

call private.apply_grants();
