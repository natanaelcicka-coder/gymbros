-- Segundo factor con 14 días de gracia para el staff (decisión del dueño del 13/11/2026).
-- El staff usa el panel sin 2FA durante 14 días desde su alta en ese gimnasio (gym_staff.created_at).
-- Después, o apenas activa un factor verificado (aunque después lo quite), necesita sesión aal2.
-- La Admin de GymBrOS no cambia.

-- Primera vez que cada usuario verificó un factor. La escribe solo el trigger de auth.mfa_factors:
-- quitar el factor no borra la fila, así que no devuelve la gracia (sin políticas: nadie la lee directo).
create table public.mfa_activations (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  first_verified_at timestamptz not null default now()
);
alter table public.mfa_activations enable row level security;

create or replace function private.record_mfa_activation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.mfa_activations (user_id) values (new.user_id) on conflict (user_id) do nothing;
  return null;
end $$;

create trigger mfa_factors_record_activation
  after insert or update of status on auth.mfa_factors
  for each row when (new.status = 'verified')
  execute function private.record_mfa_activation();

insert into public.mfa_activations (user_id, first_verified_at)
select f.user_id, min(f.created_at) from auth.mfa_factors f where f.status = 'verified' group by f.user_id
on conflict (user_id) do nothing;

-- ¿El usuario de la sesión activó alguna vez un factor? Si lo activó, tiene que usarlo siempre.
create or replace function private.user_has_verified_mfa()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.mfa_activations a where a.user_id = (select auth.uid()));
$$;

-- aal2, o (sin haber activado nunca un factor y todavía dentro de los 14 días de su alta activa en ese gimnasio).
-- El case asegura que con aal2 no se consulta nada más (se evalúa por fila en las políticas).
create or replace function private.staff_mfa_ok(p_gym_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when private.is_aal2() then true
    when private.user_has_verified_mfa() then false
    else exists (
      select 1 from public.gym_staff s
      where s.gym_id = p_gym_id
        and s.user_id = (select auth.uid())
        and s.status = 'active'
        and s.created_at + interval '14 days' > now()
    )
  end;
$$;

-- Copia de 20261110000002: solo cambia private.is_aal2() por private.staff_mfa_ok(p_gym_id).
-- Las políticas RLS pasan por acá (directo, vía is_gym_staff o can_view_avatar): heredan la regla.
create or replace function private.has_gym_role(p_gym_id uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select private.staff_mfa_ok(p_gym_id) and exists (
    select 1 from public.gym_staff s
    where s.gym_id = p_gym_id
      and s.user_id = (select auth.uid())
      and s.status = 'active'
      and s.role = any (p_roles)
  );
$$;

-- Copia de 20261110000002: solo cambia private.is_aal2() por private.staff_mfa_ok(p_gym_id).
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
  if not private.staff_mfa_ok(p_gym_id) then
    perform private.fail('MFA_REQUIRED');
  end if;
end $$;

-- Copia de 20261122000001: el gimnasio nuevo arranca su gracia, así que alcanza con aal1 si el
-- usuario nunca activó un factor. Si lo activó, tiene que usarlo (aal2).
create or replace function public.create_gym(
  p_name text, p_slug text, p_branch_name text,
  p_timezone text default 'America/Argentina/Buenos_Aires'
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_org    uuid;
  v_gym    uuid;
  v_dummy  timestamp;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if private.user_has_verified_mfa() and not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if not exists (select 1 from public.profiles where user_id = v_uid) then perform private.fail('PROFILE_REQUIRED'); end if;
  perform private.rate_limit('create_gym:' || v_uid, 3, 86400);

  if p_name is null or char_length(btrim(p_name)) not between 2 and 120 then perform private.fail('INVALID_INPUT', 'name'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then perform private.fail('INVALID_INPUT', 'slug'); end if;
  if p_branch_name is null or char_length(btrim(p_branch_name)) not between 1 and 80 then perform private.fail('INVALID_INPUT', 'branch_name'); end if;
  begin
    v_dummy := now() at time zone p_timezone;
  exception when others then
    perform private.fail('INVALID_INPUT', 'timezone');
  end;

  -- Un solo gimnasio Free por dueño (control de abuso)
  if private.free_slot_taken(v_uid, null) then
    perform private.fail('FREE_PLAN_ALREADY_USED');
  end if;

  insert into public.organizations (name, created_by) values (btrim(p_name), v_uid) returning id into v_org;
  begin
    insert into public.gyms (organization_id, name, slug, timezone, created_by)
    values (v_org, btrim(p_name), p_slug, p_timezone, v_uid) returning id into v_gym;
  exception when unique_violation then
    perform private.fail('SLUG_TAKEN');
  end;
  insert into public.gym_settings (gym_id) values (v_gym);
  insert into public.gym_branches (gym_id, name) values (v_gym, btrim(p_branch_name));
  insert into public.gym_staff (gym_id, user_id, role) values (v_gym, v_uid, 'owner');
  insert into public.gym_saas_subscriptions (gym_id, plan_code, status, current_period_start)
  values (v_gym, 'free', 'active', private.gym_today(v_gym));

  perform private.audit('gym.create', v_gym, 'gym', v_gym);
  return v_gym;
end $$;

-- Copia de 20261110000007: suma has_mfa y, por gimnasio, desde cuándo es obligatorio y si hoy alcanza.
create or replace function public.my_workspaces()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id',        (select auth.uid()),
    'aal',            coalesce((select auth.jwt()) ->> 'aal', 'aal1'),
    'has_profile',    exists (select 1 from public.profiles p where p.user_id = (select auth.uid())),
    'has_phone',      exists (select 1 from public.user_contacts c where c.user_id = (select auth.uid()) and c.kind = 'phone'),
    'has_mfa',        private.user_has_verified_mfa(),
    'platform_role',  (select ps.role from public.platform_staff ps where ps.user_id = (select auth.uid()) and ps.active),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object(
        'gym_id', g.id, 'gym_name', g.name, 'slug', g.slug, 'role', s.role,
        'mfa_required_from', s.created_at + interval '14 days',
        'mfa_ok', private.staff_mfa_ok(g.id)
      ) order by g.name)
      from public.gym_staff s join public.gyms g on g.id = s.gym_id
      where s.user_id = (select auth.uid()) and s.status = 'active'
    ), '[]'::jsonb),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object('gym_id', g.id, 'gym_name', g.name, 'slug', g.slug, 'gym_member_id', m.id) order by g.name)
      from public.gym_members m join public.gyms g on g.id = m.gym_id
      where m.user_id = (select auth.uid()) and m.status = 'active'
    ), '[]'::jsonb)
  );
$$;

call private.apply_grants();
