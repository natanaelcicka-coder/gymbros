-- Insignias del socio (15/11/2026). Se calculan con lo que ya hay (check-ins, antigüedad y cuotas) y quedan anotadas
-- el día que se ganan: así se festejan una sola vez y se avisan por la cola de siempre (badge_earned.v1).
-- Se premian al hacer check-in (QR o recepción). Las que ya tenía cada socio se cargan al final sin aviso.

create table public.member_badges (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null,
  gym_member_id uuid not null,
  badge         text not null check (badge in ('visits', 'tenure', 'streak', 'month', 'early', 'late', 'weekend', 'comeback', 'punctual')),
  level         integer not null check (level between 1 and 10000),
  -- 'month': el mes (aaaa-mm), se gana de nuevo cada mes. 'comeback': el día de la vuelta. El resto, vacío: una sola vez.
  period        text not null default '' check (period = '' or period ~ '^[0-9]{4}-[0-9]{2}(-[0-9]{2})?$'),
  earned_at     timestamptz not null default now(),
  seen_at       timestamptz,
  unique (gym_id, id),
  unique (gym_member_id, badge, level, period),
  foreign key (gym_id, gym_member_id) references public.gym_members (gym_id, id)
);
create index member_badges_unseen on public.member_badges (gym_member_id) where seen_at is null;
alter table public.member_badges enable row level security;
-- Como los check-ins: el socio ve las suyas y el staff las de su gimnasio (para mostrarlas en la ficha más adelante).
create policy member_badges_select on public.member_badges for select to authenticated
using (private.is_gym_staff(gym_id) or private.owns_gym_member(gym_member_id));

-- Metas de cada insignia. Los textos de cada nivel están en packages/core/src/badges.ts.
create or replace function private.badge_goals(p_badge text)
returns integer[] language sql immutable set search_path = '' as $$
  select case p_badge
    when 'visits'   then '{1,10,25,50,100,250,500}'::integer[]
    when 'tenure'   then '{1,3,6,12,24,36}'::integer[]
    when 'streak'   then '{2,4,8,12,26,52}'::integer[]
    when 'month'    then '{4,8,12,20}'::integer[]
    when 'early'    then '{5,25,100}'::integer[]
    when 'late'     then '{5,25,100}'::integer[]
    when 'weekend'  then '{5,25,50}'::integer[]
    when 'comeback' then '{1}'::integer[]
    when 'punctual' then '{3,6,12}'::integer[]
  end;
$$;

-- Valor actual de cada insignia del socio, en la hora del gimnasio. period: el mes para 'month'.
create or replace function private.badge_values(p_member_id uuid)
returns table (badge text, value integer, period text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz     text;
  v_today  date;
  v_since  date;
  v_anchor date;
begin
  select g.timezone into v_tz
    from public.gym_members m join public.gyms g on g.id = m.gym_id where m.id = p_member_id;
  if v_tz is null then return; end if;
  v_today := (now() at time zone v_tz)::date;
  v_since := private.member_since(p_member_id);
  -- La racha cuenta desde esta semana si ya vino; si no, desde la pasada (todavía está a tiempo).
  v_anchor := date_trunc('week', v_today)::date;
  if not exists (select 1 from public.checkins c
                  where c.gym_member_id = p_member_id and (c.created_at at time zone v_tz)::date >= v_anchor) then
    v_anchor := v_anchor - 7;
  end if;

  return query
  with c as (
    select (ck.created_at at time zone v_tz) as at from public.checkins ck where ck.gym_member_id = p_member_id
  ),
  weeks as (
    select w, row_number() over (order by w desc) as rn
      from (select distinct date_trunc('week', c.at)::date as w from c) d
     where w <= v_anchor
  ),
  -- Cuotas ya vencidas (o pagadas): a tiempo si lo pagado hasta el vencimiento cubre el total con ajustes.
  inv as (
    select i.due_date,
           coalesce((select sum(pa.amount) from public.payment_allocations pa
                       join public.payments p on p.id = pa.payment_id
                      where pa.invoice_id = i.id
                        and (p.paid_at at time zone v_tz)::date <= i.due_date
                        and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)), 0)
             >= i.amount + coalesce((select sum(x.amount) from public.invoice_adjustments x where x.invoice_id = i.id), 0)
             as on_time
      from public.invoices i
     where i.gym_member_id = p_member_id and i.voided_at is null
  ),
  ranked as (
    select inv.on_time, row_number() over (order by inv.due_date desc) as rn
      from inv where inv.due_date < v_today or inv.on_time
  )
  select 'visits', (select count(*) from c)::integer, ''
  union all
  select 'tenure',
         case when v_since is null or v_since > v_today then 0
              else (extract(year from age(v_today, v_since)) * 12 + extract(month from age(v_today, v_since)))::integer end,
         ''
  union all
  select 'streak', (select count(*) from weeks where w = v_anchor - (rn::integer - 1) * 7)::integer, ''
  union all
  select 'month', (select count(*) from c where c.at::date >= date_trunc('month', v_today)::date)::integer,
         to_char(v_today, 'YYYY-MM')
  union all
  select 'early', (select count(*) from c where extract(hour from c.at) < 8)::integer, ''
  union all
  select 'late', (select count(*) from c where extract(hour from c.at) >= 21)::integer, ''
  union all
  select 'weekend', (select count(*) from c where extract(isodow from c.at) in (6, 7))::integer, ''
  union all
  select 'comeback', (select count(*) from public.member_badges b
                       where b.gym_member_id = p_member_id and b.badge = 'comeback')::integer, ''
  union all
  select 'punctual', coalesce((select min(rn) - 1 from ranked where not on_time),
                              (select count(*) from ranked))::integer, '';
