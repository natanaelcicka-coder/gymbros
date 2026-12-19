create function private.member_next_due(p_gym_member_id uuid)
returns date language sql stable security definer set search_path = '' as $$
  select min(b.due_date)
  from public.invoice_balances b
  where b.gym_member_id = p_gym_member_id and b.status in ('open', 'partial')
    and not exists (
      select 1 from public.memberships ms
       where ms.id = b.membership_id
         and ms.cancel_effective_date is not null and b.period_start >= ms.cancel_effective_date);
$$;

create or replace function private.member_access_status(p_gym_member_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_gym       uuid;
  v_today     date;
  v_grace     integer;
  v_soon      integer;
  v_active    boolean;
  v_oldest    date;
  v_imported_at timestamptz;
begin
  select m.gym_id, private.gym_today(m.gym_id), s.grace_days, s.due_soon_days,
         case when m.source = 'import' then m.created_at end
    into v_gym, v_today, v_grace, v_soon, v_imported_at
  from public.gym_members m
  join public.gym_settings s on s.gym_id = m.gym_id
  where m.id = p_gym_member_id;

  if v_gym is null then
    return 'red';
  end if;

  select exists (
    select 1 from public.memberships ms
    where ms.gym_member_id = p_gym_member_id and ms.status = 'active'
      -- Solo el plan creado junto con la ficha en la transacción del CSV usa start_date como «pagado hasta».
      and (ms.start_date <= v_today or ms.created_at = v_imported_at)
      and (ms.cancel_effective_date is null or ms.cancel_effective_date > v_today)
      and not (ms.paused_from is not null and v_today >= ms.paused_from and v_today < ms.paused_until)
  ) into v_active;

  if not v_active then
    return 'red';
  end if;

  v_oldest := private.member_next_due(p_gym_member_id);

  if v_oldest is null then
    return 'green';
  elsif v_oldest + v_grace < v_today then
    return 'red';
  elsif v_oldest <= v_today + v_soon then
    return 'yellow';
  end if;
  return 'green';
end $$;

create or replace function public.checkin_by_qr(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  t         public.checkin_tokens%rowtype;
  v_member  public.gym_members%rowtype;
  v_status  text;
  v_recent  public.checkins%rowtype;
  v_repeat  boolean;
  v_gymname text;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('checkin:' || v_uid, 10, 60);
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then perform private.fail('TOKEN_INVALID'); end if;

  select * into t from public.checkin_tokens where token_sha256 = private.sha256_hex(p_token);
  if not found or t.expires_at < now() then perform private.fail('TOKEN_INVALID'); end if;
  perform private.assert_gym_writable(t.gym_id);

  select * into v_member from public.gym_members
  where gym_id = t.gym_id and user_id = v_uid and status = 'active' for update;
  if not found then perform private.fail('NOT_A_MEMBER'); end if;

  select name into v_gymname from public.gyms where id = t.gym_id;

  -- Doble escaneo en 2 minutos: devuelve el mismo check-in (sin insignias: ya se premiaron)
  select * into v_recent from public.checkins
  where gym_member_id = v_member.id and created_at > now() - interval '2 minutes'
  order by created_at desc limit 1;
  v_repeat := found;
  v_status := private.member_access_status(v_member.id);
  if not v_repeat then
    insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_by)
    values (t.gym_id, t.branch_id, v_member.id, 'qr', v_status, v_uid)
    returning * into v_recent;
  end if;

  -- La misma visita puede tener otro estado si recepción registró el pago entre escaneos.
  return jsonb_build_object('status', v_status, 'gym_name', v_gymname, 'gym_id', t.gym_id,
    'today', private.gym_today(t.gym_id),
    'next_due_date', case when v_status = 'yellow' then private.member_next_due(v_member.id) end,
    'checkin_id', v_recent.id, 'repeated', v_repeat,
    'badges', case when v_repeat then '[]'::jsonb else private.award_badges(v_member.id) end);
end $$;

call private.apply_grants();
