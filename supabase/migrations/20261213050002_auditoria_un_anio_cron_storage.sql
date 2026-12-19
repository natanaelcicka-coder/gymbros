-- Decisión del dueño (13/12/2026): la auditoría de más de un año se borra sola cada noche.
-- 05:15 UTC = 02:15 ART, después de gymbros-cleanup. Solo pg_cron: el nombre (_cron_storage) hace que PGlite la saltee.
select cron.schedule('gymbros-purge-audit-logs', '15 5 * * *', $$select private.job_purge_audit_logs()$$);
