-- P4 · Alertas de caja: tarea diaria. 13:00 UTC = 10:00 ART, de día para que el push no llegue de madrugada.
-- Solo pg_cron: el nombre (_cron_storage) hace que PGlite la saltee.
select cron.schedule('gymbros-cash-alerts', '0 13 * * *', $$select private.job_cash_alerts()$$);
