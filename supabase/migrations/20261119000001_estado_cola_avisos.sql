-- /estado de la Admin: la cola de avisos necesita saber si se trabó o falló hace poco.
-- "failed" es histórico (la limpieza no borra fallidos), así que no sirve para el semáforo.

create or replace function public.admin_delivery_stats()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;

  select jsonb_build_object(
    'pending', count(*) filter (where status = 'pending'),
    'sending', count(*) filter (where status = 'sending'),
    'sent',    count(*) filter (where status = 'sent'),
    'skipped', count(*) filter (where status = 'skipped'),
    'failed',  count(*) filter (where status = 'failed'),
    -- Aproximado: no hay fecha del fallo, se usa la de creación del aviso.
    'failed_24h', count(*) filter (where status = 'failed' and created_at >= now() - interval '24 hours'),
    -- El worker corre cada minuto: un pendiente que ya debía salir hace 15 min es una cola trabada.
    'overdue', count(*) filter (where status = 'pending' and not_before < now() - interval '15 minutes'),
    'last_attempt_at', max(created_at)
  ) into v_result
  from public.notification_deliveries;

  return v_result;
end $$;

call private.apply_grants();
