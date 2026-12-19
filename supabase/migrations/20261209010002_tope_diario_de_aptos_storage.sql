-- Auditoría 4 (25/11), B17: el tope de 3 archivos por carpeta de medical no frenaba a nadie. Un archivo deja de
-- contar apenas se registra como apto, y cada ficha nueva trae su propia carpeta: una cuenta recién creada podía
-- llenar el espacio compartido (1 GB) en minutos. Acá va un tope diario por gimnasio y el tamaño real por archivo.
-- Solo Supabase: el nombre (_storage) hace que PGlite la saltee; lo prueba supabase/tests/03_storage.test.sql.
--
-- Solo frena: 100 archivos por día y gimnasio siguen siendo hasta 400 MB. Hay que mirar el uso de Storage.

-- La app corta en 4 MB antes de cifrar (MAX_FILE_BYTES en server/actions/medical.ts) y el cifrado suma menos de
-- 300 bytes de encabezado: 4 MiB + 1 KiB. Antes el bucket aceptaba 6 MiB a quien subiera sin pasar por la app.
update storage.buckets set file_size_limit = 4195328 where id = 'medical';

-- Misma función que en 20261208000014, más el tope diario en la rama de medical. El trigger ya existe.
-- Security definer porque cuenta archivos que quien sube no puede leer (recepción no lee aptos) y escribe en
-- rate_limits. Al dispararse no hace falta permiso de EXECUTE: queda en private sin abrirla.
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
    -- Tope diario por gimnasio: un apto registrado deja de contar para el tope de la carpeta y las fichas no tienen
    -- límite, así que sin esto una cuenta llenaba el espacio de todos en minutos. Si la subida se rechaza más abajo,
    -- el contador vuelve atrás con ella: solo cuentan los archivos que entran.
    perform private.rate_limit('medical_upload:' || v_owner, 100, 86400);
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

call private.apply_grants();
