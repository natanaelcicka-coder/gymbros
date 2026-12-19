-- Auditoría 3, #15 (16/11/2026): cerrar un gimnasio cambia solo gyms.status y la suscripción queda igual. Por eso
-- un cerrado seguía sumando al ingreso mensual, a "al límite" y "en cortesía", y ocupaba el lugar Gratis del dueño.
-- Ahora esas cuentas saltean los cerrados. Los suspendidos siguen contando: pueden volver y lo que deben sigue.

-- Copia de 20261130000001_cortesia.sql: mrr, gyms_at_limit y gyms_in_courtesy no cuentan los gimnasios cerrados.
create or replace function public.admin_overview()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;

  select jsonb_build_object(
    'mrr', (
      select coalesce(sum(case
               when s.discount_percent is not null and s.discount_until >= (now() at time zone g.timezone)::date
                 then round(coalesce(s.price_override, p.monthly_price) * (100 - s.discount_percent) / 100.0, 2)
               else coalesce(s.price_override, p.monthly_price) end), 0)::numeric(12,2)::text
        from public.gym_saas_subscriptions s
        join public.saas_plans p on p.code = s.plan_code
        join public.gyms g on g.id = s.gym_id
       where s.status in ('active', 'past_due') and g.status <> 'closed'
         and private.gym_courtesy_until(s.gym_id) is null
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
        join public.saas_plans p on p.code = private.gym_plan_code(s.gym_id)
        join public.gyms g on g.id = s.gym_id
       where p.max_active_members is not null and g.status <> 'closed'
         and private.gym_active_member_count(s.gym_id) >= ceil(p.max_active_members * 0.9)
    ),
    'gyms_trialing', (
      select count(*)::int
        from public.gym_saas_subscriptions s
        join public.gyms g on g.id = s.gym_id
       where g.status = 'active' and s.status = 'trialing'
    ),
    -- Mismo filtro que mrr: el contador explica toda la baja del ingreso mensual, también la de un suspendido.
    'gyms_in_courtesy', (
      select count(*)::int
        from public.gym_saas_subscriptions s
        join public.gyms g on g.id = s.gym_id
       where s.status in ('active', 'past_due') and g.status <> 'closed'
         and private.gym_courtesy_until(s.gym_id) is not null
    ),
    'gyms_read_only_over_limit', (
      select count(*)::int
        from public.gym_saas_subscriptions s
       where s.over_limit_since is not null and private.gym_write_block(s.gym_id) = 'over_limit'
    ),
    'gyms_in_over_limit_grace', (
      select count(*)::int
        from public.gym_saas_subscriptions s
        join public.gyms g on g.id = s.gym_id
       where g.status = 'active' and s.over_limit_since is not null
         and (now() at time zone g.timezone)::date < s.over_limit_since + 7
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

-- Copia de 20261122000001_promos_y_fin_de_prueba.sql: un gimnasio cerrado ya no ocupa el lugar Gratis del dueño.
create or replace function private.free_slot_taken(p_owner uuid, p_except_gym uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.gyms g join public.gym_saas_subscriptions s on s.gym_id = g.id
     where g.created_by = p_owner and g.id is distinct from p_except_gym and g.status <> 'closed'
       and (s.plan_code = 'free' or s.status = 'trialing') and s.status <> 'cancelled'
  );
$$;

call private.apply_grants();
