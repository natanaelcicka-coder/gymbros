-- "Mi progreso": la persona elige figura, carga sus medidas corporales y ve su historial.
-- Las medidas son de la PERSONA (user_id), no de un gimnasio: sin gym_id, sin plan, y solo las lee y las
-- escribe ella. Ni el staff de sus gimnasios ni la Admin las ven (guardia en 00_guardias y en tools/db/check.mjs),
-- y la Auditoría de la Admin tampoco muestra quién usa la función (punto 6).
-- Son datos de salud: el contenido viaja cifrado por campo (@gymbros/crypto, propósito 'body_measurement');
-- la base solo ve el cifrado. El sexo va acá y no en profiles ni gym_members, que por RLS los lee otra gente.

-- 1. Tablas.
create table public.body_profiles (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  sex             text not null check (sex in ('female', 'male')),
  -- Consentimiento expreso: versión del texto aceptado y cuándo. Null = no lo dio o lo retiró.
  consent_version smallint,
  consent_at      timestamptz,
  reminder_months smallint not null default 1 check (reminder_months in (1, 2)),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((consent_version is null) = (consent_at is null))
);
create trigger body_profiles_updated_at before update on public.body_profiles
  for each row execute function private.set_updated_at();

create table public.body_measurements (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  measured_on       date not null,
  payload_encrypted text not null check (payload_encrypted like 'v1:%'),
  created_at        timestamptz not null default now(),
  -- Un registro por día; también es el índice del historial de la persona.
  unique (user_id, measured_on)
);

alter table public.body_profiles     enable row level security;
alter table public.body_measurements enable row level security;
create policy body_profiles_select on public.body_profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy body_measurements_select on public.body_measurements for select to authenticated
  using (user_id = (select auth.uid()));

