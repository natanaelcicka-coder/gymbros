-- =============================================================================
-- GymBrOS v1 · 0005 · Planes SaaS (lo que GymBrOS cobra) y GymBrOS Admin
-- La Admin NUNCA lee pagos, cuotas ni montos de los gimnasios a sus socios.
-- =============================================================================

create table public.saas_plans (
  code                text primary key check (code ~ '^[a-z_]+$'),
  name                text not null,
  max_active_members  integer check (max_active_members > 0),   -- null = ilimitado
  max_staff           integer check (max_staff > 0),            -- null = ilimitado (lo define el dueño de producto)
  max_branches        integer check (max_branches > 0),         -- null = ilimitado
  monthly_price       numeric(12,2) not null check (monthly_price >= 0),
  currency            text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  active              boolean not null default true,
  sort_order          integer not null default 0
);

-- Qué función incluye cada plan (alimenta can(), ADR-010). Sin fila = no incluida.
create table public.saas_plan_features (
  plan_code  text not null references public.saas_plans (code) on update cascade,
  feature    text not null check (feature ~ '^[a-z_]+$'),
  enabled    boolean not null default true,
  primary key (plan_code, feature)
);

create table public.gym_saas_subscriptions (
  gym_id                uuid primary key references public.gyms (id) on delete restrict,
  plan_code             text not null references public.saas_plans (code),
  status                text not null default 'active'
                        check (status in ('trialing', 'active', 'past_due', 'suspended', 'cancelled')),
  trial_ends_on         date,
  current_period_start  date,
  current_period_end    date,
  grace_until           date,
  price_override        numeric(12,2) check (price_override >= 0),
  updated_at            timestamptz not null default now()
);
create trigger gym_saas_subscriptions_updated_at before update on public.gym_saas_subscriptions
  for each row execute function private.set_updated_at();

create table public.saas_invoices (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms (id) on delete restrict,
  plan_code     text not null references public.saas_plans (code),
  period_start  date not null,
  period_end    date not null check (period_end > period_start),
  due_date      date not null,
  amount        numeric(12,2) not null check (amount >= 0),
  currency      text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  voided_at     timestamptz,
  void_reason   text,
  arca_cae      text,               -- comprobante fiscal (lo carga Finanzas)
  issued_by     uuid not null references auth.users (id),
  created_at    timestamptz not null default now(),
  unique (gym_id, period_start)
);

create table public.saas_payments (
  id               uuid primary key default gen_random_uuid(),
  saas_invoice_id  uuid not null references public.saas_invoices (id),
  gym_id           uuid not null references public.gyms (id),
  amount           numeric(12,2) not null check (amount > 0),
  method           text not null check (method in ('transfer', 'cash', 'mercadopago', 'other')),
  paid_at          timestamptz not null,
  reference        text check (char_length(reference) <= 120),
  registered_by    uuid not null references auth.users (id),
  idempotency_key  uuid not null unique,
  created_at       timestamptz not null default now()
);
create trigger saas_payments_immutable before update or delete on public.saas_payments
  for each row execute function private.forbid_change();

create table public.usage_snapshots (
  gym_id          uuid not null references public.gyms (id) on delete restrict,
  snapshot_date   date not null,
  active_members  integer not null,
  staff_count     integer not null,
  branch_count    integer not null,
  checkins_7d     integer not null,
  primary key (gym_id, snapshot_date)
);

-- -----------------------------------------------------------------------------
-- Equipo interno de GymBrOS
-- -----------------------------------------------------------------------------
create table public.platform_staff (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  role        text not null check (role in ('superadmin', 'finance', 'support', 'content_editor', 'content_reviewer', 'readonly')),
  active      boolean not null default true,
  created_by  uuid references auth.users (id),
  created_at  timestamptz not null default now()
);

create table public.admin_access_grants (            -- acceso de emergencia (break-glass)
  id              uuid primary key default gen_random_uuid(),
  staff_user_id   uuid not null references auth.users (id),
  gym_id          uuid references public.gyms (id),
  target_user_id  uuid references auth.users (id),
  data_scope      text not null check (data_scope in ('contact', 'gym_detail')),
  reason          text not null check (char_length(btrim(reason)) between 10 and 500),
  approved_by     uuid not null references auth.users (id),
  starts_at       timestamptz not null default now(),
  expires_at      timestamptz not null,
  closed_at       timestamptz,
  check (gym_id is not null or target_user_id is not null),
  check (expires_at > starts_at and expires_at <= starts_at + interval '60 minutes')
);

create table public.gym_status_events (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null references public.gyms (id),
  from_status  text,
  to_status    text not null,
  reason       text not null check (char_length(btrim(reason)) between 5 and 500),
  actor_id     uuid not null references auth.users (id),
  created_at   timestamptz not null default now()
);
create trigger gym_status_events_immutable before update or delete on public.gym_status_events
  for each row execute function private.forbid_change();

create table public.support_notes (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid references public.gyms (id),
  user_id         uuid references auth.users (id) on delete cascade,
  staff_user_id   uuid not null references auth.users (id),
  body_encrypted  text not null check (body_encrypted like 'v1:%'),
  created_at      timestamptz not null default now(),
  check (gym_id is not null or user_id is not null)
);

-- -----------------------------------------------------------------------------
-- Helpers SaaS
-- -----------------------------------------------------------------------------

-- Socios activos = fichas con al menos una membresía no finalizada
create or replace function private.gym_active_member_count(p_gym_id uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(distinct ms.gym_member_id)::int
  from public.memberships ms
  where ms.gym_id = p_gym_id and ms.status = 'active';
$$;

-- ¿El gimnasio puede operar (escribir)? Suspendido o cancelado = solo lectura.
create or replace function private.assert_gym_writable(p_gym_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.gyms g
    join public.gym_saas_subscriptions s on s.gym_id = g.id
    where g.id = p_gym_id and g.status = 'active'
      and s.status in ('trialing', 'active', 'past_due')
  ) then
    perform private.fail('GYM_NOT_WRITABLE');
  end if;
end $$;

-- can(): ¿el plan del gimnasio incluye la función?
create or replace function private.gym_has_feature(p_gym_id uuid, p_feature text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select f.enabled
    from public.gym_saas_subscriptions s
    join public.saas_plan_features f on f.plan_code = s.plan_code and f.feature = p_feature
    where s.gym_id = p_gym_id
  ), false);
$$;

-- ¿El usuario es del equipo GymBrOS con uno de estos roles y con MFA?
create or replace function private.assert_platform_role(p_roles text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.platform_staff ps
    where ps.user_id = (select auth.uid()) and ps.active and ps.role = any (p_roles)
  ) then
    perform private.fail('FORBIDDEN');
  end if;
  if not private.is_aal2() then
    perform private.fail('MFA_REQUIRED');
  end if;
end $$;

alter table public.saas_plans             enable row level security;
alter table public.saas_plan_features     enable row level security;
alter table public.gym_saas_subscriptions enable row level security;
alter table public.saas_invoices          enable row level security;
alter table public.saas_payments          enable row level security;
alter table public.usage_snapshots        enable row level security;
alter table public.platform_staff         enable row level security;
alter table public.admin_access_grants    enable row level security;
alter table public.gym_status_events      enable row level security;
alter table public.support_notes          enable row level security;

call private.apply_grants();
