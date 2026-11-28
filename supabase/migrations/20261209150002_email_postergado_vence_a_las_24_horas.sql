-- Auditoría 4 · ronda 2: un email postergado (Resend rechaza por la cuenta) no vencía nunca y podía salir días
-- después con links ya vencidos o datos viejos, gastándose el cupo nuevo antes que los avisos del día.
-- Si ya tenía que haber salido hace más de 24 horas, queda fallido. Se mira not_before y no created_at:
-- un aviso programado a futuro no tiene que fallar apenas le toca salir.

create or replace function public.svc_complete_delivery(
  p_id uuid, p_status text, p_provider_message_id text default null, p_error text default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('sent', 'failed', 'skipped', 'deferred') then perform private.fail('INVALID_INPUT', 'status'); end if;
  update public.notification_deliveries d set
    status              = case when p_status = 'deferred' and d.not_before < now() - interval '24 hours' then 'failed'
                               when p_status = 'deferred' or (p_status = 'failed' and d.attempts < 5) then 'pending'
                               else p_status end,
    attempts            = case when p_status = 'deferred' then greatest(d.attempts - 1, 0) else d.attempts end,
    not_before          = case when p_status = 'failed' then now() + make_interval(mins => d.attempts * d.attempts)
                               else d.not_before end,
    provider_message_id = coalesce(p_provider_message_id, d.provider_message_id),
    last_error          = left(p_error, 500),
    sent_at             = case when p_status = 'sent' then now() else d.sent_at end,
    locked_until        = case when p_status = 'deferred' and d.not_before >= now() - interval '24 hours'
                               then now() + interval '1 minute' end
  where d.id = p_id;
end $$;

call private.apply_grants();