end $$;

-- Anota las insignias nuevas del socio y devuelve las ganadas ahora ([{id, badge, level}]).
-- p_notify = false: carga silenciosa (ya vistas, sin aviso). ¡Volviste! solo se mira con aviso: es "este check-in".
create or replace function private.award_badges(p_member_id uuid, p_notify boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_member public.gym_members%rowtype;
  v_tz     text;
  v_new    jsonb := '[]'::jsonb;
  v_id     uuid;
  r        record;
  v_last   timestamptz;
  v_prev   timestamptz;
begin
  select * into v_member from public.gym_members where id = p_member_id;
  if not found then return v_new; end if;
  select g.timezone into v_tz from public.gyms g where g.id = v_member.gym_id;

  if p_notify then
    -- Volvió después de 30 días o más sin venir: el check-in de recién y el anterior.
    select max(c.created_at) into v_last from public.checkins c where c.gym_member_id = p_member_id;
    select max(c.created_at) into v_prev from public.checkins c
     where c.gym_member_id = p_member_id and c.created_at < v_last;
    if v_prev is not null and v_last - v_prev >= interval '30 days' then
      insert into public.member_badges (gym_id, gym_member_id, badge, level, period)
      values (v_member.gym_id, p_member_id, 'comeback', 1, to_char((v_last at time zone v_tz)::date, 'YYYY-MM-DD'))
      on conflict do nothing returning id into v_id;
      if v_id is not null then
        v_new := v_new || jsonb_build_object('id', v_id, 'badge', 'comeback', 'level', 1);
      end if;
    end if;
  end if;

  for r in
    select v.badge, g.goal, v.period
      from private.badge_values(p_member_id) v
      cross join lateral unnest(private.badge_goals(v.badge)) as g(goal)
     where v.badge <> 'comeback' and v.value >= g.goal
     order by v.badge, g.goal
  loop
    v_id := null;
    insert into public.member_badges (gym_id, gym_member_id, badge, level, period, seen_at)
    values (v_member.gym_id, p_member_id, r.badge, r.goal, r.period, case when p_notify then null else now() end)
    on conflict do nothing returning id into v_id;
    if v_id is not null then
      v_new := v_new || jsonb_build_object('id', v_id, 'badge', r.badge, 'level', r.goal);
    end if;
  end loop;

  -- Un aviso por insignia (el nivel más alto ganado ahora), solo a socios con cuenta que no apagaron la motivación.
  -- El email y el push los vuelve a filtrar el worker con sus preferencias.
  if p_notify and v_member.user_id is not null and jsonb_array_length(v_new) > 0
     and coalesce((select np.motivation_enabled from public.notification_preferences np
                    where np.user_id = v_member.user_id), true) then
    for r in
      select distinct on (e->>'badge') e->>'badge' as badge, (e->>'level')::integer as level, e->>'id' as id
        from jsonb_array_elements(v_new) e
       order by e->>'badge', (e->>'level')::integer desc
    loop
      perform private.notify_member(
        v_member.gym_id, p_member_id, 'badge_earned.v1',
        jsonb_build_object('badge', r.badge, 'level', r.level,
                           'gym_name', (select g.name from public.gyms g where g.id = v_member.gym_id)),
        'badge:' || r.id);
    end loop;
  end if;
  return v_new;
end $$;

-- Las insignias del socio en un gimnasio: nivel, valor actual y próxima meta de cada una, más las que no festejó.
create or replace function public.my_badges(p_gym_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_member uuid;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_gym_id is null then perform private.fail('INVALID_INPUT'); end if;
  select m.id into v_member from public.gym_members m
   where m.gym_id = p_gym_id and m.user_id = v_uid and m.status = 'active';
  if v_member is null then perform private.fail('FORBIDDEN'); end if;

  return jsonb_build_object(
    'badges', (
      select coalesce(jsonb_agg(jsonb_build_object('badge', v.badge, 'value', v.value, 'level', lv.level,
                                                   'next', nx.goal)
                                order by array_position(array['visits', 'tenure', 'streak', 'month', 'early',
                                                              'late', 'weekend', 'comeback', 'punctual'], v.badge)),
                      '[]'::jsonb)
        from private.badge_values(v_member) v
        -- El nivel es lo ganado (la racha puede cortarse, el nivel queda) o lo que ya alcanza aunque no lo haya
        -- premiado un check-in todavía (la antigüedad avanza sola). El mes solo cuenta el mes actual.
        cross join lateral (
          select case when v.badge = 'comeback' then nullif(v.value, 0)
                      else greatest(
                        (select max(b.level) from public.member_badges b
                          where b.gym_member_id = v_member and b.badge = v.badge
                            and (v.badge <> 'month' or b.period = v.period)),
                        (select max(g) from unnest(private.badge_goals(v.badge)) g where g <= v.value))
                 end as level
        ) lv
        cross join lateral (
          select min(g) as goal from unnest(private.badge_goals(v.badge)) g
           where v.badge <> 'comeback' and g > coalesce(lv.level, 0)
              or v.badge = 'comeback' and lv.level is null and g = 1
        ) nx
    ),
    'unseen', (
      select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'badge', b.badge, 'level', b.level)
                                order by b.earned_at, b.level), '[]'::jsonb)
        from public.member_badges b where b.gym_member_id = v_member and b.seen_at is null
    )
  );
