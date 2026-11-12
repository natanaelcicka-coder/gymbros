-- Plan de mejoras (docs/auditorias/PLAN-DE-MEJORAS.md): P1-03, P2-13, P2-12 parte 1, P2-08 parte 1
-- y la ficha ampliada del gimnasio en la Admin (solo datos del gimnasio y conteos).

-- ---------------------------------------------------------------------------
-- P1-03 · La deuda de la ficha la suma Postgres, sin el tope de 24 cuotas.
-- ---------------------------------------------------------------------------
create or replace function public.get_gym_member(p_gym_id uuid, p_member_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_trainer boolean;
  v_is_owner   boolean;
  v_today      date;
  v_member     public.gym_members%rowtype;
  v_result     jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);
  v_is_owner := private.has_gym_role(p_gym_id, array['owner']);
  v_is_trainer := not private.has_gym_role(p_gym_id, array['owner', 'reception']);
  v_today := private.gym_today(p_gym_id);

  select * into v_member from public.gym_members m where m.id = p_member_id and m.gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND'); end if;

  v_result := jsonb_build_object(
    'gym_member_id', v_member.id,
    'display_name', v_member.display_name,
    'status', v_member.status,
    'source', v_member.source,
    'linked', v_member.user_id is not null,
    'phone_hint', v_member.phone_hint,
    'email_hint', v_member.email_hint,
    'access_status', private.member_access_status(v_member.id),
    'medical_valid', exists (
      select 1 from public.medical_clearances c
       where c.gym_id = p_gym_id and c.gym_member_id = v_member.id and c.expires_on >= v_today
    ),
    'checkins', coalesce((
      select jsonb_agg(jsonb_build_object('created_at', k.created_at, 'method', k.method,
                                          'access_status', k.access_status) order by k.created_at desc)
      from (select * from public.checkins k
             where k.gym_id = p_gym_id and k.gym_member_id = v_member.id
             order by k.created_at desc limit 30) k
    ), '[]'::jsonb)
  );

  -- El entrenador solo ve nombre, estado, apto y check-ins (03 §5.3).
  if v_is_trainer then
    return v_result || jsonb_build_object('viewer_role', 'trainer');
  end if;

  v_result := v_result || jsonb_build_object(
    'viewer_role', case when v_is_owner then 'owner' else 'reception' end,
    'credit', coalesce((select c.credit from public.member_credits c
                         where c.gym_id = p_gym_id and c.gym_member_id = v_member.id), 0),
    -- Mismo criterio que search_gym_members; como texto para que no pase por un float en JS.
    'balance_due', (
      select coalesce(sum(b.balance), 0)::numeric(12,2)::text
        from public.invoice_balances b
       where b.gym_id = p_gym_id and b.gym_member_id = v_member.id and b.status in ('open', 'partial')
    ),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
               'membership_id', ms.id, 'plan_id', ms.plan_id, 'plan_name', pl.name,
               'status', ms.status, 'start_date', ms.start_date,
               'cancel_effective_date', ms.cancel_effective_date,
               'paused_from', ms.paused_from, 'paused_until', ms.paused_until) order by ms.start_date desc)
      from public.memberships ms join public.gym_plans pl on pl.id = ms.plan_id
      where ms.gym_id = p_gym_id and ms.gym_member_id = v_member.id
    ), '[]'::jsonb),
    'invoices', coalesce((
      select jsonb_agg(row_to_json(i)::jsonb order by i.due_date desc)
      from (
        select b.invoice_id, b.membership_id, b.period_start, b.period_end, b.due_date,
               b.amount, b.adjustments, b.paid, b.balance, b.status
          from public.invoice_balances b
         where b.gym_id = p_gym_id and b.gym_member_id = v_member.id
         order by b.due_date desc limit 24
      ) i
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(row_to_json(p)::jsonb order by p.paid_at desc)
      from (
        select pay.id, pay.amount, pay.method, pay.paid_at, pay.reference,
               exists (select 1 from public.payment_voids v where v.payment_id = pay.id) as voided
          from public.payments pay
         where pay.gym_id = p_gym_id and pay.gym_member_id = v_member.id
         order by pay.paid_at desc limit 50
      ) p
    ), '[]'::jsonb)
  );

  -- El vencimiento del apto es dato de salud: solo el dueño.
  if v_is_owner then
    v_result := v_result || jsonb_build_object(
      'medical_expires_on', (select max(c.expires_on) from public.medical_clearances c
                              where c.gym_id = p_gym_id and c.gym_member_id = v_member.id)
    );
  end if;

  perform private.audit('member.view', p_gym_id, 'gym_member', v_member.id);
  return v_result;
