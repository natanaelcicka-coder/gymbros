-- =============================================================================
-- GymBrOS v1 · 0001 · Base: esquemas, permisos, auditoría, límites de tasa
-- Copiar a supabase/migrations/<timestamp>_base.sql
-- Reglas de este proyecto (ver AGENTS.md):
--   * Los clientes (rol authenticated) SOLO LEEN tablas, filtradas por RLS.
--   * TODA escritura pasa por funciones RPC (security definer) que validan,
--     auditan y escriben en una sola transacción.
--   * Las funciones security definer usan SIEMPRE `set search_path = ''`
--     y nombres calificados (public.tabla, private.funcion).
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- Por defecto, ninguna función nueva es ejecutable por public/anon.
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema private revoke execute on functions from public;

-- -----------------------------------------------------------------------------
-- Utilidades genéricas
-- -----------------------------------------------------------------------------

create or replace function private.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Para tablas de solo inserción (pagos, ajustes, precios, auditoría...)
create or replace function private.forbid_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'IMMUTABLE_ROW' using errcode = 'P0001',
    detail = format('%s no admite %s', tg_table_name, tg_op);
end $$;

-- Error de negocio con código estable (la app lo traduce a un mensaje en español)
create or replace function private.fail(p_code text, p_detail text default null)
returns void language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code using errcode = 'P0001', detail = coalesce(p_detail, '');
end $$;

create or replace function private.sha256_hex(p_value text)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_value, 'UTF8')), 'hex');
$$;

-- Token aleatorio de 64 caracteres hex (244 bits de azar, sin extensiones)
create or replace function private.new_token()
returns text language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;

create or replace function private.try_uuid(p_value text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return p_value::uuid;
exception when others then
  return null;
end $$;

create or replace function private.is_aal2()
returns boolean language sql stable set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2';
$$;

-- -----------------------------------------------------------------------------
-- Auditoría (solo inserción). La lee únicamente GymBrOS Admin vía admin_*.
-- NUNCA guardar montos, teléfonos, emails ni datos de salud en metadata.
-- -----------------------------------------------------------------------------

create table public.audit_logs (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  actor_id     uuid,
  actor_kind   text not null check (actor_kind in ('user', 'platform', 'system')),
  action       text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  gym_id       uuid,
  target_type  text,
  target_id    uuid,
  reason       text check (char_length(reason) <= 500),
  metadata     jsonb not null default '{}'::jsonb check (pg_column_size(metadata) < 4096)
);
create index audit_logs_gym_time on public.audit_logs (gym_id, occurred_at desc);
create index audit_logs_actor_time on public.audit_logs (actor_id, occurred_at desc);
create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function private.forbid_change();

create or replace function private.audit(
  p_action      text,
  p_gym_id      uuid,
  p_target_type text,
  p_target_id   uuid,
  p_reason      text default null,
  p_metadata    jsonb default '{}'::jsonb,
  p_actor_kind  text default 'user'
) returns void language sql security definer set search_path = '' as $$
  insert into public.audit_logs (actor_id, actor_kind, action, gym_id, target_type, target_id, reason, metadata)
  values ((select auth.uid()), p_actor_kind, p_action, p_gym_id, p_target_type, p_target_id,
          p_reason, coalesce(p_metadata, '{}'::jsonb));
$$;

-- -----------------------------------------------------------------------------
-- Límite de tasa simple en Postgres (suficiente para la v1)
-- -----------------------------------------------------------------------------

create table public.rate_limits (
  bucket        text not null,
  window_start  timestamptz not null,
  hits          integer not null default 0,
  primary key (bucket, window_start)
);

create or replace function private.rate_limit(p_bucket text, p_max integer, p_window_seconds integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits   integer;
begin
  insert into public.rate_limits as r (bucket, window_start, hits)
  values (p_bucket, v_window, 1)
  on conflict (bucket, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  if v_hits > p_max then
    perform private.fail('RATE_LIMITED');
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Registro de tareas programadas (lo muestra la Admin en "Operación")
-- -----------------------------------------------------------------------------

create table public.job_runs (
  id           bigint generated always as identity primary key,
  job          text not null,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  ok           boolean,
  processed    integer not null default 0,
  errors       integer not null default 0,
  detail       text
);
create index job_runs_job_time on public.job_runs (job, started_at desc);

-- -----------------------------------------------------------------------------
-- Permisos: se llama AL FINAL DE CADA MIGRACIÓN.
--   * anon: nada.
--   * authenticated: SELECT en tablas (RLS filtra) y EXECUTE en funciones
--     public.* que no empiecen con svc_ ; EXECUTE en private.* (helpers de RLS)
--     salvo private.job_* (solo pg_cron / postgres).
--   * service_role: funciones public.svc_* (worker de avisos).
-- -----------------------------------------------------------------------------

create or replace procedure private.apply_grants()
language plpgsql set search_path = '' as $$
declare
  f record;
  v_has_anon boolean := exists (select 1 from pg_catalog.pg_roles where rolname = 'anon');
begin
  -- Tablas y vistas
  if v_has_anon then
    execute 'revoke all on all tables in schema public from anon';
  end if;
  execute 'revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated';
  execute 'grant select on all tables in schema public to authenticated';
  execute 'grant all on all tables in schema public to service_role';

  -- Funciones
  for f in
    select p.oid::regprocedure as sig, n.nspname, p.proname
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from public', f.sig);
    if v_has_anon then
      execute format('revoke all on function %s from anon', f.sig);
    end if;

    if f.nspname = 'public' and f.proname like 'svc\_%' then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    elsif f.nspname = 'private' and f.proname like 'job\_%' then
      execute format('revoke all on function %s from authenticated, service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;
  end loop;
end $$;

alter table public.audit_logs enable row level security;
alter table public.rate_limits enable row level security;
alter table public.job_runs enable row level security;

call private.apply_grants();
