-- El vínculo puede cambiar mientras el aviso espera en la cola o entre el reclamo y el envío.
create function public.svc_delivery_allowed(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.notification_deliveries d
    where d.id = p_id and d.status in ('pending', 'sending')
      and case
        when d.gym_member_id is not null then exists (
          select 1 from public.gym_members m
          where m.id = d.gym_member_id and m.gym_id = d.gym_id and m.status = 'active'
            and m.user_id is not distinct from d.user_id)
        when d.template in ('owner_report.v1', 'owner_weekly_summary.v1', 'cash_alert.v1', 'gym_status_changed.v1',
               'courtesy_granted.v1', 'courtesy_ending.v1', 'plan_over_limit.v1', 'trial_ending.v1', 'trial_ended.v1',
               'chain_gym_invite.v1', 'gym_join_request.v1')
          or (d.template = 'support_access.v1' and d.payload ? 'gym_name') then exists (
          select 1 from public.gym_staff s
          where s.gym_id = d.gym_id and s.user_id = d.user_id and s.status = 'active'
            and (s.role = 'owner' or (s.role = 'reception' and d.template = 'gym_join_request.v1')))
        else true
      end
  );
$$;

create function private.cancel_stale_deliveries()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.notification_deliveries d
     set status = 'skipped', locked_until = null,
         payload = case when d.template = 'member_invite.v1' then d.payload - 'path' else d.payload end
   where d.status in ('pending', 'sending') and d.gym_id = old.gym_id
     and case when tg_table_name = 'gym_members' then d.gym_member_id = old.id
              else d.user_id = old.user_id and d.gym_member_id is null end
     and not public.svc_delivery_allowed(d.id);
  return new;
end $$;

create trigger cancel_member_deliveries after update of user_id, status on public.gym_members
  for each row when (new.user_id is distinct from old.user_id or new.status <> old.status)
  execute function private.cancel_stale_deliveries();
create trigger cancel_staff_deliveries after update of role, status on public.gym_staff
  for each row when (new.role <> old.role or new.status <> old.status)
  execute function private.cancel_stale_deliveries();

-- Una respuesta tardía del proveedor no puede reactivar un aviso cancelado.
create or replace function public.svc_complete_delivery(p_id uuid, p_status text, p_provider_message_id text DEFAULT NULL::text, p_error text DEFAULT NULL::text)
returns void language plpgsql security definer set search_path = '' as $$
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
  where d.id = p_id and d.status <> 'skipped';

  update public.notification_deliveries d set payload = d.payload - 'path'
  where d.id = p_id and d.template = 'member_invite.v1' and d.status <> 'pending' and d.payload ? 'path';
end $$;

call private.apply_grants();
