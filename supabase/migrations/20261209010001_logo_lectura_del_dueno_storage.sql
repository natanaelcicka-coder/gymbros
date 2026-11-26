-- Auditoría 4 (25/11), A1: el dueño no podía borrar el logo anterior. Postgres solo borra las filas que la
-- sesión puede leer, y gym-logos tenía políticas de subir y de borrar pero no de leer: remove() devolvía 0
-- archivos sin error. Con el tope de 3 por carpeta (20261208000014), el cuarto logo se rechazaba para siempre.
-- Solo Supabase: el nombre (_storage) hace que PGlite la saltee; lo prueba supabase/tests/03_storage.test.sql.
--
-- Misma condición que gym_logos_delete_owner. El bucket es público: ver un logo por su URL no pasa por acá.
create policy gym_logos_select_owner on storage.objects for select to authenticated
using (
  bucket_id = 'gym-logos'
  and private.has_gym_role(private.try_uuid((storage.foldername(name))[1]), array['owner'])
);
