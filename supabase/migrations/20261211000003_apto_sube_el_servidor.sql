-- Seguridad (AGENTS.md §2.5): el archivo del apto se sube cifrado desde el servidor con el cliente secreto, y la
-- política medical_insert_staff se borra (20261211000004_apto_sin_subida_directa_storage.sql). Sin ella, nadie
-- sube un apto en claro con su sesión por la API de Storage. Antes de subir, el servidor pregunta acá si quien
-- está logueado puede: mismas comprobaciones que record_medical_clearance, sin escribir nada.

create or replace function public.check_medical_upload(p_gym_id uuid, p_member_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_feature(p_gym_id, 'medical_clearance');
  perform private.assert_gym_writable(p_gym_id);
  if p_member_id is null
     or not exists (select 1 from public.gym_members m where m.id = p_member_id and m.gym_id = p_gym_id) then
    perform private.fail('NOT_FOUND');
  end if;
end $$;

call private.apply_grants();
