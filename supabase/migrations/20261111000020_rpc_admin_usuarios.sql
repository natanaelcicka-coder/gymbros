-- T44 · Usuarios: búsqueda exacta (email o teléfono) y notas de soporte cifradas.
-- La Admin no ve el email completo ni el teléfono: solo el enmascarado y los últimos 4.
create or replace function public.admin_search_user(p_email text default null, p_phone_hmac text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if (p_email is null) = (p_phone_hmac is null) then
    perform private.fail('INVALID_INPUT', 'query');
  end if;
  if p_phone_hmac is not null and p_phone_hmac !~ '^[0-9a-f]{64}$' then
    perform private.fail('INVALID_INPUT', 'phone');
  end if;

  if p_email is not null then
    select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1;
  else
    select c.user_id into v_user from public.user_contacts c
     where c.kind = 'phone' and c.value_hmac = p_phone_hmac limit 1;
  end if;
  if v_user is null then perform private.fail('NOT_FOUND'); end if;

  select jsonb_build_object(
    'user_id', u.id,
    'display_name', (select p.display_name from public.profiles p where p.user_id = u.id),
    'email_masked', case when u.email is null then null
                         else left(u.email, 1) || '•••@' || split_part(u.email, '@', 2) end,
    'phone_hint', (select c.value_hint from public.user_contacts c where c.user_id = u.id and c.kind = 'phone'),
    'created_at', (select p.created_at from public.profiles p where p.user_id = u.id),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object('gym_id', g.id, 'gym_name', g.name, 'role', s.role) order by g.name)
        from public.gym_staff s join public.gyms g on g.id = s.gym_id
       where s.user_id = u.id and s.status = 'active'
    ), '[]'::jsonb),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object('gym_id', g.id, 'gym_name', g.name, 'status', m.status) order by g.name)
        from public.gym_members m join public.gyms g on g.id = m.gym_id
       where m.user_id = u.id
    ), '[]'::jsonb)
  ) into v_result
  from auth.users u where u.id = v_user;

  perform private.audit('admin.user_search', null, 'user', v_user, null,
                        jsonb_build_object('by', case when p_email is null then 'phone' else 'email' end), 'platform');
  return v_result;
end $$;

create or replace function public.admin_add_support_note(p_gym_id uuid, p_user_id uuid, p_body_encrypted text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_gym_id is null and p_user_id is null then perform private.fail('INVALID_INPUT', 'target'); end if;
  if p_body_encrypted is null or p_body_encrypted !~ '^v1:' then
    perform private.fail('INVALID_INPUT', 'body');
  end if;
  if p_gym_id is not null and not exists (select 1 from public.gyms where id = p_gym_id) then
    perform private.fail('NOT_FOUND', 'gym');
  end if;

  insert into public.support_notes (gym_id, user_id, staff_user_id, body_encrypted)
  values (p_gym_id, p_user_id, (select auth.uid()), p_body_encrypted)
  returning id into v_id;

  perform private.audit('admin.support_note', p_gym_id, 'user', p_user_id, null,
                        jsonb_build_object('note_id', v_id), 'platform');
  return v_id;
end $$;

create or replace function public.admin_list_support_notes(p_user_id uuid default null, p_gym_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_user_id is null and p_gym_id is null then perform private.fail('INVALID_INPUT', 'target'); end if;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.created_at desc), '[]'::jsonb) into v_items
  from (
    select n.id, n.gym_id, n.user_id, n.body_encrypted, n.created_at,
           (select p.display_name from public.profiles p where p.user_id = n.staff_user_id) as author_name
      from public.support_notes n
     where (p_user_id is null or n.user_id = p_user_id)
       and (p_gym_id is null or n.gym_id = p_gym_id)
     order by n.created_at desc
     limit 50
  ) t;

  return v_items;
end $$;

call private.apply_grants();
