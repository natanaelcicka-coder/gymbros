-- Fase 2 · Tarea diaria del ciclo del plan GymBrOS (fin de prueba y exceso de socios).
-- Solo pg_cron: el nombre (_cron_storage) hace que PGlite la saltee. 03:20 UTC = 00:20 ART.
select cron.schedule('gymbros-saas-lifecycle', '20 3 * * *', $$select private.job_saas_lifecycle()$$);
