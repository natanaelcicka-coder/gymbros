-- T45 · Dashboard y operación de la Admin (números del negocio y salud de las tareas).
create or replace function public.admin_overview()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;

  select jsonb_build_object(
    'mrr', (
      select coalesce(sum(coalesce(s.price_override, p.monthly_price)), 0)::numeric(12,2)::text
        from public.gym_saas_subscriptions s
        join public.saas_plans p on p.code = s.plan_code
       where s.status in ('active', 'past_due')
    ),
    'gyms_by_status', (
      select coalesce(jsonb_object_agg(t.status, t.n), '{}'::jsonb)
        from (select g.status, count(*)::int n from public.gyms g group by g.status) t
    ),
    'gyms_by_plan', (
      select coalesce(jsonb_object_agg(t.plan_code, t.n), '{}'::jsonb)
        from (select s.plan_code, count(*)::int n from public.gym_saas_subscriptions s group by s.plan_code) t
    ),
    'saas_invoices_overdue', (
      select count(*)::int
        from public.saas_invoice_balances b
        join public.gyms g on g.id = b.gym_id
       where b.status in ('open', 'partial')
         and b.due_date < (now() at time zone g.timezone)::date
    ),
    'gyms_at_limit', (
      select count(*)::int
        from public.gym_saas_subscriptions s
        join public.saas_plans p on p.code = s.plan_code
       where p.max_active_members is not null
         and private.gym_active_member_count(s.gym_id) >= ceil(p.max_active_members * 0.9)
    ),
    'gyms_without_checkins_7d', (
      select count(*)::int from public.gyms g
       where g.status = 'active'
         and not exists (select 1 from public.checkins k
                          where k.gym_id = g.id and k.created_at > now() - interval '7 days')
    ),
    'active_access_grants', (
      select count(*)::int from public.admin_access_grants
       where closed_at is null and expires_at > now()
    ),
    'jobs_with_error_24h', (
      select count(*)::int from public.job_runs
       where ok = false and started_at > now() - interval '24 hours'
    ),
    'failed_deliveries', (
      select count(*)::int from public.notification_deliveries where status = 'failed'
    )
  ) into v_result;

  perform private.audit('admin.overview', null, 'platform', null, null, '{}'::jsonb, 'platform');
  return v_result;
end $$;

create or replace function public.admin_job_runs(p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_limit is null or p_limit not between 1 and 200 then perform private.fail('INVALID_INPUT', 'limit'); end if;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.started_at desc), '[]'::jsonb) into v_items
  from (
    select r.id, r.job, r.started_at, r.finished_at, r.ok, r.processed, r.errors, r.detail
      from public.job_runs r
     order by r.started_at desc
     limit p_limit
  ) t;

  return v_items;
end $$;

create or replace function public.admin_delivery_stats()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;

  select jsonb_build_object(
    'pending', count(*) filter (where status = 'pending'),
    'sending', count(*) filter (where status = 'sending'),
    'sent',    count(*) filter (where status = 'sent'),
    'skipped', count(*) filter (where status = 'skipped'),
    'failed',  count(*) filter (where status = 'failed'),
    'last_attempt_at', max(created_at)
  ) into v_result
  from public.notification_deliveries;

  return v_result;
end $$;

call private.apply_grants();
