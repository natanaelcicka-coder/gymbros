-- P6 · Avisos automáticos: dos reglas de motivación, solo Max, que prende y redacta el dueño.
--   inactive: el socio no viene hace N días (14 por defecto).
--   welcome:  el socio nuevo no vino en N días desde el alta (7 por defecto).
-- Topes: uno por ficha cada 7 días entre las dos reglas, "inactive" no se repite en 30 días, nada a socios en
-- pausa, con la baja pedida o archivados, y el socio los apaga desde su perfil (motivation_enabled).
-- El recordatorio de cuota (job_due_reminders) no cambia: es de cuenta y no se apaga.
-- Sin fila en gym_auto_rules la regla está apagada: ningún socio recibe avisos que el gimnasio no eligió.
-- Los textos por defecto viven en packages/core/src/schemas/auto-rules.ts (los usa el formulario).

-- 1. Catálogo: el label es el texto de "Próximamente" de Max. Nace fuera del beta (prelanzamiento,
-- decisión del dueño 13/11). Local: lo mismo en seed.sql.
insert into public.saas_features (code, label, sort_order, beta) values
  ('auto_rules', 'Avisos automáticos para motivar a tus socios', 120, false);
insert into public.saas_plan_features (plan_code, feature, enabled)
select p.code, 'auto_rules', p.code = 'max' from public.saas_plans p
on conflict (plan_code, feature) do update set enabled = excluded.enabled;

-- 2. Tablas.
create table public.gym_auto_rules (
  gym_id     uuid not null references public.gyms (id) on delete restrict,
  rule       text not null check (rule in ('inactive', 'welcome')),
  enabled    boolean not null default false,
  days       integer not null check (days between 3 and 90),
  message    text not null check (char_length(btrim(message)) between 10 and 280),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  primary key (gym_id, rule)
);
create table public.auto_notice_log (
  id            bigint generated always as identity primary key,
  gym_id        uuid not null references public.gyms (id) on delete restrict,
  gym_member_id uuid not null,
  rule          text not null check (rule in ('inactive', 'welcome')),
  sent_on       date not null,
  created_at    timestamptz not null default now(),
  unique (gym_member_id, rule, sent_on),
  -- FK compuesta, como invoices/payments: la fila no puede apuntar a un socio de otro gimnasio.
  foreign key (gym_id, gym_member_id) references public.gym_members (gym_id, id)
);
create index auto_notice_log_member on public.auto_notice_log (gym_member_id, sent_on desc);
alter table public.gym_auto_rules  enable row level security;
alter table public.auto_notice_log enable row level security;
-- El texto del dueño lo ve solo el dueño; el historial (sin texto) también la recepción, en la ficha.
create policy gym_auto_rules_select on public.gym_auto_rules for select to authenticated
  using (private.has_gym_role(gym_id, array['owner']));
create policy auto_notice_log_select on public.auto_notice_log for select to authenticated
  using (private.has_gym_role(gym_id, array['owner', 'reception']));

alter table public.notification_preferences add column motivation_enabled boolean not null default true;