end $$;

-- El socio ya vio el festejo de esas insignias. Sin auditoría: no cambia nada del gimnasio, solo el aviso en pantalla.
create or replace function public.mark_badges_seen(p_gym_id uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_member uuid;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_gym_id is null then perform private.fail('INVALID_INPUT'); end if;
  select m.id into v_member from public.gym_members m
   where m.gym_id = p_gym_id and m.user_id = v_uid and m.status = 'active';
  if v_member is null then perform private.fail('FORBIDDEN'); end if;
  if p_ids is null or cardinality(p_ids) not between 1 and 50 then perform private.fail('INVALID_INPUT'); end if;
  update public.member_badges set seen_at = now()
   where gym_member_id = v_member and id = any (p_ids) and seen_at is null;
end $$;

-- Check-in por QR: igual que antes, más las insignias ganadas con este check-in (y el gimnasio, para marcarlas vistas).
create or replace function public.checkin_by_qr(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  t         public.checkin_tokens%rowtype;
  v_member  public.gym_members%rowtype;
  v_status  text;
  v_recent  public.checkins%rowtype;
  v_gymname text;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  perform private.rate_limit('checkin:' || v_uid, 10, 60);
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then perform private.fail('TOKEN_INVALID'); end if;

  select * into t from public.checkin_tokens where token_sha256 = private.sha256_hex(p_token);
  if not found or t.expires_at < now() then perform private.fail('TOKEN_INVALID'); end if;
  perform private.assert_gym_writable(t.gym_id);

  select * into v_member from public.gym_members
  where gym_id = t.gym_id and user_id = v_uid and status = 'active';
  if not found then perform private.fail('NOT_A_MEMBER'); end if;

  select name into v_gymname from public.gyms where id = t.gym_id;

  -- Doble escaneo en 2 minutos: devuelve el mismo check-in (sin insignias: ya se premiaron)
  select * into v_recent from public.checkins
  where gym_member_id = v_member.id and created_at > now() - interval '2 minutes'
  order by created_at desc limit 1;
  if found then
    return jsonb_build_object('status', v_recent.access_status, 'gym_name', v_gymname, 'gym_id', t.gym_id,
                              'checkin_id', v_recent.id, 'repeated', true, 'badges', '[]'::jsonb);
  end if;

  v_status := private.member_access_status(v_member.id);
  insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_by)
  values (t.gym_id, t.branch_id, v_member.id, 'qr', v_status, v_uid)
  returning * into v_recent;

  return jsonb_build_object('status', v_status, 'gym_name', v_gymname, 'gym_id', t.gym_id,
                            'checkin_id', v_recent.id, 'repeated', false,
                            'badges', private.award_badges(v_member.id));
end $$;

-- Check-in manual desde la recepción: igual que antes; las insignias se festejan cuando el socio abre Inicio.
create or replace function public.checkin_manual(p_gym_id uuid, p_gym_member_id uuid, p_branch_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_id     uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);
  if not exists (select 1 from public.gym_branches where id = p_branch_id and gym_id = p_gym_id and active) then
    perform private.fail('NOT_FOUND', 'branch');
  end if;
  if not exists (select 1 from public.gym_members where id = p_gym_member_id and gym_id = p_gym_id and status = 'active') then
    perform private.fail('NOT_FOUND', 'gym_member');
  end if;

  v_status := private.member_access_status(p_gym_member_id);
  insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_by)
  values (p_gym_id, p_branch_id, p_gym_member_id, 'manual', v_status, (select auth.uid()))
  returning id into v_id;
  perform private.award_badges(p_gym_member_id);
  return jsonb_build_object('status', v_status, 'checkin_id', v_id);
end $$;

-- Carga inicial: las insignias que cada socio ya tenía quedan anotadas y vistas, sin aviso (si no, el primer
-- check-in después de esta migración mandaría un mail por cada nivel viejo).
do $$
declare
  r record;
begin
  for r in select m.id from public.gym_members m loop
    perform private.award_badges(r.id, false);
  end loop;
end $$;

call private.apply_grants();