-- 2. Figura. No toca el consentimiento ni las mediciones.
create or replace function public.set_my_body_sex(p_sex text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_sex is null or p_sex not in ('female', 'male') then perform private.fail('INVALID_INPUT', 'sex'); end if;

  -- La figura se asigna una sola vez (decisión del dueño del 14/11/2026); la misma otra vez no hace nada, así reintentar el alta es seguro.
  insert into public.body_profiles (user_id, sex) values (v_uid, p_sex) on conflict (user_id) do nothing;
  if not found and (select sex from public.body_profiles where user_id = v_uid) <> p_sex then
    perform private.fail('ALREADY_EXISTS', 'body_sex');
  end if;
end $$;

-- 3. Consentimiento. La auditoría dice que lo dio y qué versión del texto, nunca una medida.
-- audit_logs no se puede limpiar: se audita solo si algo cambió, y darlo tiene tope (retirarlo queda acotado por ese tope).
create or replace function public.give_my_body_consent(p_version smallint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_version is null or p_version < 1 then perform private.fail('INVALID_INPUT', 'version'); end if;
  perform private.rate_limit('body_consent:' || v_uid, 10, 3600);

  if not exists (select 1 from public.body_profiles where user_id = v_uid) then perform private.fail('NOT_FOUND'); end if;

  -- Repetir la misma versión no mueve la fecha en que se aceptó ni suma otra fila de auditoría.
  update public.body_profiles set consent_version = p_version, consent_at = now()
   where user_id = v_uid and consent_version is distinct from p_version;
  if found then
    perform private.audit('body.consent_given', null, 'user', v_uid, null, jsonb_build_object('version', p_version));
  end if;
end $$;

-- Retirarlo borra todas las mediciones en la misma transacción. La figura queda.
create or replace function public.withdraw_my_body_consent()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := (select auth.uid());
  v_prev smallint;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;

  -- for update: toma la fila del perfil; una carga que venía en camino espera y después se borra acá abajo.
  select consent_version into v_prev from public.body_profiles where user_id = v_uid for update;
  update public.body_profiles set consent_version = null, consent_at = null where user_id = v_uid;
  delete from public.body_measurements where user_id = v_uid;

  if v_prev is not null then perform private.audit('body.consent_withdrawn', null, 'user', v_uid); end if;
end $$;

-- 4. Recordatorio de re-medición: cada 1 o 2 meses. Se calcula al abrir la pantalla, sin cron.
create or replace function public.set_my_body_reminder(p_months smallint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_months is null or p_months not in (1, 2) then perform private.fail('INVALID_INPUT', 'months'); end if;

  update public.body_profiles set reminder_months = p_months where user_id = v_uid;
  if not found then perform private.fail('NOT_FOUND'); end if;
end $$;

-- 5. Cargar una medición. El servidor de Next ya validó los rangos y cifró; acá solo se guarda.
create or replace function public.log_my_body_measurement(p_payload_encrypted text, p_measured_on date default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  -- atajo: zona fija porque las medidas no pertenecen a un gimnasio; si la app sale de Argentina, guardar la zona en body_profiles.
  v_today   date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_on      date := coalesce(p_measured_on, v_today);
  v_consent smallint;
  v_id      uuid;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('body_measurement:' || v_uid, 30, 3600);

  -- for update: serializa con withdraw_my_body_consent, para que no quede una medición sin consentimiento.
  select consent_version into v_consent from public.body_profiles where user_id = v_uid for update;
  if v_consent is null then perform private.fail('BODY_CONSENT_REQUIRED'); end if;

  -- atajo: los rangos de cada medida solo se validan en el servidor, porque la base ve el cifrado.
  if p_payload_encrypted is null or char_length(p_payload_encrypted) > 2000
     or p_payload_encrypted !~ '^v1:[a-z0-9]{1,16}:[A-Za-z0-9_-]+:[A-Za-z0-9_-]*:[A-Za-z0-9_-]+$' then
    perform private.fail('INVALID_INPUT', 'payload');
  end if;
  if v_on > v_today or v_on < (v_today - interval '10 years')::date then
    perform private.fail('INVALID_INPUT', 'measured_on');
  end if;

  insert into public.body_measurements (user_id, measured_on, payload_encrypted)
  values (v_uid, v_on, p_payload_encrypted)
  on conflict (user_id, measured_on) do update set payload_encrypted = excluded.payload_encrypted
  returning id into v_id;
  return v_id;
end $$;

-- Borrar una medición propia. Anda aunque no haya consentimiento: borrar lo suyo siempre se puede.
create or replace function public.delete_my_body_measurement(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;

  delete from public.body_measurements where id = p_id and user_id = v_uid;
  if not found then perform private.fail('NOT_FOUND'); end if;
end $$;

-- 6. La Auditoría de la Admin no muestra las acciones 'body.%': saber quién usa "Mi progreso" ya es dato de salud.
--    La fila queda en audit_logs como prueba del consentimiento; solo no sale por admin_audit_search.
--    Es la versión de 20261112000001 más ese filtro.
create or replace function public.admin_audit_search(
  p_query text, p_gym_id uuid, p_limit integer default 50, p_offset integer default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_query is not null and char_length(btrim(p_query)) not between 2 and 80 then
    perform private.fail('INVALID_INPUT', 'query');
  end if;
  if p_limit is null or p_limit not between 1 and 100 then perform private.fail('INVALID_INPUT', 'limit'); end if;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.created_at desc), '[]'::jsonb) into v_result
  from (
    select a.id, a.action, a.gym_id, a.actor_id as actor_user_id, a.actor_kind, a.target_type, a.target_id,
           case when a.actor_kind = 'platform' then a.reason end as reason,
           case when a.actor_kind = 'platform' then a.metadata end as metadata,
           a.occurred_at as created_at
      from public.audit_logs a
     where (p_gym_id is null or a.gym_id = p_gym_id)
       and (p_query is null or a.action ilike '%' || btrim(p_query) || '%')
       and a.action not like 'body.%'
     order by a.occurred_at desc
     limit p_limit offset coalesce(p_offset, 0)
  ) t;

  return v_result;
end $$;

call private.apply_grants();
