-- T36 · Apto físico: registrar el vencimiento y habilitar la descarga del archivo al dueño.
create or replace function public.record_medical_clearance(
  p_gym_id uuid, p_member_id uuid, p_issued_on date, p_expires_on date, p_file_path text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  if p_expires_on is null then perform private.fail('INVALID_INPUT', 'expires_on'); end if;
  if p_issued_on is not null and p_expires_on <= p_issued_on then perform private.fail('INVALID_INPUT', 'dates'); end if;
  if p_file_path is not null and p_file_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.bin$' then
    perform private.fail('INVALID_INPUT', 'file');
  end if;
  if not exists (select 1 from public.gym_members m where m.id = p_member_id and m.gym_id = p_gym_id) then
    perform private.fail('NOT_FOUND');
  end if;

  insert into public.medical_clearances (gym_id, gym_member_id, issued_on, expires_on, file_path, uploaded_by)
  values (p_gym_id, p_member_id, p_issued_on, p_expires_on, p_file_path, (select auth.uid()))
  returning id into v_id;

  perform private.audit('medical.record', p_gym_id, 'gym_member', p_member_id);
  return v_id;
end $$;

-- El archivo es dato de salud: solo el dueño lo puede abrir, y queda auditado.
create or replace function public.get_medical_file_path(p_gym_id uuid, p_member_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_path text;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);

  select c.file_path into v_path
    from public.medical_clearances c
   where c.gym_id = p_gym_id and c.gym_member_id = p_member_id and c.file_path is not null
   order by c.created_at desc limit 1;
  if v_path is null then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('medical.file_open', p_gym_id, 'gym_member', p_member_id);
  return v_path;
end $$;

call private.apply_grants();
