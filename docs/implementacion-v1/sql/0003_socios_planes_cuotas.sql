-- =============================================================================
-- GymBrOS v1 · 0003 · Socios, invitaciones, planes, membresías, cuotas y pagos
-- Dinero: numeric(12,2) + currency. Montos inmutables; se corrige con ajustes.
-- Toda tabla de gimnasio tiene unique (gym_id, id) y FKs compuestas, así es
-- IMPOSIBLE referenciar una fila de otro gimnasio.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Ficha del socio en un gimnasio. Puede existir SIN cuenta (user_id null):
-- el gimnasio lo carga o lo importa; se vincula cuando el socio acepta.
-- -----------------------------------------------------------------------------
create table public.gym_members (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms (id) on delete restrict,
  user_id          uuid references auth.users (id) on delete set null,
  display_name     text not null check (char_length(btrim(display_name)) between 1 and 120),
  phone_encrypted  text check (phone_encrypted like 'v1:%'),
  phone_hmac       text check (phone_hmac ~ '^[0-9a-f]{64}$'),
  phone_hint       text check (phone_hint ~ '^[0-9]{2,4}$'),
  email_encrypted  text check (email_encrypted like 'v1:%'),
  email_hmac       text check (email_hmac ~ '^[0-9a-f]{64}$'),
  email_hint       text check (char_length(email_hint) <= 80),
  status           text not null default 'active' check (status in ('active', 'archived')),
  source           text not null check (source in ('manual', 'import', 'join_request', 'invite')),
  created_by       uuid references auth.users (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (gym_id, id),
  unique (gym_id, user_id),       -- un vínculo canónico por (gimnasio, persona)
  check ((phone_encrypted is null) = (phone_hmac is null) and (phone_hmac is null) = (phone_hint is null)),
  check ((email_encrypted is null) = (email_hmac is null) and (email_hmac is null) = (email_hint is null))
);
create index gym_members_gym_phone on public.gym_members (gym_id, phone_hmac) where phone_hmac is not null;
create index gym_members_gym_email on public.gym_members (gym_id, email_hmac) where email_hmac is not null;
create index gym_members_gym_name  on public.gym_members (gym_id, lower(display_name));
create index gym_members_user      on public.gym_members (user_id) where user_id is not null;
create trigger gym_members_updated_at before update on public.gym_members
  for each row execute function private.set_updated_at();

-- Invitación personal (para una ficha concreta). Token de un solo uso.
create table public.gym_member_invites (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null,
  gym_member_id  uuid not null,
  token_sha256   text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at     timestamptz not null,
  accepted_at    timestamptz,
  accepted_by    uuid references auth.users (id),
  revoked_at     timestamptz,
  created_by     uuid not null references auth.users (id),
  created_at     timestamptz not null default now(),
  foreign key (gym_id, gym_member_id) references public.gym_members (gym_id, id)
);
create index gym_member_invites_member on public.gym_member_invites (gym_member_id);

-- Link / QR genérico del gimnasio: crea una solicitud que la recepción aprueba
create table public.gym_join_links (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms (id) on delete restrict,
  token_sha256  text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  active        boolean not null default true,
  created_by    uuid not null references auth.users (id),
  created_at    timestamptz not null default now(),
  revoked_at    timestamptz
);

create table public.gym_join_requests (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms (id) on delete restrict,
  user_id          uuid not null references auth.users (id) on delete cascade,
  display_name     text not null check (char_length(btrim(display_name)) between 1 and 120),
  -- copia del teléfono del usuario, compartida con su consentimiento al pedir el ingreso
  phone_encrypted  text check (phone_encrypted like 'v1:%'),
  phone_hmac       text check (phone_hmac ~ '^[0-9a-f]{64}$'),
  phone_hint       text check (phone_hint ~ '^[0-9]{2,4}$'),
  status           text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  gym_member_id    uuid,
  resolved_by      uuid references auth.users (id),
  resolved_at      timestamptz,
  created_at       timestamptz not null default now(),
  foreign key (gym_id, gym_member_id) references public.gym_members (gym_id, id)
);
create unique index gym_join_requests_one_pending
  on public.gym_join_requests (gym_id, user_id) where status = 'pending';

-- -----------------------------------------------------------------------------
-- Planes del gimnasio y precios versionados
-- -----------------------------------------------------------------------------
create table public.gym_plans (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms (id) on delete restrict,
  name            text not null check (char_length(btrim(name)) between 1 and 80),
  description     text check (char_length(description) <= 500),
  period_unit     text not null check (period_unit in ('month', 'week', 'day')),
  period_count    integer not null check (period_count between 1 and 365),
  billing_anchor  text not null default 'start_date' check (billing_anchor in ('start_date', 'fixed_day')),
  fixed_day       integer check (fixed_day between 1 and 28),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (gym_id, id),
  check ((billing_anchor = 'fixed_day') = (fixed_day is not null)),
  check (billing_anchor = 'start_date' or period_unit = 'month')
);
create trigger gym_plans_updated_at before update on public.gym_plans
  for each row execute function private.set_updated_at();

create table public.gym_plan_prices (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null,
  plan_id     uuid not null,
  amount      numeric(12,2) not null check (amount > 0),
  currency    text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  valid_from  date not null,
  created_by  uuid references auth.users (id),
  created_at  timestamptz not null default now(),
  unique (plan_id, valid_from),
  unique (gym_id, id),
  foreign key (gym_id, plan_id) references public.gym_plans (gym_id, id)
);
-- Un precio no se edita. Solo se puede borrar uno FUTURO (aumento cancelado) vía RPC.
create trigger gym_plan_prices_no_update before update on public.gym_plan_prices
  for each row execute function private.forbid_change();

-- -----------------------------------------------------------------------------
-- Membresías: contrato socio–plan. Los períodos se calculan desde anchor_date
-- (anchor + n * período), así no hay corrimiento de días entre meses.
-- -----------------------------------------------------------------------------
create table public.memberships (
  id                     uuid primary key default gen_random_uuid(),
  gym_id                 uuid not null,
  gym_member_id          uuid not null,
  plan_id                uuid not null,
  status                 text not null default 'active' check (status in ('active', 'ended')),
  start_date             date not null,
  anchor_date            date not null,
  periods_emitted        integer not null default 0 check (periods_emitted >= 0),
  paused_from            date,
  paused_until           date,
  cancel_effective_date  date,
  cancel_reason          text check (char_length(cancel_reason) <= 300),
  cancelled_by           uuid references auth.users (id),
  ended_at               timestamptz,
  created_by             uuid references auth.users (id),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (gym_id, id),
  foreign key (gym_id, gym_member_id) references public.gym_members (gym_id, id),
  foreign key (gym_id, plan_id) references public.gym_plans (gym_id, id),
  check ((paused_from is null) = (paused_until is null)),
  check (paused_until is null or paused_until > paused_from),
  check (cancel_effective_date is null or cancel_effective_date >= start_date)
);
create unique index memberships_one_open_per_plan
  on public.memberships (gym_member_id, plan_id) where status = 'active';
create index memberships_gym_status on public.memberships (gym_id, status);
create trigger memberships_updated_at before update on public.memberships
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Cuotas (invoices). El monto queda fijo al emitirse. Solo se pueden anular.
-- -----------------------------------------------------------------------------
create table public.invoices (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null,
  gym_member_id  uuid not null,
  membership_id  uuid not null,
  period_index   integer not null check (period_index >= 0),
  period_start   date not null,
  period_end     date not null,
  due_date       date not null,
  amount         numeric(12,2) not null check (amount >= 0),
  currency       text not null check (currency ~ '^[A-Z]{3}$'),
  plan_price_id  uuid not null,
  voided_at      timestamptz,
  voided_by      uuid references auth.users (id),
  void_reason    text check (char_length(void_reason) <= 300),
  created_at     timestamptz not null default now(),
  unique (membership_id, period_index),
  unique (gym_id, id),
  foreign key (gym_id, gym_member_id) references public.gym_members (gym_id, id),
  foreign key (gym_id, membership_id) references public.memberships (gym_id, id),
  foreign key (gym_id, plan_price_id) references public.gym_plan_prices (gym_id, id),
  check (period_end > period_start),
  check ((voided_at is null) = (void_reason is null))
);
create index invoices_member_due on public.invoices (gym_member_id, due_date);
create index invoices_gym_due on public.invoices (gym_id, due_date);

create or replace function private.invoices_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.voided_at is not null then
    raise exception 'IMMUTABLE_ROW' using errcode = 'P0001';
  end if;
  if (new.gym_id, new.gym_member_id, new.membership_id, new.period_index, new.period_start,
      new.period_end, new.due_date, new.amount, new.currency, new.plan_price_id, new.created_at)
     is distinct from
     (old.gym_id, old.gym_member_id, old.membership_id, old.period_index, old.period_start,
      old.period_end, old.due_date, old.amount, old.currency, old.plan_price_id, old.created_at)
  then
    raise exception 'IMMUTABLE_ROW' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger invoices_guard before update or delete on public.invoices
  for each row execute function private.invoices_guard();

-- Ajustes: recargo (positivo), descuento (negativo) o corrección (cualquier signo)
create table public.invoice_adjustments (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null,
  invoice_id  uuid not null,
  kind        text not null check (kind in ('late_fee', 'discount', 'correction')),
  amount      numeric(12,2) not null check (amount <> 0),
  reason      text check (char_length(reason) <= 300),
  created_by  uuid references auth.users (id),       -- null = sistema
  created_at  timestamptz not null default now(),
  foreign key (gym_id, invoice_id) references public.invoices (gym_id, id),
  check (kind <> 'late_fee' or amount > 0),
  check (kind <> 'discount' or amount < 0)
);
create unique index invoice_adjustments_one_late_fee
  on public.invoice_adjustments (invoice_id) where kind = 'late_fee';
create index invoice_adjustments_invoice on public.invoice_adjustments (invoice_id);
create trigger invoice_adjustments_immutable before update or delete on public.invoice_adjustments
  for each row execute function private.forbid_change();

-- -----------------------------------------------------------------------------
-- Pagos REGISTRADOS por el gimnasio (el dinero nunca pasa por GymBrOS)
-- -----------------------------------------------------------------------------
create table public.payments (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null,
  gym_member_id    uuid not null,
  amount           numeric(12,2) not null check (amount > 0),
  currency         text not null check (currency ~ '^[A-Z]{3}$'),
  method           text not null check (method in ('cash', 'transfer', 'mercadopago_gym', 'card', 'other')),
  paid_at          timestamptz not null,
  reference        text check (char_length(reference) <= 120),
  notes            text check (char_length(notes) <= 500),
  registered_by    uuid not null references auth.users (id),
  idempotency_key  uuid not null,
  created_at       timestamptz not null default now(),
  unique (gym_id, idempotency_key),
  unique (gym_id, id),
  foreign key (gym_id, gym_member_id) references public.gym_members (gym_id, id)
);
create index payments_member on public.payments (gym_member_id, paid_at);
create index payments_gym_paid_at on public.payments (gym_id, paid_at);
create trigger payments_immutable before update or delete on public.payments
  for each row execute function private.forbid_change();

-- Anulación de un pago (no se borra ni se edita el pago)
create table public.payment_voids (
  payment_id  uuid primary key,
  gym_id      uuid not null,
  reason      text not null check (char_length(btrim(reason)) between 5 and 300),
  voided_by   uuid not null references auth.users (id),
  created_at  timestamptz not null default now(),
  foreign key (gym_id, payment_id) references public.payments (gym_id, id)
);
create trigger payment_voids_immutable before update or delete on public.payment_voids
  for each row execute function private.forbid_change();

-- Imputación de pagos a cuotas (FIFO por vencimiento)
create table public.payment_allocations (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null,
  payment_id  uuid not null,
  invoice_id  uuid not null,
  amount      numeric(12,2) not null check (amount > 0),
  created_at  timestamptz not null default now(),
  foreign key (gym_id, payment_id) references public.payments (gym_id, id),
  foreign key (gym_id, invoice_id) references public.invoices (gym_id, id)
);
create index payment_allocations_payment on public.payment_allocations (payment_id);
create index payment_allocations_invoice on public.payment_allocations (invoice_id);
create trigger payment_allocations_immutable before update or delete on public.payment_allocations
  for each row execute function private.forbid_change();

-- -----------------------------------------------------------------------------
-- Vistas de saldo (security_invoker: respetan el RLS de quien consulta)
-- -----------------------------------------------------------------------------
create view public.invoice_balances with (security_invoker = true) as
select
  i.id             as invoice_id,
  i.gym_id,
  i.gym_member_id,
  i.membership_id,
  i.period_start,
  i.period_end,
  i.due_date,
  i.currency,
  i.amount,
  coalesce(a.total, 0)::numeric(12,2)                         as adjustments,
  coalesce(p.total, 0)::numeric(12,2)                         as paid,
  (i.amount + coalesce(a.total, 0) - coalesce(p.total, 0))::numeric(12,2) as balance,
  case
    when i.voided_at is not null then 'void'
    when i.amount + coalesce(a.total, 0) - coalesce(p.total, 0) <= 0 then 'paid'
    when coalesce(p.total, 0) > 0 then 'partial'
    else 'open'
  end as status
from public.invoices i
left join lateral (
  select sum(x.amount) as total from public.invoice_adjustments x where x.invoice_id = i.id
) a on true
left join lateral (
  select sum(pa.amount) as total
  from public.payment_allocations pa
  where pa.invoice_id = i.id
    and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)
) p on true;

