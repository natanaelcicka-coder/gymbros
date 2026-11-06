-- =============================================================================
-- GymBrOS v1 · 0002 · Identidad, organizaciones, gimnasios, sucursales y staff
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Perfil global de la persona (1:1 con auth.users). Se crea en el onboarding.
-- -----------------------------------------------------------------------------
create table public.profiles (
  user_id              uuid primary key references auth.users (id) on delete cascade,
  display_name         text not null check (char_length(btrim(display_name)) between 1 and 80),
  adult_declared_at    timestamptz,
  terms_version        text,
  terms_accepted_at    timestamptz,
  privacy_version      text,
  privacy_accepted_at  timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Contactos de la persona. El teléfono NUNCA se guarda en claro:
--   value_encrypted = v1:<key_id>:<nonce>:<ciphertext>:<tag>  (AES-256-GCM, servidor)
--   value_hmac      = HMAC-SHA256 hex del E.164 (índice ciego)
--   value_hint      = últimos 4 dígitos
-- -----------------------------------------------------------------------------
create table public.user_contacts (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  kind                 text not null check (kind in ('phone')),
  value_encrypted      text not null check (value_encrypted like 'v1:%'),
  value_hmac           text not null check (value_hmac ~ '^[0-9a-f]{64}$'),
  value_hint           text not null check (value_hint ~ '^[0-9]{2,4}$'),
  verified_at          timestamptz,
  verification_method  text check (verification_method in ('staff_in_person', 'sms_otp')),
  verified_by          uuid references auth.users (id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (user_id, kind),
  check ((verified_at is null) = (verification_method is null))
);
-- Único solo si está verificado: un número mal cargado no bloquea al dueño real
create unique index user_contacts_verified_unique
  on public.user_contacts (kind, value_hmac) where verified_at is not null;
create trigger user_contacts_updated_at before update on public.user_contacts
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Organización (cadena) → gimnasio → sucursal
-- -----------------------------------------------------------------------------
create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 2 and 120),
  created_by  uuid not null references auth.users (id),
  created_at  timestamptz not null default now()
);

create table public.gyms (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations (id) on delete restrict,
  name                  text not null check (char_length(btrim(name)) between 2 and 120),
  slug                  text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  timezone              text not null default 'America/Argentina/Buenos_Aires',
  currency              text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  status                text not null default 'active' check (status in ('active', 'suspended', 'closed')),
  payment_instructions  text check (char_length(payment_instructions) <= 500),
  created_by            uuid not null references auth.users (id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index gyms_organization on public.gyms (organization_id);
create index gyms_created_by on public.gyms (created_by);
create trigger gyms_updated_at before update on public.gyms
  for each row execute function private.set_updated_at();

create table public.gym_settings (
  gym_id                 uuid primary key references public.gyms (id) on delete cascade,
  grace_days             integer not null default 5 check (grace_days between 0 and 60),
  due_soon_days          integer not null default 3 check (due_soon_days between 0 and 30),
  invoice_lead_days      integer not null default 7 check (invoice_lead_days between 0 and 31),
  late_fee_type          text not null default 'none' check (late_fee_type in ('none', 'fixed', 'percent')),
  late_fee_value         numeric(12,2) not null default 0 check (late_fee_value >= 0),
  late_fee_after_days    integer not null default 10 check (late_fee_after_days between 0 and 90),
  inactivity_alert_days  integer not null default 10 check (inactivity_alert_days between 3 and 90),
  updated_at             timestamptz not null default now(),
  check (late_fee_type <> 'percent' or late_fee_value <= 100)
);
create trigger gym_settings_updated_at before update on public.gym_settings
  for each row execute function private.set_updated_at();

create table public.gym_branches (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms (id) on delete restrict,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  address     text check (char_length(address) <= 200),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (gym_id, id)            -- permite FKs compuestas (gym_id, branch_id)
);

-- -----------------------------------------------------------------------------
-- Staff del gimnasio: un rol por persona y gimnasio
-- -----------------------------------------------------------------------------
create table public.gym_staff (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms (id) on delete restrict,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        text not null check (role in ('owner', 'reception', 'trainer')),
  status      text not null default 'active' check (status in ('active', 'revoked')),
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  unique (gym_id, user_id),
  unique (gym_id, id)
);
create index gym_staff_user on public.gym_staff (user_id) where status = 'active';

-- Invitaciones de staff: se guarda el hash del token y el sha256 del email
-- invitado (la aceptación exige que el email verificado de la sesión coincida).
create table public.gym_staff_invites (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms (id) on delete restrict,
  role          text not null check (role in ('owner', 'reception', 'trainer')),
  email_sha256  text not null check (email_sha256 ~ '^[0-9a-f]{64}$'),
  email_hint    text not null check (char_length(email_hint) <= 80),
  token_sha256  text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at    timestamptz not null,
  accepted_at   timestamptz,
  accepted_by   uuid references auth.users (id),
  revoked_at    timestamptz,
  created_by    uuid not null references auth.users (id),
  created_at    timestamptz not null default now()
);
create index gym_staff_invites_gym on public.gym_staff_invites (gym_id);

-- -----------------------------------------------------------------------------
-- Helpers de autorización (los usan las políticas RLS y las RPC)
-- -----------------------------------------------------------------------------

-- ¿El usuario de la sesión tiene alguno de estos roles en el gimnasio?
-- Exige MFA (aal2): sin MFA, el staff no ve ni toca nada del gimnasio.
create or replace function private.has_gym_role(p_gym_id uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_aal2() and exists (
    select 1 from public.gym_staff s
    where s.gym_id = p_gym_id
      and s.user_id = (select auth.uid())
      and s.status = 'active'
      and s.role = any (p_roles)
  );
$$;

create or replace function private.is_gym_staff(p_gym_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);
$$;

-- Igual que has_gym_role, pero lanza el error correcto (MFA_REQUIRED / FORBIDDEN)
create or replace function private.assert_gym_role(p_gym_id uuid, p_roles text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    perform private.fail('UNAUTHENTICATED');
  end if;
  if not exists (
    select 1 from public.gym_staff s
    where s.gym_id = p_gym_id and s.user_id = (select auth.uid())
      and s.status = 'active' and s.role = any (p_roles)
  ) then
    perform private.fail('FORBIDDEN');
  end if;
  if not private.is_aal2() then
    perform private.fail('MFA_REQUIRED');
  end if;
end $$;

-- Fecha de "hoy" en la zona horaria del gimnasio
create or replace function private.gym_today(p_gym_id uuid)
returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone g.timezone)::date from public.gyms g where g.id = p_gym_id;
$$;

-- RLS activada en todas las tablas (políticas en 0006). Sin política = sin acceso.
alter table public.profiles          enable row level security;
alter table public.user_contacts     enable row level security;
alter table public.organizations     enable row level security;
alter table public.gyms              enable row level security;
alter table public.gym_settings      enable row level security;
alter table public.gym_branches      enable row level security;
alter table public.gym_staff         enable row level security;
alter table public.gym_staff_invites enable row level security;

call private.apply_grants();