end $$;

-- ---------------------------------------------------------------------------
-- P2-13 · Push: solo servicios de push reales (el worker hace un POST a esa URL: SSRF).
-- La lista es la misma del Zod de apps/app/src/server/actions/profile.ts.
-- ---------------------------------------------------------------------------
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_endpoint is null or char_length(p_endpoint) > 1000
     or p_endpoint !~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)/' then
    perform private.fail('INVALID_INPUT', 'endpoint');
  end if;
  if p_p256dh is null or char_length(p_p256dh) not between 20 and 200 then
    perform private.fail('INVALID_INPUT', 'p256dh');
  end if;
  if p_auth is null or char_length(p_auth) not between 8 and 100 then
    perform private.fail('INVALID_INPUT', 'auth');
  end if;

  -- El mismo endpoint puede cambiar de dueño (otra persona en el mismo celular).
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_secret)
  values (v_uid, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth_secret = excluded.auth_secret;
end $$;

-- Las suscripciones viejas con un host fuera de la lista se borran: el navegador se vuelve a suscribir.
delete from public.push_subscriptions
 where endpoint !~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)/';

-- ---------------------------------------------------------------------------
-- P2-12 parte 1 · Avisos zombis: 'sending' con los 5 intentos gastados y el lock vencido.
-- ---------------------------------------------------------------------------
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
     where (x.status = 'pending' or (x.status = 'sending' and x.locked_until < now()))
       and x.not_before <= now() and x.attempts < 5
     order by x.not_before
     limit least(greatest(p_limit, 1), 200)
     for update skip locked)
  returning d.*;
$$;

-- ---------------------------------------------------------------------------
-- P2-08 parte 1 · Una factura SaaS anulada no bloquea volver a emitir el período.
-- ---------------------------------------------------------------------------
alter table public.saas_invoices drop constraint saas_invoices_gym_id_period_start_key;
create unique index saas_invoices_one_live_per_period
  on public.saas_invoices (gym_id, period_start) where voided_at is null;

