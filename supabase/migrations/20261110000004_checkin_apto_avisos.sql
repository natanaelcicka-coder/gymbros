-- =============================================================================
-- GymBrOS v1 · 0004 · Check-in con QR rotativo, apto físico y avisos
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Check-in. La tablet de recepción pide un token nuevo cada 30 s (vale 45 s).
-- El QR contiene  https://<APP_URL>/c/<token>  ; el socio lo abre logueado.
-- Solo se guarda el sha256 del token.
-- -----------------------------------------------------------------------------
create table public.checkin_tokens (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null,
  branch_id     uuid not null,
  token_sha256  text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at    timestamptz not null,
  created_by    uuid not null references auth.users (id),
  created_at    timestamptz not null default now(),
  foreign key (gym_id, branch_id) references public.gym_branches (gym_id, id)
);
create index checkin_tokens_expires on public.checkin_tokens (expires_at);

create table public.checkins (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null,
  branch_id      uuid not null,
  gym_member_id  uuid not null,
  method         text not null check (method in ('qr', 'manual')),
  access_status  text not null check (access_status in ('green', 'yellow', 'red')),
  created_by     uuid references auth.users (id),
  created_at     timestamptz not null default now(),
  foreign key (gym_id, branch_id) references public.gym_branches (gym_id, id),
  foreign key (gym_id, gym_member_id) references public.gym_members (gym_id, id)
);
create index checkins_gym_time    on public.checkins (gym_id, created_at desc);
create index checkins_branch_time on public.checkins (branch_id, created_at desc);
create index checkins_member_time on public.checkins (gym_member_id, created_at desc);
create trigger checkins_immutable before update or delete on public.checkins
  for each row execute function private.forbid_change();

