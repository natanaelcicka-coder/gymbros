-- Bucket público de la landing: content.json + img/{uuid}.{jpg|png|webp}.
-- Lo lee cualquiera (es la página pública); solo un superadmin con MFA escribe y borra.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('landing', 'landing', true, 5242880, array['application/json', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy landing_insert_superadmin on storage.objects for insert to authenticated
with check (bucket_id = 'landing' and private.is_platform_superadmin());

-- upsert de content.json = update
create policy landing_update_superadmin on storage.objects for update to authenticated
using (bucket_id = 'landing' and private.is_platform_superadmin())
with check (bucket_id = 'landing' and private.is_platform_superadmin());

create policy landing_delete_superadmin on storage.objects for delete to authenticated
using (bucket_id = 'landing' and private.is_platform_superadmin());

-- list() del panel lee storage.objects: el bucket público solo sirve las descargas.
create policy landing_select_superadmin on storage.objects for select to authenticated
using (bucket_id = 'landing' and private.is_platform_superadmin());
