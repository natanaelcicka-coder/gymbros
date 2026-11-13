-- P6 · Avisos automáticos: tarea diaria. 12:15 UTC = 09:15 ART; corre una vez y los reintentos del worker
-- terminan en minutos, así que los avisos salen entre las 9 y las 21.
-- Solo pg_cron: el nombre (_cron_storage) hace que PGlite la saltee.
select cron.schedule('gymbros-auto-notices', '15 12 * * *', $$select private.job_auto_notices()$$);
