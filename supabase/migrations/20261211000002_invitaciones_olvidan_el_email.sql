-- Seguridad: gym_staff_invites y chain_staff_invites guardan sha256(email) sin clave, y con una lista de emails
-- se revierte. Hace falta solo mientras la invitación está vigente (se compara contra auth.users.email dentro de
-- Postgres, por eso no es el HMAC de @gymbros/crypto). Aceptada, revocada o vencida, se reemplaza por un valor
-- que no sale del email: sha256('olvidado:' || id). Es fijo por fila, así la limpieza no la reescribe cada día.

create or replace function private.forgotten_email_sha256(p_id uuid)
returns text language sql immutable set search_path = '' as $$
  select private.sha256_hex('olvidado:' || p_id::text);
$$;

-- Al aceptar o revocar (todas las RPC que lo hacen, las de hoy y las que vengan).
create or replace function private.forget_invite_email()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.accepted_at is not null or new.revoked_at is not null then
    new.email_sha256 := private.forgotten_email_sha256(new.id);
  end if;
  return new;
end $$;

create trigger gym_staff_invites_forget_email before update on public.gym_staff_invites
  for each row execute function private.forget_invite_email();
create trigger chain_staff_invites_forget_email before update on public.chain_staff_invites
  for each row execute function private.forget_invite_email();

-- Las vencidas no se tocan al vencer: las olvida la limpieza diaria. Copia de 20261208000012 más eso.
create or replace function private.job_cleanup()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run bigint := private.job_start('cleanup');
begin
  delete from public.checkin_tokens where expires_at < now() - interval '1 day';
  delete from public.rate_limits where window_start < now() - interval '2 days';
  -- Los pendientes y los que se están enviando quedan: todavía están en la cola.
  delete from public.notification_deliveries where status in ('sent', 'skipped', 'failed') and created_at < now() - interval '180 days';
  delete from public.notifications where created_at < now() - interval '180 days';
  update public.gym_staff_invites set email_sha256 = private.forgotten_email_sha256(id)
   where expires_at < now() and email_sha256 <> private.forgotten_email_sha256(id);
  update public.chain_staff_invites set email_sha256 = private.forgotten_email_sha256(id)
   where expires_at < now() and email_sha256 <> private.forgotten_email_sha256(id);
  perform private.job_finish(v_run, 0, 0);
end $$;

-- Las que ya estaban aceptadas, revocadas o vencidas antes de esta migración.
update public.gym_staff_invites set email_sha256 = private.forgotten_email_sha256(id)
 where accepted_at is not null or revoked_at is not null or expires_at < now();
update public.chain_staff_invites set email_sha256 = private.forgotten_email_sha256(id)
 where accepted_at is not null or revoked_at is not null or expires_at < now();

call private.apply_grants();
