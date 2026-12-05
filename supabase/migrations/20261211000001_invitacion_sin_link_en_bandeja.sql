-- Seguridad: create_member_invite guarda el link de la invitación ('/i/<token>') en el payload del aviso, y
-- gym_member_invites solo tiene el hash. Cuando el aviso ya no se va a mandar (sent, skipped o failed final)
-- se le saca 'path': el token en claro ya no duraba 180 días en la bandeja de salida.
-- Igual que 20261209150002, más el borrado de 'path' al final.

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

  update public.notification_deliveries d set payload = d.payload - 'path'
  where d.id = p_id and d.template = 'member_invite.v1' and d.status <> 'pending' and d.payload ? 'path';
end $$;

-- Las invitaciones que ya salieron (o quedaron finales) antes de esta migración.
update public.notification_deliveries set payload = payload - 'path'
where template = 'member_invite.v1' and status in ('sent', 'skipped', 'failed') and payload ? 'path';

call private.apply_grants();
