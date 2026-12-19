-- Auditoría 3 (16/11) · vincular y desvincular fichas.
-- #6: un socio dado de baja (ficha archivada) que vuelve puede pedir el ingreso, y aprobarlo reactiva su ficha.
-- #2: el dueño puede desvincular la cuenta de una ficha (por ejemplo, si alguien se la quedó con un teléfono ajeno).

-- Copia de 20261112000001: ALREADY_LINKED solo con una ficha activa (la archivada no se ve en la app ni en el carnet).
create or replace function private.create_join_request(p_gym_id uuid, p_share_phone boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  v_name    text;
  v_contact public.user_contacts%rowtype;
  v_id      uuid;
  v_staff   record;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if not exists (select 1 from public.profiles p where p.user_id = v_uid) then
    perform private.fail('PROFILE_REQUIRED');
  end if;
  perform private.assert_gym_writable(p_gym_id);

  if exists (select 1 from public.gym_members m
              where m.gym_id = p_gym_id and m.user_id = v_uid and m.status = 'active') then
    perform private.fail('ALREADY_LINKED');
  end if;

  -- Pedir dos veces no duplica: queda la solicitud pendiente que ya existía.
  select r.id into v_id from public.gym_join_requests r
   where r.gym_id = p_gym_id and r.user_id = v_uid and r.status = 'pending';
  if v_id is not null then
    return jsonb_build_object('status', 'pending');
  end if;

  select p.display_name into v_name from public.profiles p where p.user_id = v_uid;
  if coalesce(p_share_phone, false) then
    select * into v_contact from public.user_contacts c where c.user_id = v_uid and c.kind = 'phone';
  end if;

  insert into public.gym_join_requests (gym_id, user_id, display_name, phone_encrypted, phone_hmac, phone_hint)
  values (p_gym_id, v_uid, v_name,
          case when v_contact.user_id is null then null else v_contact.value_encrypted end,
          case when v_contact.user_id is null then null else v_contact.value_hmac end,
          case when v_contact.user_id is null then null else v_contact.value_hint end)
  returning id into v_id;

  -- Aviso en la app a recepción y dueños (sin datos de salud ni teléfonos).
  for v_staff in
    select s.user_id from public.gym_staff s
     where s.gym_id = p_gym_id and s.status = 'active' and s.role in ('owner', 'reception')
  loop
    perform private.notify_user(
      v_staff.user_id, p_gym_id, 'gym_join_request.v1',
      jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = p_gym_id), 'member_name', v_name),
      'join_request:' || v_id || ':' || v_staff.user_id, array['in_app']);
  end loop;

  return jsonb_build_object('status', 'pending');
end $$;

-- Copia de 20261125000001: si la cuenta ya tiene ficha acá (la archivada de quien vuelve), se reactiva y se aprueba
-- con esa por los dos caminos; vincular otra o crear una nueva chocaba con unique (gym_id, user_id).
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
                        jsonb_build_object('action', 'approve', 'linked', coalesce(v_member = p_link_member_id, false),
                                           'reactivated', v_reactivated));
  return jsonb_build_object('status', 'approved', 'gym_member_id', v_member);
end $$;

-- Desvincular: la ficha queda sin cuenta, con su historia (pagos, cuotas, ingresos), y se puede volver a invitar.
-- Solo el dueño: deshace lo que recepción aprobó. Anda con la ficha archivada (la RLS deja leerla igual a la cuenta)
-- y en solo lectura por exceso (no suma socios).
create or replace function public.unlink_gym_member(p_gym_id uuid, p_member_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user      uuid;
  v_cancelled integer;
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

  -- Un pase pendiente espera que lo acepte esa cuenta desde la app: ya no es de ella.
  update public.member_transfers set status = 'cancelled', resolved_at = now()
   where from_gym_id = p_gym_id and from_member_id = p_member_id and status = 'pending';
  get diagnostics v_cancelled = row_count;

  perform private.audit('member.unlink', p_gym_id, 'gym_member', p_member_id, nullif(btrim(coalesce(p_reason, '')), ''),
                        jsonb_build_object('user_id', v_user, 'cancelled_transfers', v_cancelled));
end $$;

call private.apply_grants();
