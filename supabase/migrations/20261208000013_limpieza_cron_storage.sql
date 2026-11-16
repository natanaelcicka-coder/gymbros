-- Auditoría 3 (16/11), hallazgo 19: pg_cron guarda una fila por corrida en cron.job_run_details y el
-- despacho de avisos corre cada minuto (unas 525.000 filas por año). 05:30 UTC = 02:30 ART, después de
-- gymbros-cleanup. Solo pg_cron: el nombre (_cron_storage) hace que PGlite la saltee.
select cron.schedule('gymbros-cron-log-cleanup', '30 5 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '14 days'$$);

call private.apply_grants();
