-- Cadenas y franquicias (docs/planes/cadenas-multi-sede.md, aprobado por el dueño el 14/11/2026, D1..D7).
-- Una cadena agrupa gimnasios que siguen siendo independientes (cada uno paga lo suyo). Arriba hay una capa con
-- titular, dueños y supervisores de la cadena, un consolidado de números y transferencias de socios.
-- Todo se lee y se escribe por RPC: las tablas tienen RLS sin políticas (authenticated no ve nada directo).
-- "Dueño del gimnasio" = cualquier gym_staff activo con role 'owner' (todavía no hay dueño titular).
-- La Admin ve cadenas, planes y socios; nunca la plata (chain_report queda fuera de las admin_*, AGENTS.md §2.7).

-- 1. Función de plan: crear y modificar una cadena es de Max (el plan del gimnasio del titular decide).
-- Local: lo mismo en seed.sql.
insert into public.saas_features (code, label, sort_order, beta) values
  ('chain', 'Cadenas y franquicias', 130, false);
insert into public.saas_plan_features (plan_code, feature, enabled)
select p.code, 'chain', p.code = 'max' from public.saas_plans p
on conflict (plan_code, feature) do update set enabled = excluded.enabled;

-- 2. Un socio puede llegar por transferencia desde otro gimnasio de la cadena.
alter table public.gym_members drop constraint gym_members_source_check;
alter table public.gym_members add constraint gym_members_source_check
  check (source in ('manual', 'import', 'join_request', 'invite', 'transfer'));

-- 3. Tablas.
create table public.chains (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  home_gym_id uuid not null references public.gyms (id) on delete restrict,  -- su plan decide si se puede modificar
  status      text not null default 'active' check (status in ('active', 'closed')),
  created_by  uuid not null references auth.users (id),
  created_at  timestamptz not null default now(),
  closed_at   timestamptz,
  check ((status = 'closed') = (closed_at is not null))
);
create index chains_home_gym on public.chains (home_gym_id);

-- Un gimnasio en una sola cadena a la vez (unique gym_id). Salir borra la fila; la historia queda en audit_logs.
create table public.chain_gyms (
  chain_id    uuid not null references public.chains (id) on delete restrict,
  gym_id      uuid not null unique references public.gyms (id) on delete restrict,
  share_level text not null check (share_level in ('members', 'members_money')),
  added_by    uuid not null references auth.users (id),
  joined_at   timestamptz not null default now(),
  primary key (chain_id, gym_id)
);

create table public.chain_gym_invites (
  id          uuid primary key default gen_random_uuid(),
  chain_id    uuid not null references public.chains (id) on delete restrict,
  gym_id      uuid not null references public.gyms (id) on delete restrict,
  share_level text check (share_level in ('members', 'members_money')),  -- sugerido; decide el gimnasio
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'cancelled')),
  invited_by  uuid not null references auth.users (id),
  resolved_by uuid references auth.users (id),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  check ((status = 'pending') = (resolved_at is null))
);
create unique index chain_gym_invites_one_pending on public.chain_gym_invites (chain_id, gym_id) where status = 'pending';
create index chain_gym_invites_gym_pending on public.chain_gym_invites (gym_id) where status = 'pending';

create table public.chain_staff (
  id         uuid primary key default gen_random_uuid(),
  chain_id   uuid not null references public.chains (id) on delete restrict,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null check (role in ('holder', 'owner', 'supervisor')),
  all_gyms   boolean not null default true,
  status     text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),  -- desde acá corren los 14 días sin segundo factor
  revoked_at timestamptz,
  unique (chain_id, user_id),
  check (role <> 'holder' or all_gyms)
);
-- Exactamente un titular activo por cadena.
create unique index chain_staff_one_holder on public.chain_staff (chain_id) where role = 'holder' and status = 'active';
create index chain_staff_user on public.chain_staff (user_id) where status = 'active';

-- Acceso por sede cuando all_gyms = false.
create table public.chain_staff_gyms (
  chain_staff_id uuid not null references public.chain_staff (id) on delete cascade,
  gym_id         uuid not null references public.gyms (id) on delete restrict,
  primary key (chain_staff_id, gym_id)
);
create index chain_staff_gyms_gym on public.chain_staff_gyms (gym_id);

-- Mismo patrón que gym_staff_invites: se guarda el hash del email y del token, nunca el email.
create table public.chain_staff_invites (
  id           uuid primary key default gen_random_uuid(),
  chain_id     uuid not null references public.chains (id) on delete restrict,
  role         text not null check (role in ('owner', 'supervisor')),
  all_gyms     boolean not null,
  gym_ids      uuid[] not null default '{}',
  email_sha256 text not null check (email_sha256 ~ '^[0-9a-f]{64}$'),
  email_hint   text not null check (char_length(email_hint) <= 80),
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at   timestamptz not null,
  accepted_at  timestamptz,
  accepted_by  uuid references auth.users (id),
  revoked_at   timestamptz,
  created_by   uuid not null references auth.users (id),
  created_at   timestamptz not null default now()
);
create index chain_staff_invites_chain on public.chain_staff_invites (chain_id);

create table public.member_transfers (
  id             uuid primary key default gen_random_uuid(),
  chain_id       uuid not null references public.chains (id) on delete restrict,
  from_gym_id    uuid not null references public.gyms (id) on delete restrict,
  from_member_id uuid not null,
  to_gym_id      uuid not null references public.gyms (id) on delete restrict,
  to_member_id   uuid,
  status         text not null default 'pending' check (status in ('pending', 'completed', 'rejected', 'cancelled')),
  consent        text not null check (consent in ('member_app', 'staff_declared')),
  requested_by   uuid not null references auth.users (id),
  created_at     timestamptz not null default now(),
  resolved_at    timestamptz,
  foreign key (from_gym_id, from_member_id) references public.gym_members (gym_id, id),
  foreign key (to_gym_id, to_member_id) references public.gym_members (gym_id, id),
  check (from_gym_id <> to_gym_id),
  check ((status = 'pending') = (resolved_at is null)),
  check ((status = 'completed') = (to_member_id is not null))
);
-- Una transferencia pendiente por socio.
create unique index member_transfers_one_pending on public.member_transfers (from_member_id) where status = 'pending';
create index member_transfers_chain_pending on public.member_transfers (chain_id) where status = 'pending';
create index member_transfers_to_gym on public.member_transfers (to_gym_id);

alter table public.chains              enable row level security;
alter table public.chain_gyms          enable row level security;
alter table public.chain_gym_invites   enable row level security;
alter table public.chain_staff         enable row level security;
alter table public.chain_staff_gyms    enable row level security;
alter table public.chain_staff_invites enable row level security;
alter table public.member_transfers    enable row level security;

-- 4. Helpers privados.