create view public.member_credits with (security_invoker = true) as
select
  pay.gym_id,
  pay.gym_member_id,
  sum(pay.amount - coalesce(al.total, 0))::numeric(12,2) as credit
from public.payments pay
left join lateral (
  select sum(pa.amount) as total from public.payment_allocations pa where pa.payment_id = pay.id
) al on true
where not exists (select 1 from public.payment_voids v where v.payment_id = pay.id)
group by pay.gym_id, pay.gym_member_id;

-- -----------------------------------------------------------------------------
-- Helpers de socios y facturación
-- -----------------------------------------------------------------------------

-- ¿La ficha pertenece al usuario de la sesión?
create or replace function private.owns_gym_member(p_gym_member_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.gym_members m
    where m.id = p_gym_member_id and m.user_id = (select auth.uid())
  );
$$;

-- ¿El usuario de la sesión está vinculado como socio a este gimnasio?
create or replace function private.is_linked_member(p_gym_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.gym_members m
    where m.gym_id = p_gym_id and m.user_id = (select auth.uid()) and m.status = 'active'
  );
$$;

-- Inicio del período n (0 = primero) a partir del ancla
create or replace function private.period_start(p_anchor date, p_unit text, p_count integer, p_index integer)
returns date language sql immutable set search_path = '' as $$
  select (p_anchor + make_interval(
            months => case when p_unit = 'month' then p_count * p_index else 0 end,
            weeks  => case when p_unit = 'week'  then p_count * p_index else 0 end,
            days   => case when p_unit = 'day'   then p_count * p_index else 0 end))::date;
