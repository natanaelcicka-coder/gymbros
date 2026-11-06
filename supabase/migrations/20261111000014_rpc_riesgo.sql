-- T37 · Morosos y socios en riesgo: las dos listas con las que el gimnasio actúa.
-- Los montos salen de Postgres como texto (AGENTS.md §3): en JS no se hace plata.
create or replace function public.list_debtors(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date;
  v_total numeric(12,2);
  v_count integer;
  v_items jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  v_today := private.gym_today(p_gym_id);

  with overdue as (
    select m.id,
           m.display_name,
           m.phone_hint,
           (m.user_id is not null) as linked,
           sum(b.balance)::numeric(12,2) as overdue_total,
           min(b.due_date)                 as oldest_due_date
      from public.invoice_balances b
      join public.gym_members m on m.id = b.gym_member_id and m.gym_id = b.gym_id
     where b.gym_id = p_gym_id
       and b.status in ('open', 'partial')
       and b.due_date < v_today
       and m.status = 'active'
     group by m.id, m.display_name, m.phone_hint, m.user_id
  )
  select coalesce(sum(overdue_total), 0)::numeric(12,2),
         count(*)::int,
         coalesce(
           jsonb_agg(
             jsonb_build_object(
               'gym_member_id', id,
               'display_name', display_name,
               'phone_hint', phone_hint,
               'linked', linked,
               'overdue_total', overdue_total::text,
               'oldest_due_date', oldest_due_date,
               'days_overdue', v_today - oldest_due_date
             )
             order by (v_today - oldest_due_date) desc, display_name
           ),
           '[]'::jsonb
         )
    into v_total, v_count, v_items
    from overdue;

  -- El total va en la base para que la pantalla no sume plata en JS.
  return jsonb_build_object('overdue_total', v_total::text, 'members', v_count, 'items', v_items);
end $$;

-- Socios con membresía activa que no vienen hace N días. Sin p_days, usa el ajuste del gimnasio.
create or replace function public.list_at_risk(p_gym_id uuid, p_days integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_days integer;
  v_items jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);

  v_days := coalesce(
    p_days,
    (select s.inactivity_alert_days from public.gym_settings s where s.gym_id = p_gym_id),
    10
  );
  if v_days not between 1 and 365 then perform private.fail('INVALID_INPUT', 'days'); end if;

  select coalesce(
           jsonb_agg(
             row_to_json(t)::jsonb
             order by t.last_checkin_at nulls first, t.display_name
           ),
           '[]'::jsonb
         )
    into v_items
    from (
      select m.id as gym_member_id,
             m.display_name,
             m.phone_hint,
             (m.user_id is not null) as linked,
             (select pl.name
                from public.memberships ms
                join public.gym_plans pl on pl.id = ms.plan_id
               where ms.gym_id = m.gym_id and ms.gym_member_id = m.id and ms.status = 'active'
               order by ms.start_date desc
               limit 1) as plan_name,
             (select max(k.created_at) from public.checkins k
               where k.gym_id = m.gym_id and k.gym_member_id = m.id) as last_checkin_at
        from public.gym_members m
       where m.gym_id = p_gym_id
         and m.status = 'active'
         and exists (
           select 1 from public.memberships ms
            where ms.gym_id = m.gym_id and ms.gym_member_id = m.id and ms.status = 'active'
         )
         and not exists (
           select 1 from public.checkins k
            where k.gym_id = m.gym_id and k.gym_member_id = m.id
              and k.created_at >= now() - make_interval(days => v_days)
         )
    ) t;

  return v_items;
end $$;

call private.apply_grants();
