-- P2 · Acceso anticipado y votos: la Admin marca gimnasios en el grupo beta, una función en beta la ven
-- solo los Max de ese grupo, y los gimnasios Max votan qué se construye (3 votos por trimestre).
-- Bajar de plan no borra nada: early_access queda guardado pero deja de valer fuera de Max.

-- 1. Columnas nuevas.
alter table public.saas_features add column beta boolean not null default false;
alter table public.gym_saas_subscriptions add column early_access boolean not null default false;

-- 2. Catálogo y planes (local: lo mismo en seed.sql, que corre después).
insert into public.saas_features (code, label, sort_order) values
  ('early_access', 'Acceso anticipado a las novedades', 70),
  ('roadmap_votes', 'Votar qué construimos después', 80);
insert into public.saas_plan_features (plan_code, feature, enabled)
select p.code, f.feature, p.code = 'max'
  from public.saas_plans p
 cross join (values ('early_access'), ('roadmap_votes')) f(feature)
on conflict (plan_code, feature) do update set enabled = excluded.enabled;

-- 3. Copia de 20261110000005: solo suma el caso beta (la tienen los gimnasios del grupo con early_access
-- en su plan). Un código fuera del catálogo da false.
create or replace function private.gym_has_feature(p_gym_id uuid, p_feature text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when c.beta
             then s.early_access and coalesce((select f2.enabled from public.saas_plan_features f2
                                               where f2.plan_code = s.plan_code and f2.feature = 'early_access'), false)
             else coalesce(f.enabled, false) end
      from public.gym_saas_subscriptions s
      join public.saas_features c on c.code = p_feature
      left join public.saas_plan_features f on f.plan_code = s.plan_code and f.feature = p_feature
     where s.gym_id = p_gym_id), false);
$$;

-- 4. Copia de 20261123000002: solo suma features.<code>.beta y early_access (el valor efectivo).
create or replace function public.my_gym_plan(p_gym_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_plan  public.saas_plans%rowtype;
  v_early boolean;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);

  select p.* into v_plan
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = s.plan_code
   where s.gym_id = p_gym_id;
  select s.early_access and private.gym_has_feature(p_gym_id, 'early_access') into v_early
    from public.gym_saas_subscriptions s where s.gym_id = p_gym_id;

  return jsonb_build_object(
    'plan_code', v_plan.code,
    'plan_name', v_plan.name,
    'early_access', coalesce(v_early, false),
    'features', coalesce((
      select jsonb_object_agg(f.code, jsonb_build_object(
               'enabled', private.gym_has_feature(p_gym_id, f.code),
               'label', f.label,
               'beta', f.beta,
               'min_plan', (select p.name from public.saas_plans p
                              join public.saas_plan_features pf on pf.plan_code = p.code
                             where pf.feature = f.code and pf.enabled and p.active
                             order by p.sort_order limit 1)))
        from public.saas_features f), '{}'::jsonb),
    'limits', jsonb_build_object(
      'members', jsonb_build_object('used', private.gym_active_member_count(p_gym_id),
                                    'max', v_plan.max_active_members),
      -- Mismo conteo que invite_staff: staff activo + invitaciones vigentes.
      'staff', jsonb_build_object(
        'used', (select count(*) from public.gym_staff s where s.gym_id = p_gym_id and s.status = 'active')
              + (select count(*) from public.gym_staff_invites i
                  where i.gym_id = p_gym_id and i.accepted_at is null and i.revoked_at is null
                    and i.expires_at > now()),
        'max', v_plan.max_staff),
      'branches', jsonb_build_object(
        'used', (select count(*) from public.gym_branches b where b.gym_id = p_gym_id and b.active),
        'max', v_plan.max_branches),
      'csv_exports_today', jsonb_build_object('used', private.gym_exports_today(p_gym_id),
                                              'max', v_plan.max_csv_exports_per_day)));
end $$;

-- 5. Votos. Las opciones las carga la Admin; cada gimnasio ve solo sus votos (RLS).
create table public.roadmap_options (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(btrim(title)) between 3 and 80),
  description text check (char_length(description) <= 240),
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_by  uuid not null references auth.users (id),
  created_at  timestamptz not null default now()
);
create table public.roadmap_votes (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms (id) on delete restrict,
  option_id  uuid not null references public.roadmap_options (id),
  quarter    text not null check (quarter ~ '^[0-9]{4}-Q[1-4]$'),
  voted_by   uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (gym_id, option_id, quarter)
);
create index roadmap_votes_quarter on public.roadmap_votes (quarter, option_id);
alter table public.roadmap_options enable row level security;
alter table public.roadmap_votes   enable row level security;
create policy roadmap_options_select on public.roadmap_options for select to authenticated using (active);
create policy roadmap_votes_select on public.roadmap_votes for select to authenticated
  using (private.has_gym_role(gym_id, array['owner']));

