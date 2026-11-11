-- T61 · Bucket privado de fotos de perfil. Archivo aparte porque PGlite (tools/db/check.mjs) no tiene Storage.
-- Ruta: {user_id}/{uuid}.jpg. Solo JPEG de hasta 300 KB: el servidor ya lo re-validó (sin EXIF ni GPS).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 307200, array['image/jpeg'])
on conflict (id) do nothing;

create policy avatars_insert_own on storage.objects for insert to authenticated
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- Ver: el propio usuario o el staff de un gimnasio donde es socio. Con esto se firman las URLs.
create policy avatars_select_self_or_staff on storage.objects for select to authenticated
using (
  bucket_id = 'avatars'
  and private.can_view_avatar(private.try_uuid((storage.foldername(name))[1]))
);

-- Borrar: solo lo propio (cambiar o quitar la foto). Sin update: una foto nueva es un archivo nuevo.
create policy avatars_delete_own on storage.objects for delete to authenticated
using (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
