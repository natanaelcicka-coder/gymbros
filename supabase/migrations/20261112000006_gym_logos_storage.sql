-- T62 · Bucket público de logos de gimnasios (es información del negocio, se ve en el buscador).
-- Ruta: {gym_id}/{uuid}.jpg. Solo el dueño sube y borra; el servidor ya validó el JPEG.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gym-logos', 'gym-logos', true, 307200, array['image/jpeg'])
on conflict (id) do nothing;

create policy gym_logos_insert_owner on storage.objects for insert to authenticated
with check (
  bucket_id = 'gym-logos'
  and private.has_gym_role(private.try_uuid((storage.foldername(name))[1]), array['owner'])
);

create policy gym_logos_delete_owner on storage.objects for delete to authenticated
using (
  bucket_id = 'gym-logos'
  and private.has_gym_role(private.try_uuid((storage.foldername(name))[1]), array['owner'])
);
