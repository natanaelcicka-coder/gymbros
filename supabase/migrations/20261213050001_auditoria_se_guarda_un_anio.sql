-- =============================================================================
-- Decisión del dueño (13/12/2026): audit_logs se guarda UN AÑO y lo más viejo se borra solo.
-- La tabla sigue siendo de solo inserción: el único borrado posible es el de la tarea nocturna
-- private.job_purge_audit_logs, que prende una marca local de su transacción. Aun con la marca, el
-- trigger solo deja borrar filas de más de un año: nadie puede usarla para borrar auditoría reciente.
-- La programa pg_cron en 20261213050002_auditoria_un_anio_cron_storage.sql.
-- =============================================================================

create or replace function private.audit_logs_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Cualquier sesión puede prender una marca: lo que limita de verdad es la antigüedad de la fila.
  if tg_op = 'DELETE'
     and current_setting('gymbros.purge_audit_logs', true) = 'on'
     and old.occurred_at < now() - interval '1 year' then
    return old;
  end if;
  raise exception 'IMMUTABLE_ROW' using errcode = 'P0001',
    detail = format('%s no admite %s', tg_table_name, tg_op);
end $$;

drop trigger audit_logs_immutable on public.audit_logs;
create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function private.audit_logs_guard();

-- Lotes de 10.000 y como mucho 10 por corrida, para no trabar la base: lo que quede sigue la noche siguiente.
-- Cada lote encuentra lo vencido por el índice audit_logs_time (occurred_at desc, 20261126000004).
create or replace function private.job_purge_audit_logs()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run    bigint := private.job_start('purge_audit_logs');
  v_cutoff timestamptz := now() - interval '1 year';
  v_batch  integer;
  v_total  integer := 0;
begin
  perform set_config('gymbros.purge_audit_logs', 'on', true);
  for i in 1..10 loop
    delete from public.audit_logs
     where id in (select a.id from public.audit_logs a where a.occurred_at < v_cutoff order by a.occurred_at limit 10000);
    get diagnostics v_batch = row_count;
    v_total := v_total + v_batch;
    exit when v_batch < 10000;
  end loop;
  perform set_config('gymbros.purge_audit_logs', 'off', true);
  perform private.job_finish(v_run, v_total, 0);
end $$;

call private.apply_grants();
