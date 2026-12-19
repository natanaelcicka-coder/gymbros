-- Auditoría 4 · B10: si Resend rechaza por un problema de la cuenta (clave inválida, cupo del día o del mes agotado),
-- el aviso no tiene que gastar un intento: a la media hora quedaba fallido para siempre y nadie lo reenviaba.

-- 'deferred': vuelve a pendiente, devuelve el intento que gastó el reclamo y no corre not_before
-- (así /estado lo muestra atrasado en rojo y sale solo cuando se arregla la cuenta).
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
    locked_until        = null
  where d.id = p_id;
end $$;

-- Los emails postergados quedan primeros en la cola (son los más viejos): si el lote se armara solo por antigüedad,
-- con 50 emails trabados no saldría ningún push. Se toma parejo de cada canal, el más viejo primero.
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
     where (x.status = 'pending' or (x.status = 'sending' and x.locked_until < now()))
       and x.not_before <= now() and x.attempts < 5
       and x.id in (
         select r.id from (
           select c.id, c.not_before,
                  row_number() over (partition by c.channel order by c.not_before) as turn
             from public.notification_deliveries c
            where (c.status = 'pending' or (c.status = 'sending' and c.locked_until < now()))
              and c.not_before <= now() and c.attempts < 5) r
         order by r.turn, r.not_before
         limit least(greatest(p_limit, 1), 200))
     for update skip locked)
  returning d.*;
$$;

call private.apply_grants();