-- 6. Un voto por opción y 3 por trimestre (del gimnasio). No se retiran. Devuelve los que le quedan.
create or replace function public.cast_roadmap_vote(p_gym_id uuid, p_option_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_q    text;
  v_used integer;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_feature(p_gym_id, 'roadmap_votes');
  perform private.assert_gym_not_suspended(p_gym_id);
  if p_option_id is null
     or not exists (select 1 from public.roadmap_options o where o.id = p_option_id and o.active) then
    perform private.fail('NOT_FOUND');
  end if;

  -- Serializa los votos del gimnasio: dos clics a la vez no pasan los dos el conteo.
  perform 1 from public.gyms where id = p_gym_id for update;
  v_q := to_char(private.gym_today(p_gym_id), 'YYYY"-Q"Q');

  if exists (select 1 from public.roadmap_votes v
              where v.gym_id = p_gym_id and v.option_id = p_option_id and v.quarter = v_q) then
    perform private.fail('ALREADY_VOTED');
  end if;
  select count(*) into v_used from public.roadmap_votes v where v.gym_id = p_gym_id and v.quarter = v_q;
  if v_used >= 3 then perform private.fail('VOTES_EXHAUSTED'); end if;

  insert into public.roadmap_votes (gym_id, option_id, quarter, voted_by)
  values (p_gym_id, p_option_id, v_q, (select auth.uid()));
  perform private.audit('roadmap.vote', p_gym_id, 'roadmap_option', p_option_id, null,
                        jsonb_build_object('quarter', v_q));
  return 2 - v_used;
end $$;

-- 7. Admin. assert_platform_role ya exige aal2.
-- Plantilla: admin_set_gym_status (20261110000007).
create or replace function public.admin_set_early_access(p_gym_id uuid, p_enabled boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_from boolean;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  if p_enabled is null then perform private.fail('INVALID_INPUT', 'enabled'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  select s.early_access into v_from from public.gym_saas_subscriptions s where s.gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_from = p_enabled then return; end if;

  update public.gym_saas_subscriptions set early_access = p_enabled where gym_id = p_gym_id;
  perform private.audit('admin.early_access', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('enabled', p_enabled), 'platform');
end $$;

-- Apagar el beta abre la función a todos los planes que la tienen, sin código.
create or replace function public.admin_set_feature_beta(p_feature text, p_beta boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin']);
  if p_beta is null then perform private.fail('INVALID_INPUT', 'beta'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  update public.saas_features set beta = p_beta where code = p_feature;
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('admin.feature_beta', null, 'saas_feature', null, btrim(p_reason),
                        jsonb_build_object('feature', p_feature, 'beta', p_beta), 'platform');
end $$;

-- Crea (p_id null) o edita una opción. Hasta 8 activas.
create or replace function public.admin_save_roadmap_option(
  p_id uuid, p_title text, p_description text, p_active boolean, p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_title text := btrim(p_title);
  v_desc  text := nullif(btrim(p_description), '');
begin
  perform private.assert_platform_role(array['superadmin']);
  if v_title is null or char_length(v_title) not between 3 and 80 then perform private.fail('INVALID_INPUT', 'title'); end if;
  if char_length(v_desc) > 240 then perform private.fail('INVALID_INPUT', 'description'); end if;
  if p_active is null then perform private.fail('INVALID_INPUT', 'active'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  -- Dos altas a la vez pasarían el conteo las dos (quedarían 9): una por vez.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('roadmap_options'));

  if p_id is null then
    insert into public.roadmap_options (title, description, active, sort_order, created_by)
    values (v_title, v_desc, p_active,
            (select coalesce(max(o.sort_order), 0) + 1 from public.roadmap_options o), (select auth.uid()))
    returning id into v_id;
  else
    update public.roadmap_options o
       set title = v_title, description = v_desc, active = p_active
     where o.id = p_id
    returning o.id into v_id;
    if v_id is null then perform private.fail('NOT_FOUND'); end if;
  end if;

  if (select count(*) from public.roadmap_options o where o.active) > 8 then
    perform private.fail('ROADMAP_FULL');
  end if;

  perform private.audit('admin.roadmap_option', null, 'roadmap_option', v_id, btrim(p_reason),
                        jsonb_build_object('created', p_id is null, 'active', p_active), 'platform');
  return v_id;
end $$;

-- Solo conteos por opción: nunca qué gimnasio votó qué. p_quarter null = el trimestre actual (Buenos Aires).
create or replace function public.admin_roadmap_results(p_quarter text default null)
returns table (option_id uuid, title text, description text, active boolean, sort_order integer, votes integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_q text;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  if p_quarter is not null and p_quarter !~ '^[0-9]{4}-Q[1-4]$' then
    perform private.fail('INVALID_INPUT', 'quarter');
  end if;
  v_q := coalesce(p_quarter,
                  to_char((now() at time zone 'America/Argentina/Buenos_Aires')::date, 'YYYY"-Q"Q'));

  return query
    select o.id, o.title, o.description, o.active, o.sort_order,
           (select count(*)::integer from public.roadmap_votes v where v.option_id = o.id and v.quarter = v_q)
      from public.roadmap_options o
     order by o.active desc, o.sort_order, o.created_at;
end $$;

-- Copia de 20261122000001: solo suma early_access (grupo beta) al resultado.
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
  ) || jsonb_build_object(
    'discount_percent', s.discount_percent,
    'discount_until', s.discount_until,
    'over_limit_since', s.over_limit_since,
    'early_access', s.early_access,
    'write_block', private.gym_write_block(g.id),
    'promos', coalesce((
      select jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'redeemed_at', r.redeemed_at)
                       order by r.redeemed_at desc)
        from public.promo_redemptions r
        join public.promo_codes c on c.id = r.promo_code_id
       where r.gym_id = g.id
    ), '[]'::jsonb)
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
