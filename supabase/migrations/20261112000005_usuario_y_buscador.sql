-- T62 · @usuario del gimnasio (es el slug), logo, ciudad y buscador de gimnasios.
-- El buscador muestra solo nombre, @, ciudad y logo: nunca socios, cantidades ni datos del dueño.

alter table public.gyms
  add column city text check (char_length(btrim(city)) between 2 and 60),
  add column logo_path text check (logo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  add column listed boolean not null default true,
  add column join_from_search boolean not null default true,
  add column slug_changed_at timestamptz;

-- El @ viejo redirige 90 días y nadie más lo puede tomar en ese tiempo (que otro no se haga pasar por el gimnasio).
create table public.gym_slug_aliases (
  slug       text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  gym_id     uuid not null references public.gyms (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index gym_slug_aliases_gym on public.gym_slug_aliases (gym_id);
alter table public.gym_slug_aliases enable row level security;
-- Sin políticas: se lee solo a través de las RPC.

create or replace function private.is_reserved_handle(p_slug text)
returns boolean language sql immutable set search_path = '' as $$
  select p_slug = any (array[
    'admin', 'administrador', 'gymbros', 'gym-bros', 'soporte', 'support', 'ayuda', 'api', 'app', 'www',
    'panel', 'login', 'signup', 'registro', 'legal', 'buscar', 'perfil', 'inicio', 'cuotas', 'avisos',
    'onboarding', 'seguridad', 'equipo', 'auth', 'staff', 'sistema', 'oficial', 'test', 'demo'
  ]);
$$;

-- Vale para create_gym y para set_gym_handle: un @ reservado o en cuarentena de otro gimnasio no se toma.
create or replace function private.check_gym_slug()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.slug = old.slug then return new; end if;
  if private.is_reserved_handle(new.slug) then perform private.fail('HANDLE_RESERVED'); end if;
  if exists (select 1 from public.gym_slug_aliases a
              where a.slug = new.slug and a.gym_id <> new.id and a.created_at > now() - interval '90 days') then
    perform private.fail('HANDLE_TAKEN');
  end if;
  return new;
end $$;

create trigger gyms_check_slug before insert or update of slug on public.gyms
  for each row execute function private.check_gym_slug();

create or replace function public.set_gym_handle(p_gym_id uuid, p_handle text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_old     text;
  v_changed timestamptz;
  v_handle  text := lower(btrim(ltrim(btrim(coalesce(p_handle, '')), '@')));
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  if v_handle !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then perform private.fail('INVALID_INPUT', 'handle'); end if;

  select slug, slug_changed_at into v_old, v_changed from public.gyms where id = p_gym_id for update;
  if v_old = v_handle then return v_old; end if;
  if v_changed is not null and v_changed > now() - interval '30 days' then
    perform private.fail('HANDLE_COOLDOWN');
  end if;
  if exists (select 1 from public.gyms g where g.slug = v_handle and g.id <> p_gym_id) then
    perform private.fail('HANDLE_TAKEN');
  end if;

  -- Recuperar un @ propio de la cuarentena lo saca de la lista de alias.
  delete from public.gym_slug_aliases where slug = v_handle and gym_id = p_gym_id;
  update public.gyms set slug = v_handle, slug_changed_at = now() where id = p_gym_id;
  insert into public.gym_slug_aliases (slug, gym_id) values (v_old, p_gym_id)
  on conflict (slug) do update set gym_id = excluded.gym_id, created_at = now();

  perform private.audit('gym.handle', p_gym_id, 'gym', p_gym_id, null,
                        jsonb_build_object('from', v_old, 'to', v_handle));
  return v_handle;
end $$;

-- Un link viejo (/panel/@viejo, /g/@viejo) encuentra el @ actual durante 90 días.
create or replace function public.resolve_gym_slug(p_slug text)
returns text language sql stable security definer set search_path = '' as $$
  select g.slug
    from public.gym_slug_aliases a join public.gyms g on g.id = a.gym_id
   where a.slug = lower(btrim(p_slug)) and a.created_at > now() - interval '90 days';
$$;

create or replace function public.update_gym_public_profile(
  p_gym_id uuid, p_city text, p_listed boolean, p_join_from_search boolean
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  if p_city is not null and char_length(btrim(p_city)) not between 2 and 60 then
    perform private.fail('INVALID_INPUT', 'city');
  end if;
  if p_listed is null or p_join_from_search is null then perform private.fail('INVALID_INPUT', 'flags'); end if;

  update public.gyms
     set city = nullif(btrim(p_city), ''), listed = p_listed, join_from_search = p_join_from_search
   where id = p_gym_id;
  perform private.audit('gym.public_profile', p_gym_id, 'gym', p_gym_id, null,
                        jsonb_build_object('listed', p_listed, 'join_from_search', p_join_from_search));
end $$;

create or replace function public.set_gym_logo(p_gym_id uuid, p_path text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_old text;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  if p_path is not null and (p_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' or left(p_path, 37) <> p_gym_id::text || '/') then
    perform private.fail('INVALID_INPUT', 'path');
  end if;

  select logo_path into v_old from public.gyms where id = p_gym_id for update;
  update public.gyms set logo_path = p_path where id = p_gym_id;
  perform private.audit('gym.logo', p_gym_id, 'gym', p_gym_id);
  -- La app borra el logo anterior de Storage.
  return v_old;
end $$;

create or replace function public.search_gyms(p_query text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_query text := lower(btrim(ltrim(btrim(coalesce(p_query, '')), '@')));
  v_like  text;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('gym_search:' || v_uid, 30, 60);
  if char_length(v_query) not between 2 and 40 then perform private.fail('INVALID_INPUT', 'query'); end if;
  -- % y _ son comodines de LIKE: se escapan para que "%" no devuelva todo.
  v_like := replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_');

  return coalesce((
    select jsonb_agg(jsonb_build_object('name', t.name, 'slug', t.slug, 'city', t.city, 'logo_path', t.logo_path)
                     order by t.rank, t.name)
      from (
        select g.name, g.slug, g.city, g.logo_path,
               case when g.slug = v_query then 0
                    when g.slug like v_like || '%' or lower(g.name) like v_like || '%' then 1
                    else 2 end as rank
          from public.gyms g
         where g.status = 'active' and g.listed
           and (g.slug like '%' || v_like || '%' or lower(g.name) like '%' || v_like || '%')
         order by rank, g.name
         limit 20
      ) t
  ), '[]'::jsonb);
end $$;

create or replace function public.request_join_by_handle(p_slug text, p_share_phone boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_gym    uuid;
  v_listed boolean;
  v_join   boolean;
begin
  if (select auth.uid()) is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('join_request:' || (select auth.uid()), 10, 3600);

  select g.id, g.listed, g.join_from_search into v_gym, v_listed, v_join
    from public.gyms g where g.slug = lower(btrim(p_slug)) and g.status = 'active';
  if v_gym is null or not v_listed then perform private.fail('NOT_FOUND'); end if;
  if not v_join then perform private.fail('NOT_ACCEPTING'); end if;

  return private.create_join_request(v_gym, p_share_phone);
end $$;

call private.apply_grants();