$$;

-- Ancla: la fecha de alta, o el día fijo del mes (el último que no sea posterior al alta)
create or replace function private.membership_anchor(p_start date, p_billing_anchor text, p_fixed_day integer)
returns date language sql immutable set search_path = '' as $$
  select case
    when p_billing_anchor = 'start_date' then p_start
    when extract(day from p_start)::int >= p_fixed_day
      then make_date(extract(year from p_start)::int, extract(month from p_start)::int, p_fixed_day)
    else (make_date(extract(year from p_start)::int, extract(month from p_start)::int, p_fixed_day)
          - interval '1 month')::date
  end;
$$;

-- Imputa el saldo a favor del socio a sus cuotas abiertas, de la más vieja a la más nueva.
-- Bloquea la ficha del socio para serializar pagos, anulaciones y emisiones concurrentes.
create or replace function private.apply_member_credit(p_gym_id uuid, p_gym_member_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  pay    record;
  inv    record;
  v_left numeric(12,2);
  v_take numeric(12,2);
begin
  perform 1 from public.gym_members
   where id = p_gym_member_id and gym_id = p_gym_id
   for update;

  for pay in
    select p.id,
           p.amount - coalesce((select sum(pa.amount) from public.payment_allocations pa
                                where pa.payment_id = p.id), 0) as left_amount
    from public.payments p
    where p.gym_id = p_gym_id and p.gym_member_id = p_gym_member_id
      and not exists (select 1 from public.payment_voids v where v.payment_id = p.id)
    order by p.paid_at, p.created_at
  loop
    v_left := pay.left_amount;
    continue when v_left <= 0;

    for inv in
      select b.invoice_id, b.balance
      from public.invoice_balances b
      where b.gym_id = p_gym_id and b.gym_member_id = p_gym_member_id
        and b.status in ('open', 'partial')
      order by b.due_date, b.period_start
    loop
      exit when v_left <= 0;
      v_take := least(v_left, inv.balance);
      insert into public.payment_allocations (gym_id, payment_id, invoice_id, amount)
      values (p_gym_id, pay.id, inv.invoice_id, v_take);
      v_left := v_left - v_take;
    end loop;
  end loop;
end $$;

alter table public.gym_members          enable row level security;
alter table public.gym_member_invites   enable row level security;
alter table public.gym_join_links       enable row level security;
alter table public.gym_join_requests    enable row level security;
alter table public.gym_plans            enable row level security;
alter table public.gym_plan_prices      enable row level security;
alter table public.memberships          enable row level security;
alter table public.invoices             enable row level security;
alter table public.invoice_adjustments  enable row level security;
alter table public.payments             enable row level security;
alter table public.payment_voids        enable row level security;
alter table public.payment_allocations  enable row level security;

call private.apply_grants();
