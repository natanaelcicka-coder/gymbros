-- Al unir las ramas del 13/12, 20261213050001 (la auditoría dura un año) reemplazó el trigger de audit_logs que
-- 20261213040001 había puesto para recifrar motivos con la secret key. Este guardián junta las dos excepciones;
-- fuera de ellas, la auditoría sigue sin admitir cambios ni borrados.
create or replace function private.audit_logs_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- La purga nocturna (job_purge_audit_logs): solo filas de más de un año.
  if tg_op = 'DELETE'
     and current_setting('gymbros.purge_audit_logs', true) = 'on'
     and old.occurred_at < now() - interval '1 year' then
    return old;
  end if;
  -- tools/keys/rotate.mts: con la secret key, solo el motivo de estas acciones y solo hacia otro cifrado.
  if tg_op = 'UPDATE' and current_user = 'service_role'
     and old.reason is not null
     and old.action in ('payment.void', 'invoice.void', 'membership.cancel', 'member.archive',
                        'admin.access_grant', 'admin.reveal_phone')
     and private.is_staff_text(new.reason, 500)
     and (to_jsonb(new) - 'reason') = (to_jsonb(old) - 'reason') then
    return new;
  end if;
  raise exception 'IMMUTABLE_ROW' using errcode = 'P0001',
    detail = format('%s no admite %s', tg_table_name, tg_op);
end $$;

drop trigger audit_logs_immutable on public.audit_logs;
create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function private.audit_logs_guard();

call private.apply_grants();
