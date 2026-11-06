-- T19 · Perfil del deportista: preferencias de avisos, suscripción push y verificación
-- del teléfono en persona.

create or replace function public.set_notification_preferences(p_email_enabled boolean, p_push_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_email_enabled is null or p_push_enabled is null then perform private.fail('INVALID_INPUT', 'preferences'); end if;

  insert into public.notification_preferences (user_id, email_enabled, push_enabled)
  values (v_uid, p_email_enabled, p_push_enabled)
  on conflict (user_id) do update
    set email_enabled = excluded.email_enabled,
        push_enabled = excluded.push_enabled,
        updated_at = now();
end $$;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_endpoint is null or p_endpoint not like 'https://%' or char_length(p_endpoint) > 1000 then
    perform private.fail('INVALID_INPUT', 'endpoint');
  end if;
  if p_p256dh is null or char_length(p_p256dh) not between 20 and 200 then
    perform private.fail('INVALID_INPUT', 'p256dh');
  end if;
  if p_auth is null or char_length(p_auth) not between 8 and 100 then
    perform private.fail('INVALID_INPUT', 'auth');
  end if;

  -- El mismo endpoint puede cambiar de dueño (otra persona en el mismo celular).
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_secret)
  values (v_uid, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth_secret = excluded.auth_secret;
end $$;

create or replace function public.verify_member_phone_in_person(p_gym_id uuid, p_member_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_member public.gym_members%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  select * into v_member from public.gym_members m where m.id = p_member_id and m.gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_member.user_id is null then perform private.fail('INVALID_INPUT', 'member_unlinked'); end if;

  begin
    update public.user_contacts c
       set verified_at = now(), verification_method = 'staff_in_person', verified_by = v_uid
     where c.user_id = v_member.user_id and c.kind = 'phone';
    if not found then perform private.fail('INVALID_INPUT', 'no_phone'); end if;
  exception when unique_violation then
    -- El número ya está verificado en otra cuenta: no se puede duplicar la verificación.
    perform private.fail('PHONE_TAKEN');
  end;

  perform private.audit('contact.verify_in_person', p_gym_id, 'gym_member', p_member_id);
end $$;

call private.apply_grants();
