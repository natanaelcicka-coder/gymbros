-- T38 · Reportes y exportaciones (solo el dueño). La plata la suma Postgres y viaja como texto.
create or replace function public.report_summary(p_gym_id uuid, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_tz    text;
  v_today date;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  if p_from is null or p_to is null then perform private.fail('INVALID_INPUT', 'range'); end if;
  if p_to < p_from or (p_to - p_from) > 366 then perform private.fail('INVALID_INPUT', 'range'); end if;

  select g.timezone into v_tz from public.gyms g where g.id = p_gym_id;
  v_today := private.gym_today(p_gym_id);

  return jsonb_build_object(
    'collected', (
      select coalesce(sum(p.amount), 0)::numeric(12,2)::text
        from public.payments p
       where p.gym_id = p_gym_id
         and not exists (select 1 from public.payment_voids v where v.payment_id = p.id)
         and (p.paid_at at time zone v_tz)::date between p_from and p_to
    ),
    'collected_by_method', (
      select coalesce(jsonb_object_agg(m.method, m.total), '{}'::jsonb)
        from (
          select p.method, sum(p.amount)::numeric(12,2)::text as total
            from public.payments p
           where p.gym_id = p_gym_id
             and not exists (select 1 from public.payment_voids v where v.payment_id = p.id)
             and (p.paid_at at time zone v_tz)::date between p_from and p_to
           group by p.method
        ) m
    ),
    'invoiced', (
      select coalesce(sum(b.amount + b.adjustments), 0)::numeric(12,2)::text
        from public.invoice_balances b
       where b.gym_id = p_gym_id
         and b.status <> 'void'
         and b.period_start between p_from and p_to
    ),
    'pending_total', (
      select coalesce(sum(b.balance), 0)::numeric(12,2)::text
        from public.invoice_balances b
       where b.gym_id = p_gym_id and b.status in ('open', 'partial')
    ),
    'overdue_total', (
      select coalesce(sum(b.balance), 0)::numeric(12,2)::text
        from public.invoice_balances b
       where b.gym_id = p_gym_id and b.status in ('open', 'partial') and b.due_date < v_today
    ),
    'overdue_members', (
      select count(distinct b.gym_member_id)::int
        from public.invoice_balances b
        join public.gym_members m on m.id = b.gym_member_id
       where b.gym_id = p_gym_id and b.status in ('open', 'partial')
         and b.due_date < v_today and m.status = 'active'
    ),
    'new_members', (
      select count(*)::int
        from public.gym_members m
       where m.gym_id = p_gym_id
         and (m.created_at at time zone v_tz)::date between p_from and p_to
    ),
    'ended_memberships', (
      select count(*)::int
        from public.memberships ms
       where ms.gym_id = p_gym_id and ms.status = 'ended' and ms.ended_at is not null
         and (ms.ended_at at time zone v_tz)::date between p_from and p_to
    ),
    'checkins', (
      select count(*)::int
        from public.checkins k
       where k.gym_id = p_gym_id
         and (k.created_at at time zone v_tz)::date between p_from and p_to
    ),
    'active_members', private.gym_active_member_count(p_gym_id)
  );
end $$;

-- Exportaciones: devuelven los contactos CIFRADOS; el servidor descifra y arma el CSV.
-- Tope de 10 por día y por persona: son datos personales (AGENTS.md §2.6).
create or replace function public.export_members(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.rate_limit('export_members:' || (select auth.uid()), 10, 86400);

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.display_name), '[]'::jsonb)
    into v_items
    from (
      select m.display_name,
             m.phone_encrypted,
             m.email_encrypted,
             m.status,
             (m.created_at at time zone g.timezone)::date as joined_on,
             (select pl.name
                from public.memberships ms
                join public.gym_plans pl on pl.id = ms.plan_id
               where ms.gym_id = m.gym_id and ms.gym_member_id = m.id and ms.status = 'active'
               order by ms.start_date desc
               limit 1) as plan_name,
             (select coalesce(sum(b.balance), 0)::numeric(12,2)::text
                from public.invoice_balances b
               where b.gym_id = m.gym_id and b.gym_member_id = m.id and b.status in ('open', 'partial')) as balance_due,
             (select max(k.created_at) from public.checkins k
               where k.gym_id = m.gym_id and k.gym_member_id = m.id) as last_checkin_at
        from public.gym_members m
        join public.gyms g on g.id = m.gym_id
       where m.gym_id = p_gym_id
    ) t;

  perform private.audit('export.members', p_gym_id, 'gym', null);
  return v_items;
end $$;

create or replace function public.export_payments(p_gym_id uuid, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_tz    text;
  v_items jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  if p_from is null or p_to is null then perform private.fail('INVALID_INPUT', 'range'); end if;
  if p_to < p_from or (p_to - p_from) > 366 then perform private.fail('INVALID_INPUT', 'range'); end if;
  perform private.rate_limit('export_payments:' || (select auth.uid()), 10, 86400);

  select g.timezone into v_tz from public.gyms g where g.id = p_gym_id;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.paid_at), '[]'::jsonb)
    into v_items
    from (
      select p.paid_at,
             m.display_name,
             p.amount::text as amount,
             p.method,
             p.reference
        from public.payments p
        join public.gym_members m on m.id = p.gym_member_id
       where p.gym_id = p_gym_id
         and not exists (select 1 from public.payment_voids v where v.payment_id = p.id)
         and (p.paid_at at time zone v_tz)::date between p_from and p_to
    ) t;

  perform private.audit('export.payments', p_gym_id, 'gym', null, null,
                        jsonb_build_object('from', p_from, 'to', p_to));
  return v_items;
end $$;

call private.apply_grants();