-- Misma regla que private.staff_mfa_ok, contando los 14 días desde el alta en la cadena.
create or replace function private.chain_mfa_ok(p_chain_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when private.is_aal2() then true
    when private.user_has_verified_mfa() then false
    else exists (
      select 1 from public.chain_staff s
      where s.chain_id = p_chain_id
        and s.user_id = (select auth.uid())
        and s.status = 'active'
        and s.created_at + interval '14 days' > now()
    )
  end;
$$;

-- ¿El titular sigue siendo dueño activo del gimnasio del titular? Si lo sacaron del equipo, pierde la cadena.
create or replace function private.chain_holder_ok(p_chain_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.chains c
      join public.chain_staff s on s.chain_id = c.id and s.role = 'holder' and s.status = 'active'
      join public.gym_staff st on st.gym_id = c.home_gym_id and st.user_id = s.user_id
                              and st.role = 'owner' and st.status = 'active'
     where c.id = p_chain_id
  );
$$;

-- Rol activo del usuario en una cadena activa (null si no tiene). El MFA lo agrega assert_chain_role.
-- El titular que dejó de ser dueño del gimnasio del titular no tiene rol (ni ve la plata de ese gimnasio).
create or replace function private.chain_role(p_chain_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select s.role from public.chain_staff s
    join public.chains c on c.id = s.chain_id
   where s.chain_id = p_chain_id and s.user_id = (select auth.uid())
     and s.status = 'active' and c.status = 'active'
     and (s.role <> 'holder' or private.chain_holder_ok(c.id));
$$;

-- Una cadena que no existe da FORBIDDEN, igual que una ajena: no se revela si existe.
create or replace function private.assert_chain_role(p_chain_id uuid, p_roles text[])
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_role text;
begin
  if (select auth.uid()) is null then perform private.fail('UNAUTHENTICATED'); end if;
  v_role := private.chain_role(p_chain_id);
  if v_role is null or not (v_role = any (p_roles)) then perform private.fail('FORBIDDEN'); end if;
  if not private.chain_mfa_ok(p_chain_id) then perform private.fail('MFA_REQUIRED'); end if;
  return v_role;
end $$;

-- ¿El usuario ve este gimnasio en esta cadena? Tiene que estar en la cadena y en su acceso.
create or replace function private.chain_can_see_gym(p_chain_id uuid, p_gym_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.chain_staff s
      join public.chain_gyms cg on cg.chain_id = s.chain_id and cg.gym_id = p_gym_id
     where s.chain_id = p_chain_id and s.user_id = (select auth.uid()) and s.status = 'active'
       and (s.all_gyms or exists (select 1 from public.chain_staff_gyms x
                                   where x.chain_staff_id = s.id and x.gym_id = p_gym_id))
  );
$$;

-- Se puede modificar si está activa, el gimnasio del titular tiene la función (Max) y el titular sigue siendo su
-- dueño. Si no, solo lectura: la cierra cualquier dueño del gimnasio del titular (close_chain).
create or replace function private.chain_writable(p_chain_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select c.status = 'active' and private.gym_has_feature(c.home_gym_id, 'chain')
                          and private.chain_holder_ok(c.id)
                     from public.chains c where c.id = p_chain_id), false);
$$;

create or replace function private.assert_chain_writable(p_chain_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.chains c where c.id = p_chain_id) then perform private.fail('NOT_FOUND'); end if;
  if not private.chain_writable(p_chain_id) then perform private.fail('CHAIN_NOT_IN_PLAN'); end if;
end $$;

-- Suma un gimnasio. El lock de la fila del gimnasio serializa dos altas a la vez (el unique es el respaldo).
create or replace function private.chain_attach_gym(p_chain_id uuid, p_gym_id uuid, p_share_level text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_other uuid;
begin
  perform 1 from public.gyms g where g.id = p_gym_id for update;
  if private.gym_plan_code(p_gym_id) = 'free' then perform private.fail('CHAIN_PLAN_FREE'); end if;
  select cg.chain_id into v_other from public.chain_gyms cg where cg.gym_id = p_gym_id;
  if v_other = p_chain_id then perform private.fail('ALREADY_EXISTS', 'chain_gym'); end if;
  if v_other is not null then perform private.fail('GYM_IN_OTHER_CHAIN'); end if;
  begin
    insert into public.chain_gyms (chain_id, gym_id, share_level, added_by)
    values (p_chain_id, p_gym_id, p_share_level, (select auth.uid()));
  exception when unique_violation then
    perform private.fail('GYM_IN_OTHER_CHAIN');
  end;
  -- Ya está en una cadena: las otras invitaciones pendientes no se pueden aceptar.
  update public.chain_gym_invites set status = 'cancelled', resolved_at = now()
   where gym_id = p_gym_id and status = 'pending';
end $$;

-- Saca un gimnasio: la cadena deja de verlo y se caen sus transferencias pendientes. Los datos no se tocan.
create or replace function private.chain_detach_gym(p_chain_id uuid, p_gym_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.chain_gyms cg where cg.chain_id = p_chain_id and cg.gym_id = p_gym_id;
  delete from public.chain_staff_gyms x using public.chain_staff s
   where s.id = x.chain_staff_id and s.chain_id = p_chain_id and x.gym_id = p_gym_id;
  update public.member_transfers set status = 'cancelled', resolved_at = now()
   where chain_id = p_chain_id and status = 'pending' and p_gym_id in (from_gym_id, to_gym_id);
end $$;

-- Valida la lista de gimnasios de un acceso por sede. Con all_gyms devuelve '{}'.
create or replace function private.chain_check_gym_ids(p_chain_id uuid, p_all_gyms boolean, p_gym_ids uuid[])
returns uuid[] language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
begin
  if p_all_gyms is null then perform private.fail('INVALID_INPUT', 'all_gyms'); end if;
  if p_all_gyms then return '{}'; end if;
  if p_gym_ids is null or cardinality(p_gym_ids) not between 1 and 200 or array_position(p_gym_ids, null) is not null then
    perform private.fail('INVALID_INPUT', 'gym_ids');
  end if;
  v_ids := array(select distinct x from unnest(p_gym_ids) x);
  if (select count(*) from public.chain_gyms cg where cg.chain_id = p_chain_id and cg.gym_id = any (v_ids))
     <> cardinality(v_ids) then
    perform private.fail('INVALID_INPUT', 'gym_ids');
  end if;
  return v_ids;
end $$;

-- 5. Crear la cadena y sumar gimnasios.

create or replace function public.create_chain(p_gym_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id  uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_feature(p_gym_id, 'chain');
  perform private.assert_gym_not_suspended(p_gym_id);
  perform private.rate_limit('create_chain:' || v_uid, 5, 86400);
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    perform private.fail('INVALID_INPUT', 'name');
  end if;
  -- Antes de crear nada: el gimnasio no puede estar en otra cadena.
  perform 1 from public.gyms g where g.id = p_gym_id for update;
  if exists (select 1 from public.chain_gyms cg where cg.gym_id = p_gym_id) then
    perform private.fail('GYM_IN_OTHER_CHAIN');
  end if;

  insert into public.chains (name, home_gym_id, created_by) values (btrim(p_name), p_gym_id, v_uid)
  returning id into v_id;
  insert into public.chain_staff (chain_id, user_id, role, all_gyms) values (v_id, v_uid, 'holder', true);
  perform private.chain_attach_gym(v_id, p_gym_id, 'members_money');

  perform private.audit('chain.create', p_gym_id, 'chain', v_id);
  return v_id;
end $$;

create or replace function public.rename_chain(p_chain_id uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_chain_role(p_chain_id, array['holder']);
  perform private.assert_chain_writable(p_chain_id);
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    perform private.fail('INVALID_INPUT', 'name');
  end if;
  update public.chains set name = btrim(p_name) where id = p_chain_id;
  perform private.audit('chain.rename', null, 'chain', p_chain_id);
end $$;

-- Un gimnasio propio entra directo y comparte "+ cobros" (lo puede bajar después).
create or replace function public.add_own_gym_to_chain(p_chain_id uuid, p_gym_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_staff public.chain_staff%rowtype;
begin
  perform private.assert_chain_role(p_chain_id, array['holder', 'owner']);
  perform private.assert_chain_writable(p_chain_id);
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_not_suspended(p_gym_id);
  perform private.chain_attach_gym(p_chain_id, p_gym_id, 'members_money');

  -- Quien lo suma con acceso por sede tiene que poder verlo.
  select s.* into v_staff from public.chain_staff s
   where s.chain_id = p_chain_id and s.user_id = (select auth.uid()) and s.status = 'active';
  if not v_staff.all_gyms then
    insert into public.chain_staff_gyms (chain_staff_id, gym_id) values (v_staff.id, p_gym_id) on conflict do nothing;
  end if;

  perform private.audit('chain.gym_add', p_gym_id, 'chain', p_chain_id);
end $$;

-- Invitación a un gimnasio de otro dueño por su @usuario. Sin aceptación no se ve nada.
create or replace function public.invite_gym_to_chain(p_chain_id uuid, p_slug text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_slug  text := lower(ltrim(btrim(coalesce(p_slug, '')), '@'));
  v_gym   public.gyms%rowtype;
  v_other uuid;
  v_id    uuid;
begin
  perform private.assert_chain_role(p_chain_id, array['holder', 'owner']);
  perform private.assert_chain_writable(p_chain_id);
  perform private.rate_limit('chain_invite:' || (select auth.uid()), 30, 3600);
  if v_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then perform private.fail('INVALID_INPUT', 'slug'); end if;

  select g.* into v_gym from public.gyms g where g.slug = v_slug and g.status = 'active';
  if not found then perform private.fail('NOT_FOUND'); end if;
  if private.gym_plan_code(v_gym.id) = 'free' then perform private.fail('CHAIN_PLAN_FREE'); end if;
  select cg.chain_id into v_other from public.chain_gyms cg where cg.gym_id = v_gym.id;
  if v_other = p_chain_id then perform private.fail('ALREADY_EXISTS', 'chain_gym'); end if;
  if v_other is not null then perform private.fail('GYM_IN_OTHER_CHAIN'); end if;

  -- Reinvitar devuelve la pendiente (no duplica).
  insert into public.chain_gym_invites (chain_id, gym_id, invited_by)
  values (p_chain_id, v_gym.id, (select auth.uid()))
  on conflict (chain_id, gym_id) where status = 'pending' do nothing
  returning id into v_id;
  if v_id is null then
    select i.id into v_id from public.chain_gym_invites i
     where i.chain_id = p_chain_id and i.gym_id = v_gym.id and i.status = 'pending';
  else
    perform private.audit('chain.gym_invite', v_gym.id, 'chain', p_chain_id);
    -- Los dueños del gimnasio invitado se enteran por un aviso (el push dice siempre "Tenés un aviso nuevo").
    perform private.notify_user(st.user_id, v_gym.id, 'chain_gym_invite.v1',
              jsonb_build_object('gym_name', v_gym.name,
                                 'chain_name', (select c.name from public.chains c where c.id = p_chain_id)),
              'chain_gym_invite:' || v_id || ':' || st.user_id, array['in_app', 'push'])
      from public.gym_staff st
     where st.gym_id = v_gym.id and st.role = 'owner' and st.status = 'active';
  end if;

  return jsonb_build_object('invite_id', v_id, 'gym_id', v_gym.id, 'gym_name', v_gym.name, 'slug', v_gym.slug);
end $$;

-- Para el dueño del gimnasio: invitaciones pendientes de cadenas.
create or replace function public.my_chain_gym_invites(p_gym_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'invite_id', i.id,
             'chain_id', c.id,
             'chain_name', c.name,
             'invited_by_name', p.display_name,
             'suggested_share_level', i.share_level,
             'gym_count', (select count(*) from public.chain_gyms x where x.chain_id = c.id),
             'created_at', i.created_at) order by i.created_at desc)
      from public.chain_gym_invites i
      join public.chains c on c.id = i.chain_id and c.status = 'active'
      left join public.profiles p on p.user_id = i.invited_by
     where i.gym_id = p_gym_id and i.status = 'pending'), '[]'::jsonb);
end $$;

-- Para el dueño del gimnasio: en qué cadena está y qué comparte (null si no está en ninguna).
create or replace function public.my_gym_chain(p_gym_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  return (
    select jsonb_build_object(
             'chain_id', c.id,
             'chain_name', c.name,
             'share_level', cg.share_level,
             'is_home', c.home_gym_id = p_gym_id,
             'joined_at', cg.joined_at,
             'gym_count', (select count(*) from public.chain_gyms x where x.chain_id = c.id))
      from public.chain_gyms cg join public.chains c on c.id = cg.chain_id
     where cg.gym_id = p_gym_id);
end $$;

create or replace function public.resolve_chain_gym_invite(p_invite_id uuid, p_accept boolean, p_share_level text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.chain_gym_invites%rowtype;
begin
  if (select auth.uid()) is null then perform private.fail('UNAUTHENTICATED'); end if;
  -- Primero el gimnasio y después la invitación: el mismo orden que chain_attach_gym (sin deadlock).
  perform 1 from public.gyms g
   where g.id = (select i.gym_id from public.chain_gym_invites i where i.id = p_invite_id) for update;
  select i.* into v_inv from public.chain_gym_invites i where i.id = p_invite_id and i.status = 'pending' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  perform private.assert_gym_role(v_inv.gym_id, array['owner']);
  if p_accept is null then perform private.fail('INVALID_INPUT', 'accept'); end if;

  if p_accept then
    if p_share_level is null or p_share_level not in ('members', 'members_money') then
      perform private.fail('INVALID_INPUT', 'share_level');
    end if;
    perform private.assert_chain_writable(v_inv.chain_id);
    perform private.assert_gym_not_suspended(v_inv.gym_id);
    perform private.chain_attach_gym(v_inv.chain_id, v_inv.gym_id, p_share_level);
  end if;

  update public.chain_gym_invites
     set status = case when p_accept then 'accepted' else 'rejected' end,
         resolved_at = now(), resolved_by = (select auth.uid())
   where id = p_invite_id;
  perform private.audit(case when p_accept then 'chain.gym_join' else 'chain.gym_invite_reject' end,
                        v_inv.gym_id, 'chain', v_inv.chain_id, null,
                        case when p_accept then jsonb_build_object('share_level', p_share_level) else '{}'::jsonb end);
end $$;

-- Lo decide el dueño del gimnasio y lo puede cambiar siempre (también en solo lectura: compartir menos no se frena).
create or replace function public.set_chain_share_level(p_gym_id uuid, p_share_level text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_chain uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  if p_share_level is null or p_share_level not in ('members', 'members_money') then
    perform private.fail('INVALID_INPUT', 'share_level');
  end if;
  update public.chain_gyms set share_level = p_share_level where gym_id = p_gym_id returning chain_id into v_chain;
  if v_chain is null then perform private.fail('NOT_FOUND'); end if;
  perform private.audit('chain.share_level', p_gym_id, 'chain', v_chain, null,
                        jsonb_build_object('share_level', p_share_level));
end $$;

-- El gimnasio se va cuando quiere. El del titular no: sus dueños cierran la cadena (close_chain).
create or replace function public.leave_chain(p_gym_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_chain public.chains%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  select c.* into v_chain from public.chain_gyms cg join public.chains c on c.id = cg.chain_id
   where cg.gym_id = p_gym_id for update of c;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_chain.home_gym_id = p_gym_id then perform private.fail('CHAIN_HOME_GYM'); end if;
  perform private.chain_detach_gym(v_chain.id, p_gym_id);
  perform private.audit('chain.gym_leave', p_gym_id, 'chain', v_chain.id);
end $$;

create or replace function public.remove_gym_from_chain(p_chain_id uuid, p_gym_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_home uuid;
begin
  perform private.assert_chain_role(p_chain_id, array['holder']);
  select c.home_gym_id into v_home from public.chains c where c.id = p_chain_id for update;
  if v_home = p_gym_id then perform private.fail('CHAIN_HOME_GYM'); end if;
  if not exists (select 1 from public.chain_gyms cg where cg.chain_id = p_chain_id and cg.gym_id = p_gym_id) then
    perform private.fail('NOT_FOUND');
  end if;
  perform private.chain_detach_gym(p_chain_id, p_gym_id);
  perform private.audit('chain.gym_remove', p_gym_id, 'chain', p_chain_id);
end $$;

-- Cerrar se puede siempre (también si el titular bajó de Max). Los gimnasios quedan libres para otra cadena.
-- La cierra el titular o cualquier dueño del gimnasio del titular: así el gimnasio del titular nunca queda atado
-- (por ejemplo, si al titular lo sacaron del equipo de ese gimnasio).
create or replace function public.close_chain(p_chain_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_gym  uuid;
  v_home uuid;
  v_by   text := 'holder';
begin
  if (select auth.uid()) is null then perform private.fail('UNAUTHENTICATED'); end if;
  select c.home_gym_id into v_home from public.chains c where c.id = p_chain_id and c.status = 'active';
  if v_home is null then perform private.fail('FORBIDDEN'); end if;
  if private.chain_role(p_chain_id) = 'holder' then
    perform private.assert_chain_role(p_chain_id, array['holder']);
  else
    perform private.assert_gym_role(v_home, array['owner']);
    v_by := 'home_gym_owner';
  end if;
  perform 1 from public.chains c where c.id = p_chain_id for update;
  for v_gym in select cg.gym_id from public.chain_gyms cg where cg.chain_id = p_chain_id loop
    perform private.chain_detach_gym(p_chain_id, v_gym);
  end loop;
  update public.chain_gym_invites set status = 'cancelled', resolved_at = now()
   where chain_id = p_chain_id and status = 'pending';
  update public.chain_staff_invites set revoked_at = now()
   where chain_id = p_chain_id and accepted_at is null and revoked_at is null;
  update public.chains set status = 'closed', closed_at = now() where id = p_chain_id and status = 'active';
  perform private.audit('chain.close', v_home, 'chain', p_chain_id, null, jsonb_build_object('by', v_by));
end $$;

-- 6. Gente de la cadena (solo el titular la administra).

-- Devuelve el token; el email lo manda el servidor de la app (como invite_staff).
create or replace function public.invite_chain_staff(
  p_chain_id uuid, p_email_sha256 text, p_email_hint text, p_role text,
  p_all_gyms boolean, p_gym_ids uuid[] default null
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_ids   uuid[];
  v_token text;
begin
  perform private.assert_chain_role(p_chain_id, array['holder']);
  perform private.assert_chain_writable(p_chain_id);
  perform private.rate_limit('invite_chain_staff:' || v_uid, 20, 3600);
  if p_role is null or p_role not in ('owner', 'supervisor') then perform private.fail('INVALID_INPUT', 'role'); end if;
  if p_email_sha256 is null or p_email_sha256 !~ '^[0-9a-f]{64}$' then perform private.fail('INVALID_INPUT', 'email'); end if;
  if p_email_hint is null or char_length(p_email_hint) not between 3 and 80 then
    perform private.fail('INVALID_INPUT', 'email_hint');
  end if;
  v_ids := private.chain_check_gym_ids(p_chain_id, p_all_gyms, p_gym_ids);

  if exists (
    select 1 from public.chain_staff s join auth.users u on u.id = s.user_id
     where s.chain_id = p_chain_id and s.status = 'active'
       and private.sha256_hex(lower(u.email)) = p_email_sha256
  ) then
    perform private.fail('ALREADY_EXISTS', 'chain_staff');
  end if;

  -- Una invitación vigente por email: la anterior se revoca.
  update public.chain_staff_invites set revoked_at = now()
   where chain_id = p_chain_id and email_sha256 = p_email_sha256 and accepted_at is null and revoked_at is null;

  v_token := private.new_token();
  insert into public.chain_staff_invites (chain_id, role, all_gyms, gym_ids, email_sha256, email_hint,
                                          token_sha256, expires_at, created_by)
  values (p_chain_id, p_role, p_all_gyms, v_ids, p_email_sha256, p_email_hint,
          private.sha256_hex(v_token), now() + interval '7 days', v_uid);

  perform private.audit('chain.staff_invite', null, 'chain', p_chain_id, null, jsonb_build_object('role', p_role));
  return v_token;
end $$;

create or replace function public.accept_chain_staff_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_invite public.chain_staff_invites%rowtype;
  v_email  text;
  v_staff  uuid;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_token is null or char_length(p_token) not between 32 and 128 then perform private.fail('TOKEN_INVALID'); end if;
  if not exists (select 1 from public.profiles p where p.user_id = v_uid) then perform private.fail('PROFILE_REQUIRED'); end if;

  select i.* into v_invite from public.chain_staff_invites i
    join public.chains c on c.id = i.chain_id and c.status = 'active'
   where i.token_sha256 = private.sha256_hex(p_token)
     and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
   for update of i;
  if not found then perform private.fail('TOKEN_INVALID'); end if;

  select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null or private.sha256_hex(v_email) <> v_invite.email_sha256 then
    perform private.fail('EMAIL_MISMATCH');
  end if;

  -- El titular no se pisa a sí mismo con una invitación.
  insert into public.chain_staff (chain_id, user_id, role, all_gyms)
  values (v_invite.chain_id, v_uid, v_invite.role, v_invite.all_gyms)
  on conflict (chain_id, user_id) do update
    set role = excluded.role, all_gyms = excluded.all_gyms, status = 'active', revoked_at = null
    where public.chain_staff.role <> 'holder'
  returning id into v_staff;

  if v_staff is not null then
    delete from public.chain_staff_gyms x where x.chain_staff_id = v_staff;
    -- Solo los gimnasios que siguen en la cadena.
    insert into public.chain_staff_gyms (chain_staff_id, gym_id)
    select v_staff, cg.gym_id from public.chain_gyms cg
     where cg.chain_id = v_invite.chain_id and cg.gym_id = any (v_invite.gym_ids);
  end if;

  update public.chain_staff_invites set accepted_at = now(), accepted_by = v_uid where id = v_invite.id;
  perform private.audit('chain.staff_join', null, 'chain', v_invite.chain_id, null,
                        jsonb_build_object('role', v_invite.role));
  return jsonb_build_object('chain_id', v_invite.chain_id);
end $$;

-- Sacar a alguien se puede siempre (también en solo lectura). Al titular no.
create or replace function public.revoke_chain_staff(p_chain_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_role text;
begin
  perform private.assert_chain_role(p_chain_id, array['holder']);
  select s.role into v_role from public.chain_staff s
   where s.chain_id = p_chain_id and s.user_id = p_user_id and s.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_role = 'holder' then perform private.fail('INVALID_INPUT', 'holder'); end if;
  update public.chain_staff set status = 'revoked', revoked_at = now()
   where chain_id = p_chain_id and user_id = p_user_id;
  perform private.audit('chain.staff_revoke', null, 'chain', p_chain_id, null, jsonb_build_object('role', v_role));
end $$;

-- Anular una invitación de persona (email equivocado, acceso de más). Solo el titular; también en solo lectura.
create or replace function public.revoke_chain_staff_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_chain uuid;
begin
  if (select auth.uid()) is null then perform private.fail('UNAUTHENTICATED'); end if;
  select i.chain_id into v_chain from public.chain_staff_invites i where i.id = p_invite_id;
  if v_chain is null then perform private.fail('NOT_FOUND'); end if;
  perform private.assert_chain_role(v_chain, array['holder']);
  update public.chain_staff_invites set revoked_at = now()
   where id = p_invite_id and accepted_at is null and revoked_at is null;
  if not found then perform private.fail('NOT_FOUND'); end if;
  perform private.audit('chain.staff_invite_revoke', null, 'chain', v_chain);
end $$;

-- Anular la invitación a un gimnasio. Quien puede invitar (titular o dueño de la cadena) puede anularla.
create or replace function public.cancel_chain_gym_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.chain_gym_invites%rowtype;
begin
  if (select auth.uid()) is null then perform private.fail('UNAUTHENTICATED'); end if;
  select i.* into v_inv from public.chain_gym_invites i where i.id = p_invite_id;
  if not found then perform private.fail('NOT_FOUND'); end if;
  perform private.assert_chain_role(v_inv.chain_id, array['holder', 'owner']);
  update public.chain_gym_invites set status = 'cancelled', resolved_at = now(), resolved_by = (select auth.uid())
   where id = p_invite_id and status = 'pending';
  if not found then perform private.fail('NOT_FOUND'); end if;
  perform private.audit('chain.gym_invite_cancel', v_inv.gym_id, 'chain', v_inv.chain_id);
end $$;

create or replace function public.set_chain_staff_access(
  p_chain_id uuid, p_user_id uuid, p_role text, p_all_gyms boolean, p_gym_ids uuid[] default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_staff public.chain_staff%rowtype;
  v_ids   uuid[];
begin
  perform private.assert_chain_role(p_chain_id, array['holder']);
  if p_role is null or p_role not in ('owner', 'supervisor') then perform private.fail('INVALID_INPUT', 'role'); end if;
  select s.* into v_staff from public.chain_staff s
   where s.chain_id = p_chain_id and s.user_id = p_user_id and s.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_staff.role = 'holder' then perform private.fail('INVALID_INPUT', 'holder'); end if;
  v_ids := private.chain_check_gym_ids(p_chain_id, p_all_gyms, p_gym_ids);

  update public.chain_staff set role = p_role, all_gyms = p_all_gyms where id = v_staff.id;
  delete from public.chain_staff_gyms x where x.chain_staff_id = v_staff.id;
  insert into public.chain_staff_gyms (chain_staff_id, gym_id) select v_staff.id, unnest(v_ids);
  perform private.audit('chain.staff_access', null, 'chain', p_chain_id, null,
                        jsonb_build_object('role', p_role, 'all_gyms', p_all_gyms, 'gyms', cardinality(v_ids)));
end $$;

-- 7. Lectura.

-- Cadenas del usuario con su rol. Sin MFA (como my_workspaces): solo nombres; mfa_ok le dice a la app si puede entrar.
create or replace function public.my_chains()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'chain_id', c.id,
           'name', c.name,
           'role', s.role,
           'all_gyms', s.all_gyms,
           'home_gym_id', c.home_gym_id,
           'writable', private.chain_writable(c.id),
           'mfa_ok', private.chain_mfa_ok(c.id),
           'mfa_required_from', s.created_at + interval '14 days',
           'gym_count', (select count(*) from public.chain_gyms x where x.chain_id = c.id)) order by c.name), '[]'::jsonb)
    from public.chain_staff s join public.chains c on c.id = s.chain_id
   where s.user_id = (select auth.uid()) and s.status = 'active' and c.status = 'active'
     and private.chain_role(c.id) is not null;  -- el titular que dejó de ser dueño de su gimnasio no la ve
$$;

-- La cadena: gimnasios que el usuario ve; la gente y las invitaciones, solo para quien las administra.
create or replace function public.get_chain(p_chain_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_role  text;
  v_chain public.chains%rowtype;
  v_all   boolean;
begin
  v_role := private.assert_chain_role(p_chain_id, array['holder', 'owner', 'supervisor']);
  select c.* into v_chain from public.chains c where c.id = p_chain_id;
  select s.all_gyms into v_all from public.chain_staff s
   where s.chain_id = p_chain_id and s.user_id = (select auth.uid()) and s.status = 'active';

  return jsonb_build_object(
    'chain_id', v_chain.id,
    'name', v_chain.name,
    'status', v_chain.status,
    'home_gym_id', v_chain.home_gym_id,
    'created_at', v_chain.created_at,
    'role', v_role,
    'all_gyms', v_all,
    'writable', private.chain_writable(p_chain_id),
    'gyms', coalesce((
      select jsonb_agg(jsonb_build_object(
               'gym_id', g.id,
               'name', g.name,
               'slug', g.slug,
               'plan_code', private.gym_plan_code(g.id),
               'share_level', cg.share_level,
               'active_members', private.gym_active_member_count(g.id),
               'is_home', g.id = v_chain.home_gym_id,
               'joined_at', cg.joined_at,
               -- Si es de su equipo, la app lo lleva a su panel; si no, solo ve la fila.
               'is_my_gym', exists (select 1 from public.gym_staff st
                                     where st.gym_id = g.id and st.user_id = (select auth.uid()) and st.status = 'active'))
             order by g.id <> v_chain.home_gym_id, g.name)
        from public.chain_gyms cg join public.gyms g on g.id = cg.gym_id
       where cg.chain_id = p_chain_id and private.chain_can_see_gym(p_chain_id, g.id)), '[]'::jsonb),
    'staff', case when v_role = 'holder' then coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', s.user_id,
               'display_name', p.display_name,
               'role', s.role,
               'all_gyms', s.all_gyms,
               'gym_ids', coalesce((select jsonb_agg(x.gym_id) from public.chain_staff_gyms x where x.chain_staff_id = s.id), '[]'::jsonb),
               'created_at', s.created_at)
             order by case s.role when 'holder' then 0 when 'owner' then 1 else 2 end, s.created_at)
        from public.chain_staff s left join public.profiles p on p.user_id = s.user_id
       where s.chain_id = p_chain_id and s.status = 'active'), '[]'::jsonb) end,
    'staff_invites', case when v_role = 'holder' then coalesce((
      select jsonb_agg(jsonb_build_object(
               'invite_id', i.id, 'email_hint', i.email_hint, 'role', i.role, 'all_gyms', i.all_gyms,
               'expires_at', i.expires_at, 'created_at', i.created_at) order by i.created_at desc)
        from public.chain_staff_invites i
       where i.chain_id = p_chain_id and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()),
      '[]'::jsonb) end,
    'gym_invites', case when v_role in ('holder', 'owner') then coalesce((
      select jsonb_agg(jsonb_build_object('invite_id', i.id, 'gym_name', g.name, 'slug', g.slug, 'created_at', i.created_at)
             order by i.created_at desc)
        from public.chain_gym_invites i join public.gyms g on g.id = i.gym_id
       where i.chain_id = p_chain_id and i.status = 'pending'), '[]'::jsonb) end,
    -- Sus gimnasios que add_own_gym_to_chain aceptaría: es dueño, activo, plan pago y en ninguna cadena.
    'addable_gyms', case when v_role in ('holder', 'owner') then coalesce((
      select jsonb_agg(jsonb_build_object('gym_id', g.id, 'name', g.name) order by g.name)
        from public.gym_staff st join public.gyms g on g.id = st.gym_id
       where st.user_id = (select auth.uid()) and st.role = 'owner' and st.status = 'active' and g.status = 'active'
         and private.gym_plan_code(g.id) <> 'free'
         and not exists (select 1 from public.chain_gyms x where x.gym_id = g.id)), '[]'::jsonb) end
  );
end $$;

-- Consolidado: una fila por gimnasio visible con las cifras de private.gym_report y los totales.
-- La plata va en null (money_shared = false) si el gimnasio comparte solo socios o si pide un supervisor.
create or replace function public.chain_report(p_chain_id uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_role text;
  v_rows jsonb;
begin
  v_role := private.assert_chain_role(p_chain_id, array['holder', 'owner', 'supervisor']);
  if p_from is null or p_to is null then perform private.fail('INVALID_INPUT', 'range'); end if;
  if p_to < p_from or (p_to - p_from) > 366 then perform private.fail('INVALID_INPUT', 'range'); end if;

  with gyms as (
    select g.id, g.name, g.slug, cg.share_level,
           cg.share_level = 'members_money' and v_role <> 'supervisor' as money,
           private.gym_report(g.id, p_from, p_to) as r,
           -- Un pase entre gimnasios de la cadena no es un alta: se descuenta (mismo rango que gym_report).
           (select count(*)::int from public.gym_members m
             where m.gym_id = g.id and m.source = 'transfer'
               and m.created_at >= p_from::timestamp at time zone g.timezone
               and m.created_at < (p_to + 1)::timestamp at time zone g.timezone) as transfers_in
      from public.chain_gyms cg join public.gyms g on g.id = cg.gym_id
     where cg.chain_id = p_chain_id and private.chain_can_see_gym(p_chain_id, g.id)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'gym_id', x.id, 'name', x.name, 'slug', x.slug, 'share_level', x.share_level, 'money_shared', x.money,
           'active_members', (x.r ->> 'active_members')::int,
           'new_members', (x.r ->> 'new_members')::int - x.transfers_in,
           'ended_memberships', (x.r ->> 'ended_memberships')::int,
           'checkins', (x.r ->> 'checkins')::int,
           'overdue_members', (x.r ->> 'overdue_members')::int,
           'overdue_rate', x.r -> 'overdue_rate',
           'collected', case when x.money then x.r -> 'collected' end,
           'collected_by_method', case when x.money then x.r -> 'collected_by_method' end,
           'invoiced', case when x.money then x.r -> 'invoiced' end,
           'pending_total', case when x.money then x.r -> 'pending_total' end,
           'overdue_total', case when x.money then x.r -> 'overdue_total' end) order by x.name), '[]'::jsonb)
    into v_rows
    from gyms x;

  return jsonb_build_object(
    'from', p_from, 'to', p_to, 'role', v_role,
    'gyms', v_rows,
    'totals', (
      select jsonb_build_object(
        'gym_count', count(*)::int,
        'money_gym_count', count(*) filter (where (e ->> 'money_shared')::boolean)::int,
        'active_members', coalesce(sum((e ->> 'active_members')::int), 0)::int,
        'new_members', coalesce(sum((e ->> 'new_members')::int), 0)::int,
        'ended_memberships', coalesce(sum((e ->> 'ended_memberships')::int), 0)::int,
        'checkins', coalesce(sum((e ->> 'checkins')::int), 0)::int,
        'overdue_members', coalesce(sum((e ->> 'overdue_members')::int), 0)::int,
        -- La plata suma solo los gimnasios que la comparten; null si ninguno. round y no numeric(12,2): la suma
        -- de varios gimnasios puede pasar de 10^10 aunque cada uno no llegue.
        'collected', round(sum((e ->> 'collected')::numeric), 2)::text,
        'invoiced', round(sum((e ->> 'invoiced')::numeric), 2)::text,
        'pending_total', round(sum((e ->> 'pending_total')::numeric), 2)::text,
        'overdue_total', round(sum((e ->> 'overdue_total')::numeric), 2)::text,
        'collected_by_method', (
          select jsonb_object_agg(m.key, m.total) from (
            select k.key, round(sum(k.value::numeric), 2)::text as total
              from jsonb_array_elements(v_rows) e2,
                   jsonb_each_text(coalesce(e2 -> 'collected_by_method', '{}'::jsonb)) k
             where jsonb_typeof(e2 -> 'collected_by_method') = 'object'
             group by k.key) m))
        from jsonb_array_elements(v_rows) e)
  );
end $$;

-- 8. Transferencias de socios entre gimnasios de la cadena.

-- Completa una transferencia: crea (o reactiva) la ficha en el destino y archiva la del origen.
-- Viajan nombre, cuenta de la App y contactos cifrados tal cual (la clave y el índice ciego son globales,
-- no por gimnasio). No viajan deudas, saldo, plan ni apto físico.
-- Nunca falla porque el destino ya tenga a esa persona: si fallara, el pase serviría para averiguar quién es socio
-- de un gimnasio que comparte solo números (§5: números, no personas). Con la misma cuenta se usa esa ficha; con el
-- mismo teléfono o email se crea otra, como create_gym_member con p_allow_duplicate (puede ser un familiar).
create or replace function private.complete_member_transfer(p_transfer_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_t   public.member_transfers%rowtype;
  v_m   public.gym_members%rowtype;
  v_dst uuid;
  v_st  text;
begin
  select t.* into v_t from public.member_transfers t where t.id = p_transfer_id and t.status = 'pending' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  -- El mismo lock que create_membership: no se cuela un plan nuevo entre el chequeo y el archivo.
  perform 1 from public.gyms g where g.id = v_t.from_gym_id for update;
  select m.* into v_m from public.gym_members m
   where m.id = v_t.from_member_id and m.gym_id = v_t.from_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  -- Igual que archive_gym_member: con un plan activo no se archiva.
  if exists (select 1 from public.memberships ms
              where ms.gym_id = v_t.from_gym_id and ms.gym_member_id = v_m.id and ms.status = 'active') then
    perform private.fail('HAS_ACTIVE_MEMBERSHIP');
  end if;

  -- Si ya es o fue socio del destino con la misma cuenta, se usa esa ficha (unique gym_id, user_id).
  if v_m.user_id is not null then
    select d.id, d.status into v_dst, v_st from public.gym_members d
     where d.gym_id = v_t.to_gym_id and d.user_id = v_m.user_id for update;
    if v_dst is not null and v_st <> 'active' then
      update public.gym_members d
         set status = 'active', display_name = v_m.display_name,
             phone_encrypted = v_m.phone_encrypted, phone_hmac = v_m.phone_hmac, phone_hint = v_m.phone_hint,
             email_encrypted = v_m.email_encrypted, email_hmac = v_m.email_hmac, email_hint = v_m.email_hint
       where d.id = v_dst;
    end if;
  end if;
  if v_dst is null then
    insert into public.gym_members (gym_id, user_id, display_name, phone_encrypted, phone_hmac, phone_hint,
                                    email_encrypted, email_hmac, email_hint, source, created_by)
    values (v_t.to_gym_id, v_m.user_id, v_m.display_name, v_m.phone_encrypted, v_m.phone_hmac, v_m.phone_hint,
            v_m.email_encrypted, v_m.email_hmac, v_m.email_hint, 'transfer', v_t.requested_by)
    returning id into v_dst;
  end if;

  -- Primero se completa el pase y después se archiva: el trigger de archivo cancela solo los pendientes.
  update public.member_transfers set status = 'completed', to_member_id = v_dst, resolved_at = now() where id = v_t.id;
  update public.gym_members set status = 'archived' where id = v_m.id;

  perform private.audit('member.archive', v_t.from_gym_id, 'gym_member', v_m.id, 'Transferencia a otro gimnasio de la cadena');
  perform private.audit('member.transfer_in', v_t.to_gym_id, 'gym_member', v_dst, null,
                        jsonb_build_object('transfer_id', v_t.id, 'consent', v_t.consent));
  return v_dst;
end $$;

-- Un socio archivado por cualquier camino (archive_gym_member, una fusión) no puede quedar con un pase pendiente.
create or replace function private.cancel_transfers_of_archived_member()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.member_transfers set status = 'cancelled', resolved_at = now()
   where from_member_id = new.id and status = 'pending';
  return null;
end $$;

create trigger gym_members_cancel_transfers
after update of status on public.gym_members
for each row when (old.status = 'active' and new.status <> 'active')
execute function private.cancel_transfers_of_archived_member();

-- Pide el pase: staff (dueño o recepción) del origen que además es titular o dueño de la cadena con acceso al destino.
-- Con App, el socio acepta desde un aviso; sin App, el staff declara que el socio lo pidió y se hace en el acto.
create or replace function public.request_member_transfer(
  p_from_gym_id uuid, p_member_id uuid, p_to_gym_id uuid, p_staff_declared boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_chain uuid;
  v_user  uuid;
  v_id    uuid;
  v_dst   uuid;
  v_from  text;
  v_to    text;
begin
  perform private.assert_gym_role(p_from_gym_id, array['owner', 'reception']);
  if p_to_gym_id is null or p_to_gym_id = p_from_gym_id then perform private.fail('INVALID_INPUT', 'to_gym_id'); end if;
  if p_staff_declared is null then perform private.fail('INVALID_INPUT', 'staff_declared'); end if;

  select a.chain_id into v_chain from public.chain_gyms a
    join public.chain_gyms b on b.chain_id = a.chain_id and b.gym_id = p_to_gym_id
   where a.gym_id = p_from_gym_id;
  if v_chain is null then perform private.fail('NOT_SAME_CHAIN'); end if;
  perform private.assert_chain_role(v_chain, array['holder', 'owner']);
  if not private.chain_can_see_gym(v_chain, p_to_gym_id) then perform private.fail('FORBIDDEN'); end if;
  perform private.assert_chain_writable(v_chain);
  perform private.assert_gym_not_suspended(p_from_gym_id);
  perform private.assert_gym_writable(p_to_gym_id);

  -- Mismo orden de locks que complete_member_transfer y create_membership: gimnasio y después socio.
  perform 1 from public.gyms g where g.id = p_from_gym_id for update;
  select m.user_id into v_user from public.gym_members m
   where m.id = p_member_id and m.gym_id = p_from_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_user is null and not p_staff_declared then perform private.fail('CONSENT_REQUIRED'); end if;
  if exists (select 1 from public.member_transfers t where t.from_member_id = p_member_id and t.status = 'pending') then
    perform private.fail('ALREADY_EXISTS', 'transfer');
  end if;
  -- Lo mismo que se valida al completar, para avisar antes de molestar al socio. Si ya está en el destino no se
  -- dice (ver complete_member_transfer).
  if exists (select 1 from public.memberships ms
              where ms.gym_id = p_from_gym_id and ms.gym_member_id = p_member_id and ms.status = 'active') then
    perform private.fail('HAS_ACTIVE_MEMBERSHIP');
  end if;

  insert into public.member_transfers (chain_id, from_gym_id, from_member_id, to_gym_id, consent, requested_by)
  values (v_chain, p_from_gym_id, p_member_id, p_to_gym_id,
          case when v_user is null then 'staff_declared' else 'member_app' end, (select auth.uid()))
  returning id into v_id;
  perform private.audit('member.transfer_request', p_from_gym_id, 'gym_member', p_member_id, null,
                        jsonb_build_object('transfer_id', v_id, 'to_gym_id', p_to_gym_id));

  if v_user is null then
    v_dst := private.complete_member_transfer(v_id);
    return jsonb_build_object('transfer_id', v_id, 'status', 'completed', 'to_member_id', v_dst);
  end if;

  select g.name into v_from from public.gyms g where g.id = p_from_gym_id;
  select g.name into v_to from public.gyms g where g.id = p_to_gym_id;
  -- Sin email: el aviso queda en la App y el push dice siempre "Tenés un aviso nuevo".
  perform private.notify_user(v_user, p_to_gym_id, 'member_transfer.v1',
    jsonb_build_object('transfer_id', v_id, 'from_gym_name', v_from, 'to_gym_name', v_to),
    'member_transfer:' || v_id, array['in_app', 'push']);
  return jsonb_build_object('transfer_id', v_id, 'status', 'pending', 'to_member_id', null);
end $$;

-- Para la ficha del socio (dueño o recepción del origen): el pase que espera respuesta, para verlo y cancelarlo.
create or replace function public.member_pending_transfer(p_gym_id uuid, p_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  if p_member_id is null then perform private.fail('INVALID_INPUT', 'member_id'); end if;
  return (
    select jsonb_build_object('transfer_id', t.id, 'to_gym_id', t.to_gym_id, 'to_gym_name', g.name,
                              'created_at', t.created_at)
      from public.member_transfers t join public.gyms g on g.id = t.to_gym_id
     where t.from_gym_id = p_gym_id and t.from_member_id = p_member_id and t.status = 'pending');
end $$;

-- Para el socio: transferencias que esperan su respuesta. Con la ficha archivada o la cadena en solo lectura no se
-- muestran (aceptar fallaría con un error que al socio no le dice nada).
create or replace function public.my_member_transfers()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'transfer_id', t.id,
           'from_gym_name', gf.name, 'from_slug', gf.slug,
           'to_gym_name', gt.name, 'to_slug', gt.slug,
           'created_at', t.created_at) order by t.created_at desc), '[]'::jsonb)
    from public.member_transfers t
    join public.gym_members m on m.id = t.from_member_id and m.gym_id = t.from_gym_id and m.status = 'active'
    join public.gyms gf on gf.id = t.from_gym_id
    join public.gyms gt on gt.id = t.to_gym_id
   where t.status = 'pending' and m.user_id = (select auth.uid()) and (select auth.uid()) is not null
     and private.chain_writable(t.chain_id);
$$;

create or replace function public.resolve_member_transfer(p_transfer_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_t public.member_transfers%rowtype;
begin
  if (select auth.uid()) is null then perform private.fail('UNAUTHENTICATED'); end if;
  -- Gimnasio de origen antes que el pase: el mismo orden que archive_gym_member y create_membership.
  perform 1 from public.gyms g
   where g.id = (select t.from_gym_id from public.member_transfers t where t.id = p_transfer_id) for update;
  select t.* into v_t from public.member_transfers t
    join public.gym_members m on m.id = t.from_member_id and m.gym_id = t.from_gym_id
   where t.id = p_transfer_id and t.status = 'pending' and m.user_id = (select auth.uid())
   for update of t;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if p_accept is null then perform private.fail('INVALID_INPUT', 'accept'); end if;

  if not p_accept then
    update public.member_transfers set status = 'rejected', resolved_at = now() where id = v_t.id;
    perform private.audit('member.transfer_reject', v_t.from_gym_id, 'gym_member', v_t.from_member_id, null,
                          jsonb_build_object('transfer_id', v_t.id));
    return jsonb_build_object('status', 'rejected');
  end if;

  perform private.assert_chain_writable(v_t.chain_id);
  perform private.assert_gym_writable(v_t.to_gym_id);
  perform private.complete_member_transfer(v_t.id);
  return jsonb_build_object('status', 'completed', 'to_slug', (select g.slug from public.gyms g where g.id = v_t.to_gym_id));
end $$;

create or replace function public.cancel_member_transfer(p_transfer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_t public.member_transfers%rowtype;
begin
  if (select auth.uid()) is null then perform private.fail('UNAUTHENTICATED'); end if;
  select t.* into v_t from public.member_transfers t where t.id = p_transfer_id and t.status = 'pending' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_t.requested_by is distinct from (select auth.uid()) then
    perform private.assert_gym_role(v_t.from_gym_id, array['owner', 'reception']);
  end if;
  update public.member_transfers set status = 'cancelled', resolved_at = now() where id = v_t.id;
  perform private.audit('member.transfer_cancel', v_t.from_gym_id, 'gym_member', v_t.from_member_id, null,
                        jsonb_build_object('transfer_id', v_t.id));
end $$;

-- 9. Admin (solo lectura, sin plata: §2.7).

create or replace function public.admin_list_chains(p_search text default null, p_limit integer default 50, p_offset integer default 0)
returns table(chain_id uuid, name text, status text, home_gym_id uuid, home_gym_name text, holder_name text,
              holder_email text, gym_count integer, active_members integer, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_term text := btrim(coalesce(p_search, ''));
  v_like text := '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support', 'readonly']);
  if char_length(coalesce(p_search, '')) > 120 then perform private.fail('INVALID_INPUT', 'search'); end if;
  perform private.audit('admin.list_chains', null, 'chain', null, null, '{}'::jsonb, 'platform');
  return query
  select c.id, c.name, c.status, c.home_gym_id, hg.name, p.display_name, u.email::text,
         (select count(*)::int from public.chain_gyms x where x.chain_id = c.id),
         (select coalesce(sum(private.gym_active_member_count(x.gym_id)), 0)::int from public.chain_gyms x where x.chain_id = c.id),
         c.created_at
    from public.chains c
    join public.gyms hg on hg.id = c.home_gym_id
    left join public.chain_staff s on s.chain_id = c.id and s.role = 'holder' and s.status = 'active'
    left join auth.users u on u.id = s.user_id
    left join public.profiles p on p.user_id = s.user_id
   where v_term = '' or c.name ilike v_like
   order by c.status, c.created_at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- Sin "stable": la auditoría tiene que poder escribir.
create or replace function public.admin_get_chain(p_chain_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if p_chain_id is null then perform private.fail('INVALID_INPUT', 'chain_id'); end if;

  select jsonb_build_object(
    'chain_id', c.id,
    'name', c.name,
    'status', c.status,
    'created_at', c.created_at,
    'closed_at', c.closed_at,
    'home_gym_id', c.home_gym_id,
    'holder', (select jsonb_build_object('user_id', s.user_id, 'display_name', p.display_name, 'email', u.email)
                 from public.chain_staff s
                 join auth.users u on u.id = s.user_id
                 left join public.profiles p on p.user_id = s.user_id
                where s.chain_id = c.id and s.role = 'holder' and s.status = 'active'),
    'staff_count', (select count(*) from public.chain_staff s where s.chain_id = c.id and s.status = 'active'),
    'gyms', coalesce((
      select jsonb_agg(jsonb_build_object(
               'gym_id', g.id, 'name', g.name, 'slug', g.slug, 'status', g.status,
               'plan_code', sub.plan_code, 'effective_plan_code', private.gym_plan_code(g.id),
               'subscription_status', sub.status,
               'active_members', private.gym_active_member_count(g.id),
               'share_level', cg.share_level, 'joined_at', cg.joined_at, 'is_home', g.id = c.home_gym_id)
             order by g.id <> c.home_gym_id, g.name)
        from public.chain_gyms cg
        join public.gyms g on g.id = cg.gym_id
        left join public.gym_saas_subscriptions sub on sub.gym_id = g.id
       where cg.chain_id = c.id), '[]'::jsonb)
  ) into v_result
  from public.chains c where c.id = p_chain_id;
  if v_result is null then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('admin.get_chain', null, 'chain', p_chain_id, null, '{}'::jsonb, 'platform');
  return v_result;
end $$;

-- Copia de 20261130000001: suma la cadena del gimnasio (nombre y cantidad de gimnasios; null si no está en ninguna).
create or replace function public.admin_gym_detail(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
    'courtesy_from', s.courtesy_from,
    'courtesy_until', s.courtesy_until,
    'courtesy_active', private.gym_courtesy_until(g.id) is not null,
    'effective_plan_name', ep.name,
    'effective_max_active_members', ep.max_active_members,
    'promos', coalesce((
      select jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'redeemed_at', r.redeemed_at)
                       order by r.redeemed_at desc)
        from public.promo_redemptions r
        join public.promo_codes c on c.id = r.promo_code_id
       where r.gym_id = g.id
    ), '[]'::jsonb)
  ) || jsonb_build_object(
    'chain', (select jsonb_build_object('chain_id', c.id, 'name', c.name,
                       'gym_count', (select count(*) from public.chain_gyms x where x.chain_id = c.id))
                from public.chain_gyms cg join public.chains c on c.id = cg.chain_id
               where cg.gym_id = g.id)
  ) into v_result
  from public.gyms g
  join public.gym_saas_subscriptions s on s.gym_id = g.id
  join public.saas_plans p on p.code = s.plan_code
  left join public.saas_plans ep on ep.code = private.gym_plan_code(g.id)
  where g.id = p_gym_id;

  if v_result is null then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('admin.gym_detail', p_gym_id, 'gym', p_gym_id, null, '{}'::jsonb, 'platform');
  return v_result;
end $$;

-- Copia de 20261202000001: suma la cadena de cada gimnasio, así la lista no pide (ni audita) la ficha de cada
-- cadena. Cambia lo que devuelve: hay que borrarla y crearla de nuevo.
drop function if exists public.admin_list_gyms(text, integer, integer);
create function public.admin_list_gyms(p_search text default null::text, p_limit integer default 50, p_offset integer default 0)
returns table(gym_id uuid, name text, slug text, status text, plan_code text, saas_status text, active_members integer,
              max_active_members integer, created_at timestamp with time zone, owner_name text, owner_email text,
              owner_count integer, chain_id uuid, chain_name text)
language plpgsql security definer set search_path = '' as $$
declare
  -- "@" adelante se ignora (la Admin muestra el @usuario así); % y _ se buscan como texto, no como patrón.
  v_term text := ltrim(btrim(coalesce(p_search, '')), '@');
  v_like text := '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support', 'readonly']);
  if char_length(coalesce(p_search, '')) > 120 then perform private.fail('INVALID_INPUT', 'search'); end if;
  perform private.audit('admin.list_gyms', null, 'gym', null, null, '{}'::jsonb, 'platform');
  return query
  select g.id, g.name, g.slug, g.status, s.plan_code, s.status,
         private.gym_active_member_count(g.id), sp.max_active_members, g.created_at,
         o.display_name, o.email::text, o.owners, ch.id, ch.name
  from public.gyms g
  join public.gym_saas_subscriptions s on s.gym_id = g.id
  join public.saas_plans sp on sp.code = private.gym_plan_code(g.id)
  left join public.chain_gyms cg on cg.gym_id = g.id
  left join public.chains ch on ch.id = cg.chain_id
  left join lateral (
    select p.display_name, u.email,
           (select count(*)::integer from public.gym_staff x
             where x.gym_id = g.id and x.status = 'active' and x.role = 'owner') as owners
      from public.gym_staff st
      join auth.users u on u.id = st.user_id
      left join public.profiles p on p.user_id = st.user_id
     where st.gym_id = g.id and st.status = 'active' and st.role = 'owner'
     order by st.created_at
     limit 1
  ) o on true
  where v_term = '' or g.name ilike v_like or g.slug ilike v_like
  order by g.created_at desc
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

call private.apply_grants();
