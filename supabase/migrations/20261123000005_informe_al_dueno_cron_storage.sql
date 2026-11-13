-- P3 · Informe al dueño: tarea diaria (el informe sale los lunes o el día 1, según el gimnasio).
-- Solo pg_cron: el nombre (_cron_storage) hace que PGlite la saltee. 12:00 UTC = 09:00 ART.
select cron.schedule('gymbros-owner-reports', '0 12 * * *', $$select private.job_owner_reports()$$);
