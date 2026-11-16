-- Auditoría 3 (16/11), hallazgo 20: las reglas de subida de Storage miraban la carpeta y nunca cuántos archivos
-- había. Con la sesión del usuario se podía subir directo, sin pasar por la app, hasta llenar el espacio; y el
-- bucket público gym-logos servía de hosting. Solo Supabase: el nombre (_storage) hace que PGlite la saltee;
-- lo prueba supabase/tests/03_storage.test.sql.
--
-- El tope va en un trigger y no en las políticas: con una URL firmada (createSignedUploadUrl) o con TUS, la API
-- de Storage prueba la política al firmar y después guarda el archivo como superusuario, sin RLS. El trigger
-- corre en cada insert, venga por donde venga. Quién sube sigue en las políticas de siempre (0009,
-- 20261112000004 y 20261112000006); acá va solo lo que no depende de quién sube.
--
-- La app sube siempre con un nombre nuevo (uuid, sin upsert): la foto y el logo borran el anterior apenas se
-- guarda el nuevo, y cada apto nuevo es otro archivo (los viejos quedan, no hay política de borrado).

-- Security definer porque cuenta archivos que quien sube no puede leer (recepción no lee aptos; gym-logos no
-- tiene política de lectura). Al dispararse no hace falta permiso de EXECUTE: queda en private sin abrirla.
create or replace function private.storage_folder_cap()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_dirs   text[] := storage.foldername(new.name);
  v_owner  uuid   := private.try_uuid(v_dirs[1]);
  v_member uuid   := private.try_uuid(v_dirs[2]);
  v_folder text;
begin
  -- La carpeta tiene que ser el uuid tal cual (minúsculas y con guiones): escrito de otra forma sería otra
  -- carpeta con su propio tope.
  if v_owner is null or v_dirs[1] <> v_owner::text then
    raise exception 'STORAGE_UPLOAD_REJECTED' using errcode = '42501';
  end if;
  v_folder := v_dirs[1] || '/';

  -- medical: el socio existe en ese gimnasio y el plan incluye el apto.
  if new.bucket_id = 'medical' then
    if v_member is null or v_dirs[2] <> v_member::text
       or not private.gym_has_feature(v_owner, 'medical_clearance')
       or not exists (select 1 from public.gym_members m where m.id = v_member and m.gym_id = v_owner) then
      raise exception 'STORAGE_UPLOAD_REJECTED' using errcode = '42501';
    end if;
    v_folder := v_folder || v_dirs[2] || '/';
  end if;

  -- El lock dura hasta el commit del insert real: dos subidas a la vez a la misma carpeta se esperan, y la
  -- segunda cuenta (la función es volátil) lo que la primera ya guardó.
  perform pg_advisory_xact_lock(hashtextextended('storage_folder_cap:' || new.bucket_id || ':' || v_folder, 0));

  -- Tope de 3: cambiar la foto o el logo sube el nuevo antes de borrar el anterior, y queda uno de margen si
  -- ese borrado falla. En medical cuentan solo los archivos que ningún apto usa (los huérfanos), así un apto
  -- nuevo siempre entra. Pisar un archivo que ya existe (upsert) no suma.
  -- atajo: recorre los archivos del bucket en cada subida; con decenas de miles por bucket, sumar un índice por carpeta.
  -- atajo: si borrar el anterior falla dos veces (la app ignora ese error) o se corta la red tres veces entre
  -- subir un apto y registrarlo, la carpeta queda llena y la pantalla no lo resuelve: hay que borrar los
  -- sobrantes con el cliente secreto (removeOrphanMedicalFile para aptos). Sumar una limpieza si pasa.
  if (select count(*) from storage.objects o
       where o.bucket_id = new.bucket_id and starts_with(o.name, v_folder) and o.name <> new.name
         and not (new.bucket_id = 'medical' and exists (
               select 1 from public.medical_clearances c where c.gym_member_id = v_member and c.file_path = o.name))
     ) >= 3 then
    raise exception 'STORAGE_FOLDER_FULL' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger objects_folder_cap before insert on storage.objects
  for each row when (new.bucket_id in ('avatars', 'gym-logos', 'medical'))
  execute function private.storage_folder_cap();

call private.apply_grants();
