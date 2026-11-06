-- =============================================================================
-- GymBrOS v1 · 0009 · pg_cron, pg_net y Storage (SOLO Supabase)
-- Requisitos previos (TAREA HUMANA, ver 09_TAREAS_HUMANAS.md):
--   1. En el proyecto de Supabase: Database → Extensions → habilitar pg_cron y pg_net.
--   2. Crear los secretos en Vault (una vez por entorno, desde el SQL Editor):
--        select vault.create_secret('https://app.TU-DOMINIO', 'app_url');
--        select vault.create_secret('<cadena aleatoria de 48+ caracteres>', 'cron_secret');
--      El mismo valor de cron_secret va en Vercel como CRON_SECRET.
-- pg_cron usa hora UTC. Argentina = UTC-3 → 03:10 UTC = 00:10 ART.
-- =============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Reprogramar sin duplicar: cron.schedule con el mismo nombre reemplaza el job.
select cron.schedule('gymbros-end-memberships',  '5 3 * * *',  $$select private.job_end_memberships()$$);
select cron.schedule('gymbros-emit-invoices',    '10 3 * * *', $$select private.job_emit_invoices()$$);
select cron.schedule('gymbros-late-fees',        '30 3 * * *', $$select private.job_apply_late_fees()$$);
select cron.schedule('gymbros-usage-snapshots',  '0 4 * * *',  $$select private.job_usage_snapshots()$$);
select cron.schedule('gymbros-cleanup',          '0 5 * * *',  $$select private.job_cleanup()$$);
select cron.schedule('gymbros-due-reminders',    '0 12 * * *', $$select private.job_due_reminders()$$);
select cron.schedule('gymbros-weekly-summary',   '0 12 * * 1', $$select private.job_weekly_owner_summary()$$);

-- Despacho de avisos: cada minuto llama al worker de la app (Vercel).
select cron.schedule('gymbros-dispatch-deliveries', '* * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'app_url') || '/api/internal/deliveries',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 25000
  )
  where exists (select 1 from public.notification_deliveries
                where status in ('pending', 'sending') and not_before <= now() limit 1);
$$);

-- -----------------------------------------------------------------------------
-- Storage: bucket privado para el apto físico (archivos YA cifrados)
-- Ruta: <gym_id>/<gym_member_id>/<uuid>.bin
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('medical', 'medical', false, 6291456, array['application/octet-stream'])
on conflict (id) do nothing;

create policy medical_insert_staff on storage.objects for insert to authenticated
with check (
  bucket_id = 'medical'
  and private.has_gym_role(private.try_uuid((storage.foldername(name))[1]), array['owner', 'reception'])
);

create policy medical_select_owner_or_self on storage.objects for select to authenticated
using (
  bucket_id = 'medical'
  and (
    private.has_gym_role(private.try_uuid((storage.foldername(name))[1]), array['owner'])
    or private.owns_gym_member(private.try_uuid((storage.foldername(name))[2]))
  )
);
-- Sin políticas de update/delete: un apto subido no se pisa ni se borra desde la app.
