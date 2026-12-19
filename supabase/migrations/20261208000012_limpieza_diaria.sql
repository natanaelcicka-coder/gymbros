-- Auditoría 3 (16/11), hallazgo 19: la limpieza diaria dejaba para siempre la bandeja de avisos de cada
-- usuario y los envíos fallidos, y la base crecía sin parar. El registro de pg_cron se limpia aparte en
-- 20261208000013 (PGlite no tiene pg_cron).
-- Ninguna clave de deduplicación se vuelve a usar después de 180 días: todas llevan un id, una fecha o un
-- instante, y los recordatorios de cuotas miran solo 3 días hacia atrás. Borrar no hace que se repita un aviso.

-- Copia de 20261110000008: suma la bandeja (notifications) y los envíos fallidos a lo que se borra a los 180 días.
create or replace function private.job_cleanup()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run bigint := private.job_start('cleanup');
begin
  delete from public.checkin_tokens where expires_at < now() - interval '1 day';
  delete from public.rate_limits where window_start < now() - interval '2 days';
  -- Los pendientes y los que se están enviando quedan: todavía están en la cola.
  delete from public.notification_deliveries where status in ('sent', 'skipped', 'failed') and created_at < now() - interval '180 days';
  delete from public.notifications where created_at < now() - interval '180 days';
  perform private.job_finish(v_run, 0, 0);
end $$;

call private.apply_grants();
