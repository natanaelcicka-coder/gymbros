-- Auditoría 4 · ronda 2: con Resend rechazando por la cuenta, el worker cortaba la corrida tras el primer lote
-- (si no, otro lote traía los mismos emails) y los push salían de a 25 por minuto.
-- Ahora 'deferred' deja la fila pendiente pero trabada 1 minuto: los lotes siguientes de la misma corrida no la traen
-- y la toma la corrida del minuto siguiente. Queda en 'pending' (no en 'sending') para que /estado la siga contando atrasada.

create or replace function public.svc_complete_delivery(
  p_id uuid, p_status text, p_provider_message_id text default null, p_error text default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('sent', 'failed', 'skipped', 'deferred') then perform private.fail('INVALID_INPUT', 'status'); end if;
  update public.notification_deliveries d set
    status              = case when p_status = 'deferred' or (p_status = 'failed' and d.attempts < 5) then 'pending'
                               else p_status end,
    attempts            = case when p_status = 'deferred' then greatest(d.attempts - 1, 0) else d.attempts end,
    not_before          = case when p_status = 'failed' then now() + make_interval(mins => d.attempts * d.attempts)
                               else d.not_before end,
    provider_message_id = coalesce(p_provider_message_id, d.provider_message_id),
    last_error          = left(p_error, 500),
    sent_at             = case when p_status = 'sent' then now() else d.sent_at end,
    locked_until        = case when p_status = 'deferred' then now() + interval '1 minute' end
  where d.id = p_id;
end $$;

-- Un pendiente con locked_until futuro es un email postergado: no se reclama hasta que vence la traba.
create or replace function public.svc_claim_deliveries(p_limit integer default 50)
returns setof public.notification_deliveries
language sql
security definer
set search_path = ''
as $$
  -- El worker murió en el último intento: sin esto la fila queda en 'sending' para siempre.
  update public.notification_deliveries z
     set status = 'failed', locked_until = null,
         last_error = coalesce(z.last_error, 'worker sin respuesta en el último intento')
   where z.status = 'sending' and z.locked_until < now() and z.attempts >= 5;

  update public.notification_deliveries d
     set status = 'sending', locked_until = now() + interval '2 minutes', attempts = d.attempts + 1
   where d.id in (
     select x.id from public.notification_deliveries x
     -- La condición va repetida: es la que se vuelve a mirar si otro worker tomó la fila entre el orden y el lock.
     where ((x.status = 'pending' and (x.locked_until is null or x.locked_until < now()))
            or (x.status = 'sending' and x.locked_until < now()))
       and x.not_before <= now() and x.attempts < 5
       and x.id in (
         select r.id from (
           select c.id, c.not_before,
                  row_number() over (partition by c.channel order by c.not_before) as turn
             from public.notification_deliveries c
            where ((c.status = 'pending' and (c.locked_until is null or c.locked_until < now()))
                   or (c.status = 'sending' and c.locked_until < now()))
              and c.not_before <= now() and c.attempts < 5) r
         order by r.turn, r.not_before
         limit least(greatest(p_limit, 1), 200))
     for update skip locked)
  returning d.*;
$$;

call private.apply_grants();