-- 3. El dueño prende, ajusta y redacta una regla. El texto no va a la auditoría.
create or replace function public.set_auto_rule(
  p_gym_id uuid, p_rule text, p_enabled boolean, p_days integer, p_message text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_msg text := btrim(p_message);
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_feature(p_gym_id, 'auto_rules');
  perform private.assert_gym_not_suspended(p_gym_id);
  if p_rule is null or p_rule not in ('inactive', 'welcome') then
    perform private.fail('INVALID_INPUT', 'rule');
  end if;
  if p_enabled is null then
    perform private.fail('INVALID_INPUT', 'enabled');
  end if;
  if p_days is null or p_days not between 3 and 90 then
    perform private.fail('INVALID_INPUT', 'days');
  end if;
  -- Lo firma la app: sin links (tampoco dominios sueltos como algo.com.ar, que el email vuelve clickeables),
  -- emails ni montos con signo (los datos de salud no se detectan: lo dice la ayuda). Mismo filtro que AUTO_RULE_FORBIDDEN.
  if v_msg is null or char_length(v_msg) not between 10 and 280
     or v_msg ~* '[<>$@]|http|www\.|[a-z0-9-]{2,}\.[a-z]{2,}' then
    perform private.fail('INVALID_INPUT', 'message');
  end if;

  insert into public.gym_auto_rules (gym_id, rule, enabled, days, message, updated_by, updated_at)
  values (p_gym_id, p_rule, p_enabled, p_days, v_msg, (select auth.uid()), now())
  on conflict (gym_id, rule) do update
    set enabled = excluded.enabled, days = excluded.days, message = excluded.message,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform private.audit('auto_rule.update', p_gym_id, 'gym', p_gym_id, null,
    jsonb_build_object('rule', p_rule, 'enabled', p_enabled, 'days', p_days));
end $$;

-- 4. Copia de 20261111000006: solo suma p_motivation_enabled (cambia la firma).
drop function public.set_notification_preferences(boolean, boolean);
create function public.set_notification_preferences(
  p_email_enabled boolean, p_push_enabled boolean, p_motivation_enabled boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_email_enabled is null or p_push_enabled is null or p_motivation_enabled is null then
    perform private.fail('INVALID_INPUT', 'preferences');
  end if;

  insert into public.notification_preferences (user_id, email_enabled, push_enabled, motivation_enabled)
  values (v_uid, p_email_enabled, p_push_enabled, p_motivation_enabled)
  on conflict (user_id) do update
    set email_enabled = excluded.email_enabled,
        push_enabled = excluded.push_enabled,
        motivation_enabled = excluded.motivation_enabled,
        updated_at = now();
end $$;

-- 5. Los avisos de un gimnasio para un día dado (el test pasa la fecha; el job, el día del gimnasio).
-- Devuelve {inactive: n, welcome: n}. Las reglas se excluyen (una pide cero check-ins y la otra al menos
-- uno), así que el mismo día un socio entra en una sola.
create or replace function private.auto_notices_for(p_gym_id uuid, p_today date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_tz     text;
  v_gym    text;
  r        record;
  m        record;
  v_log    bigint;
  v_n      integer;
  v_counts jsonb := '{"inactive": 0, "welcome": 0}'::jsonb;
begin
  select g.timezone, g.name into v_tz, v_gym from public.gyms g where g.id = p_gym_id;

  for r in
    select a.rule, a.days, a.message from public.gym_auto_rules a where a.gym_id = p_gym_id and a.enabled
  loop
    v_n := 0;
    for m in
      select gm.id, gm.display_name,
             -- Los días reales, no el umbral: con el margen de 30 días, "pasaron 7" sería falso.
             p_today - coalesce((c.last_at at time zone v_tz)::date, (gm.created_at at time zone v_tz)::date) as real_days
        from public.gym_members gm
        left join lateral (
          select max(ck.created_at) as last_at from public.checkins ck
           where ck.gym_id = p_gym_id and ck.gym_member_id = gm.id
        ) c on true
        left join public.notification_preferences np on np.user_id = gm.user_id
       -- Solo con cuenta: sin cuenta el socio no puede apagarlos.
       where gm.gym_id = p_gym_id and gm.status = 'active' and gm.user_id is not null
         and coalesce(np.motivation_enabled, true)
         -- Un plan vigente hoy: ni en pausa (misma regla que 20261110000007) ni con la baja pedida, aunque rija a futuro.
         and exists (
           select 1 from public.memberships ms
            where ms.gym_id = p_gym_id and ms.gym_member_id = gm.id and ms.status = 'active'
              and ms.cancel_effective_date is null
              and not (ms.paused_from is not null and p_today >= ms.paused_from and p_today < ms.paused_until))
         -- Tope: uno por ficha cada 7 días entre las dos reglas (los recordatorios de cuota no cuentan).
         and not exists (select 1 from public.auto_notice_log l where l.gym_member_id = gm.id and l.sent_on > p_today - 7)
         and case r.rule
               -- Altas de los últimos N+30 días: así no se saluda a socios viejos el día que se prende la regla.
               -- Los importados ya entrenaban ahí: su alta en GymBrOS no es cuando se sumaron.
               when 'welcome' then
                 c.last_at is null and gm.source <> 'import'
                 and (gm.created_at at time zone v_tz)::date between p_today - r.days - 30 and p_today - r.days
                 and not exists (select 1 from public.auto_notice_log l where l.gym_member_id = gm.id and l.rule = 'welcome')
               -- A quien nunca vino lo cubre la bienvenida.
               else
                 c.last_at is not null
                 and (c.last_at at time zone v_tz)::date <= p_today - r.days
                 and not exists (select 1 from public.auto_notice_log l
                                  where l.gym_member_id = gm.id and l.rule = 'inactive' and l.sent_on > p_today - 30)
             end
    loop
      v_log := null;
      insert into public.auto_notice_log (gym_id, gym_member_id, rule, sent_on)
      values (p_gym_id, m.id, r.rule, p_today)
      on conflict do nothing
      returning id into v_log;
      if v_log is not null then
        -- Plantillas literales (no armadas con ||): el test de packages/core las busca en las migraciones.
        perform private.notify_member(p_gym_id, m.id,
          case r.rule when 'inactive' then 'auto_inactive.v1' else 'auto_welcome.v1' end,
          jsonb_build_object('gym_name', v_gym,
            'text', replace(replace(r.message, '{nombre}', split_part(btrim(m.display_name), ' ', 1)),
                            '{dias}', m.real_days::text)),
          'auto:' || v_log);
        v_n := v_n + 1;
      end if;
    end loop;
    v_counts := jsonb_set(v_counts, array[r.rule], to_jsonb(v_n));
  end loop;
  return v_counts;
end $$;

-- 6. Diario 09:15 ART. Un gimnasio que falla se cuenta y no frena al resto; el detalle son solo cantidades.
create or replace function private.job_auto_notices()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run      bigint := private.job_start('auto_notices');
  g          record;
  v_res      jsonb;
  v_inactive integer := 0;
  v_welcome  integer := 0;
  v_err      integer := 0;
begin
  for g in
    select x.id from public.gyms x
     where x.status = 'active'
       and private.gym_write_block(x.id) is distinct from 'suspended'
       and private.gym_has_feature(x.id, 'auto_rules')
  loop
    begin
      v_res := private.auto_notices_for(g.id, private.gym_today(g.id));
      v_inactive := v_inactive + (v_res ->> 'inactive')::int;
      v_welcome := v_welcome + (v_res ->> 'welcome')::int;
    exception when others then
      v_err := v_err + 1;
    end;
  end loop;
  perform private.job_finish(v_run, v_inactive + v_welcome, v_err,
    'inactive=' || v_inactive || ' welcome=' || v_welcome);
end $$;

call private.apply_grants();
