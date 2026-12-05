-- Seguridad (AGENTS.md §2.5): con esta política, dueño y recepción podían subir al bucket medical con su sesión y
-- la publishable key, sin pasar por el cifrado de la Server Action. Ahora sube solo el servidor, con el cliente
-- secreto y después de public.check_medical_upload (20261210000003). El trigger private.storage_folder_cap sigue
-- igual: ruta, plan, socio y topes valen también para el cliente secreto.
-- Solo Supabase: el nombre (_storage) hace que PGlite la saltee; lo prueba supabase/tests/03_storage.test.sql.

drop policy if exists medical_insert_staff on storage.objects;

call private.apply_grants();