create or replace function public.admin_issue_saas_invoice(
  p_gym_id uuid, p_period_start date, p_period_end date, p_due_date date, p_amount numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amount numeric(12,2);
  v_currency text;
  v_id uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_period_start is null or p_period_end is null or p_due_date is null then
    perform private.fail('INVALID_INPUT', 'dates');
  end if;
  if p_period_end <= p_period_start or (p_period_end - p_period_start) > 366 then
    perform private.fail('INVALID_INPUT', 'period');
  end if;

  select coalesce(s.price_override, sp.monthly_price), g.currency
    into v_amount, v_currency
    from public.gym_saas_subscriptions s
    join public.saas_plans sp on sp.code = s.plan_code
    join public.gyms g on g.id = s.gym_id
   where s.gym_id = p_gym_id;
  if v_amount is null then perform private.fail('NOT_FOUND', 'gym'); end if;

  if p_amount is not null then
    if p_amount < 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;
    v_amount := p_amount;
  end if;

  if exists (select 1 from public.saas_invoices
              where gym_id = p_gym_id and period_start = p_period_start and voided_at is null) then
    perform private.fail('ALREADY_EXISTS');
  end if;

  insert into public.saas_invoices (gym_id, plan_code, period_start, period_end, due_date, amount, currency, issued_by)
  select p_gym_id, s.plan_code, p_period_start, p_period_end, p_due_date, v_amount, v_currency, (select auth.uid())
    from public.gym_saas_subscriptions s where s.gym_id = p_gym_id
  returning id into v_id;

  perform private.audit('admin.saas_invoice', p_gym_id, 'saas_invoice', v_id, null,
                        jsonb_build_object('amount', v_amount), 'platform');
  return jsonb_build_object('invoice_id', v_id);
end $$;

-- ---------------------------------------------------------------------------
-- Ficha del gimnasio en la Admin: más datos del gimnasio y conteos.
-- Nunca precios del gimnasio, plata de socios ni datos personales (AGENTS.md §2.7).
-- ---------------------------------------------------------------------------
create or replace function public.admin_gym_detail(p_gym_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_gym_id is null then perform private.fail('INVALID_INPUT', 'gym_id'); end if;

  select jsonb_build_object(
    'gym_id', g.id,
    'name', g.name,
    'slug', g.slug,
    'status', g.status,
    'timezone', g.timezone,
    'created_at', g.created_at,
    'plan_code', s.plan_code,
    'plan_name', p.name,
    'subscription_status', s.status,
    'trial_ends_on', s.trial_ends_on,
    'current_period_end', s.current_period_end,
    'price_override', s.price_override,
    'monthly_price', p.monthly_price,
    'active_members', (
      select count(distinct m.id) from public.gym_members m
      join public.memberships ms on ms.gym_member_id = m.id and ms.status = 'active'
      where m.gym_id = g.id and m.status = 'active'
    ),
    'max_active_members', p.max_active_members,
    'staff_count', (select count(*) from public.gym_staff st where st.gym_id = g.id and st.status = 'active'),
    'branch_count', (select count(*) from public.gym_branches b where b.gym_id = g.id and b.active),
    'invoices', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.invoice_id, 'period_start', i.period_start, 'period_end', i.period_end,
               'amount', i.amount, 'paid', i.paid, 'balance', i.balance,
               'status', i.status, 'due_date', i.due_date, 'arca_cae', i.arca_cae) order by i.period_start desc)
      from (select * from public.saas_invoice_balances b where b.gym_id = g.id order by b.period_start desc limit 12) i
    ), '[]'::jsonb)
  ) || jsonb_build_object(
    -- Perfil público del gimnasio (el @usuario es 'slug', que ya está arriba).
    'city', g.city,
    'currency', g.currency,
    'listed', g.listed,
    'join_from_search', g.join_from_search,
    'has_logo', g.logo_path is not null,
    'member_records_active', (select count(*) from public.gym_members m where m.gym_id = g.id and m.status = 'active'),
    'member_records_archived', (select count(*) from public.gym_members m where m.gym_id = g.id and m.status = 'archived'),
    'members_linked', (select count(*) from public.gym_members m
                        where m.gym_id = g.id and m.status = 'active' and m.user_id is not null),
    'members_new_30d', (select count(*) from public.gym_members m
                         where m.gym_id = g.id and m.created_at >= now() - interval '30 days'),
    'checkins_7d', (select count(*) from public.checkins k
                     where k.gym_id = g.id and k.created_at >= now() - interval '7 days'),
    'checkins_30d', (select count(*) from public.checkins k
                      where k.gym_id = g.id and k.created_at >= now() - interval '30 days'),
    'last_checkin_at', (select max(k.created_at) from public.checkins k where k.gym_id = g.id),
    'join_requests_pending', (select count(*) from public.gym_join_requests r
                               where r.gym_id = g.id and r.status = 'pending'),
    -- Solo la cantidad de planes: los precios del gimnasio no se leen.
    'active_plans', (select count(*) from public.gym_plans pl where pl.gym_id = g.id and pl.active),
    'staff_by_role', jsonb_build_object(
      'owner', (select count(*) from public.gym_staff st where st.gym_id = g.id and st.status = 'active' and st.role = 'owner'),
      'reception', (select count(*) from public.gym_staff st where st.gym_id = g.id and st.status = 'active' and st.role = 'reception'),
      'trainer', (select count(*) from public.gym_staff st where st.gym_id = g.id and st.status = 'active' and st.role = 'trainer')
    ),
    -- Última acción de alguien del gimnasio: la plataforma (esta misma consulta) y las tareas no cuentan.
    'last_activity_at', (select max(a.occurred_at) from public.audit_logs a
                          where a.gym_id = g.id and a.actor_kind = 'user')
  ) into v_result
  from public.gyms g
  join public.gym_saas_subscriptions s on s.gym_id = g.id
  join public.saas_plans p on p.code = s.plan_code
  where g.id = p_gym_id;

  if v_result is null then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('admin.gym_detail', p_gym_id, 'gym', p_gym_id, null, '{}'::jsonb, 'platform');
  return v_result;
end $$;

call private.apply_grants();
