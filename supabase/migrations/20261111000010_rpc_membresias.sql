-- T31 · Membresías: pausa, reanudar y baja. La emisión de cuotas ya existe en 0007.

create or replace function public.pause_membership(
  p_gym_id uuid, p_membership_id uuid, p_from date, p_until date
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_from is null or p_from < v_today then perform private.fail('INVALID_INPUT', 'from'); end if;
  if p_until is null or p_until <= p_from then perform private.fail('INVALID_INPUT', 'until'); end if;
  if p_until - p_from > 180 then perform private.fail('INVALID_INPUT', 'too_long'); end if;
  -- Una pausa ya empezada no se pisa: se reanuda primero.
  if v_ms.paused_from is not null and v_ms.paused_from <= v_today then
    perform private.fail('ALREADY_EXISTS', 'pause');
  end if;

  update public.memberships
     set paused_from = p_from, paused_until = p_until
   where id = p_membership_id;

  perform private.audit('membership.pause', p_gym_id, 'membership', p_membership_id);
end $$;

create or replace function public.clear_membership_pause(p_gym_id uuid, p_membership_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  update public.memberships
     set paused_from = null, paused_until = null
   where id = p_membership_id and gym_id = p_gym_id and status = 'active';
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('membership.pause_clear', p_gym_id, 'membership', p_membership_id);
end $$;

create or replace function public.cancel_membership(
  p_gym_id uuid, p_membership_id uuid, p_effective_date date, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
  v_name  text;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_effective_date is null or p_effective_date < greatest(v_today, v_ms.start_date) then
    perform private.fail('INVALID_INPUT', 'effective_date');
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 300 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  -- Las cuotas ya emitidas no se borran: la baja solo corta la emisión futura.
  update public.memberships
     set cancel_effective_date = p_effective_date,
         cancel_reason = btrim(p_reason),
         cancelled_by = (select auth.uid()),
         status = case when p_effective_date <= v_today then 'ended' else status end,
         ended_at = case when p_effective_date <= v_today then now() else ended_at end
   where id = p_membership_id;

  select p.name into v_name from public.gym_plans p where p.id = v_ms.plan_id;
  perform private.notify_member(
    p_gym_id, v_ms.gym_member_id, 'membership_cancelled.v1',
    jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = p_gym_id),
                       'plan_name', v_name, 'effective_date', p_effective_date),
    'membership_cancel:' || p_membership_id);

  perform private.audit('membership.cancel', p_gym_id, 'membership', p_membership_id, btrim(p_reason));
end $$;

call private.apply_grants();