-- -----------------------------------------------------------------------------
-- Apto físico (dato de salud). El archivo se cifra en el servidor ANTES de
-- subirlo al bucket privado "medical" con ruta <gym_id>/<gym_member_id>/<uuid>.bin
-- El último registro por socio es el vigente.
-- -----------------------------------------------------------------------------
create table public.medical_clearances (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null,
  gym_member_id  uuid not null,
  issued_on      date,
  expires_on     date not null,
  file_path      text check (file_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.bin$'),
  uploaded_by    uuid not null references auth.users (id),
  created_at     timestamptz not null default now(),
  foreign key (gym_id, gym_member_id) references public.gym_members (gym_id, id),
  check (issued_on is null or expires_on > issued_on)
);
create index medical_clearances_member on public.medical_clearances (gym_member_id, created_at desc);
create trigger medical_clearances_immutable before update or delete on public.medical_clearances
  for each row execute function private.forbid_change();

-- -----------------------------------------------------------------------------
-- Avisos. notification_deliveries ES la bandeja de salida (outbox): se escribe
-- en la misma transacción que el cambio y un worker la despacha.
-- El contenido se arma con template + payload; el payload NUNCA lleva datos de
-- salud ni teléfonos. El push solo dice "Tenés un aviso nuevo".
-- -----------------------------------------------------------------------------
create table public.notifications (            -- bandeja dentro de la app
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  gym_id      uuid references public.gyms (id) on delete set null,
  template    text not null check (template ~ '^[a-z_]+\.v[0-9]+$'),
  payload     jsonb not null default '{}'::jsonb check (pg_column_size(payload) < 8192),
  dedupe_key  text not null unique,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_time on public.notifications (user_id, created_at desc);

create table public.notification_deliveries (
  id                   uuid primary key default gen_random_uuid(),
  gym_id               uuid references public.gyms (id) on delete set null,
  user_id              uuid references auth.users (id) on delete cascade,
  gym_member_id        uuid,
  channel              text not null check (channel in ('email', 'push')),
  template             text not null check (template ~ '^[a-z_]+\.v[0-9]+$'),
  payload              jsonb not null default '{}'::jsonb check (pg_column_size(payload) < 8192),
  status               text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts             integer not null default 0,
  last_error           text check (char_length(last_error) <= 500),
  provider_message_id  text,
  dedupe_key           text not null unique,
  not_before           timestamptz not null default now(),
  locked_until         timestamptz,
  sent_at              timestamptz,
  created_at           timestamptz not null default now(),
  foreign key (gym_id, gym_member_id) references public.gym_members (gym_id, id),
  check (user_id is not null or gym_member_id is not null)
);
create index notification_deliveries_queue
  on public.notification_deliveries (not_before) where status in ('pending', 'sending');

create table public.push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  endpoint      text not null unique check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  p256dh        text not null check (char_length(p256dh) <= 200),
  auth_secret   text not null check (char_length(auth_secret) <= 100),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index push_subscriptions_user on public.push_subscriptions (user_id);

create table public.notification_preferences (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  email_enabled  boolean not null default true,
  push_enabled   boolean not null default true,
  updated_at     timestamptz not null default now()
);

-- Encola un aviso para una ficha de socio:
--   * con cuenta  → aviso en la app + email + push
--   * sin cuenta y con email cargado → solo email
create or replace function private.notify_member(
  p_gym_id uuid, p_gym_member_id uuid, p_template text, p_payload jsonb, p_dedupe_key text,
  p_not_before timestamptz default now()
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user      uuid;
  v_has_email boolean;
begin
  select m.user_id, m.email_hmac is not null into v_user, v_has_email
  from public.gym_members m where m.id = p_gym_member_id and m.gym_id = p_gym_id;

  if v_user is not null then
    insert into public.notifications (user_id, gym_id, template, payload, dedupe_key)
    values (v_user, p_gym_id, p_template, p_payload, p_dedupe_key)
    on conflict (dedupe_key) do nothing;

    insert into public.notification_deliveries (gym_id, user_id, gym_member_id, channel, template, payload, dedupe_key, not_before)
    values (p_gym_id, v_user, p_gym_member_id, 'email', p_template, p_payload, p_dedupe_key || ':email', p_not_before),
           (p_gym_id, v_user, p_gym_member_id, 'push',  p_template, p_payload, p_dedupe_key || ':push',  p_not_before)
    on conflict (dedupe_key) do nothing;
  elsif v_has_email then
    insert into public.notification_deliveries (gym_id, gym_member_id, channel, template, payload, dedupe_key, not_before)
    values (p_gym_id, p_gym_member_id, 'email', p_template, p_payload, p_dedupe_key || ':email', p_not_before)
    on conflict (dedupe_key) do nothing;
  end if;
end $$;

-- Encola un aviso para un usuario con cuenta (staff, dueño)
create or replace function private.notify_user(
  p_user_id uuid, p_gym_id uuid, p_template text, p_payload jsonb, p_dedupe_key text,
  p_channels text[] default array['in_app', 'email', 'push']
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if 'in_app' = any (p_channels) then
    insert into public.notifications (user_id, gym_id, template, payload, dedupe_key)
    values (p_user_id, p_gym_id, p_template, p_payload, p_dedupe_key)
    on conflict (dedupe_key) do nothing;
  end if;
  if 'email' = any (p_channels) then
    insert into public.notification_deliveries (gym_id, user_id, channel, template, payload, dedupe_key)
    values (p_gym_id, p_user_id, 'email', p_template, p_payload, p_dedupe_key || ':email')
    on conflict (dedupe_key) do nothing;
  end if;
  if 'push' = any (p_channels) then
    insert into public.notification_deliveries (gym_id, user_id, channel, template, payload, dedupe_key)
    values (p_gym_id, p_user_id, 'push', p_template, p_payload, p_dedupe_key || ':push')
    on conflict (dedupe_key) do nothing;
  end if;
end $$;

alter table public.checkin_tokens           enable row level security;
alter table public.checkins                 enable row level security;
alter table public.medical_clearances       enable row level security;
alter table public.notifications            enable row level security;
alter table public.notification_deliveries  enable row level security;
alter table public.push_subscriptions       enable row level security;
alter table public.notification_preferences enable row level security;

call private.apply_grants();
