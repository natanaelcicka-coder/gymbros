-- Arreglos de la sección 2 del plan de mejoras (docs/auditorias/PLAN-DE-MEJORAS.md).
-- Las tres funciones se copian enteras de su última versión con un cambio cada una.

-- ---------------------------------------------------------------------------
-- P3-08 · El entrenador no recibe pistas de contacto (03 §5.3) y su apertura se audita.
-- ---------------------------------------------------------------------------
create or replace function public.get_gym_member(p_gym_id uuid, p_member_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_trainer boolean;
  v_is_owner   boolean;
  v_today      date;
  v_member     public.gym_members%rowtype;
  v_result     jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);
  v_is_owner := private.has_gym_role(p_gym_id, array['owner']);
  v_is_trainer := not private.has_gym_role(p_gym_id, array['owner', 'reception']);
  v_today := private.gym_today(p_gym_id);

  select * into v_member from public.gym_members m where m.id = p_member_id and m.gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND'); end if;

  v_result := jsonb_build_object(
    'gym_member_id', v_member.id,
    'display_name', v_member.display_name,
    'status', v_member.status,
    'source', v_member.source,
    'linked', v_member.user_id is not null,
    'phone_hint', v_member.phone_hint,
    'email_hint', v_member.email_hint,
    'access_status', private.member_access_status(v_member.id),
    'medical_valid', exists (
      select 1 from public.medical_clearances c
       where c.gym_id = p_gym_id and c.gym_member_id = v_member.id and c.expires_on >= v_today
    ),
    'checkins', coalesce((
      select jsonb_agg(jsonb_build_object('created_at', k.created_at, 'method', k.method,
                                          'access_status', k.access_status) order by k.created_at desc)
      from (select * from public.checkins k
             where k.gym_id = p_gym_id and k.gym_member_id = v_member.id
             order by k.created_at desc limit 30) k
    ), '[]'::jsonb)
  );

  -- El entrenador solo ve nombre, estado, apto y check-ins (03 §5.3).
  -- P3-08: tampoco las pistas de contacto, y la apertura queda auditada como la de cualquiera.
  if v_is_trainer then
    perform private.audit('member.view', p_gym_id, 'gym_member', v_member.id);
    return (v_result - 'phone_hint' - 'email_hint') || jsonb_build_object('viewer_role', 'trainer');
  end if;

  v_result := v_result || jsonb_build_object(
    'viewer_role', case when v_is_owner then 'owner' else 'reception' end,
    'credit', coalesce((select c.credit from public.member_credits c
                         where c.gym_id = p_gym_id and c.gym_member_id = v_member.id), 0),
    -- Mismo criterio que search_gym_members; como texto para que no pase por un float en JS.
    'balance_due', (
      select coalesce(sum(b.balance), 0)::numeric(12,2)::text
        from public.invoice_balances b
       where b.gym_id = p_gym_id and b.gym_member_id = v_member.id and b.status in ('open', 'partial')
    ),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
               'membership_id', ms.id, 'plan_id', ms.plan_id, 'plan_name', pl.name,
               'status', ms.status, 'start_date', ms.start_date,
               'cancel_effective_date', ms.cancel_effective_date,
               'paused_from', ms.paused_from, 'paused_until', ms.paused_until) order by ms.start_date desc)
      from public.memberships ms join public.gym_plans pl on pl.id = ms.plan_id
      where ms.gym_id = p_gym_id and ms.gym_member_id = v_member.id
    ), '[]'::jsonb),
    'invoices', coalesce((
      select jsonb_agg(row_to_json(i)::jsonb order by i.due_date desc)
      from (
        select b.invoice_id, b.membership_id, b.period_start, b.period_end, b.due_date,
               b.amount, b.adjustments, b.paid, b.balance, b.status
          from public.invoice_balances b
         where b.gym_id = p_gym_id and b.gym_member_id = v_member.id
         order by b.due_date desc limit 24
      ) i
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(row_to_json(p)::jsonb order by p.paid_at desc)
      from (
        select pay.id, pay.amount, pay.method, pay.paid_at, pay.reference,
               exists (select 1 from public.payment_voids v where v.payment_id = pay.id) as voided
          from public.payments pay
         where pay.gym_id = p_gym_id and pay.gym_member_id = v_member.id
         order by pay.paid_at desc limit 50
      ) p
    ), '[]'::jsonb)
  );

  -- El vencimiento del apto es dato de salud: solo el dueño.
  if v_is_owner then
    v_result := v_result || jsonb_build_object(
      'medical_expires_on', (select max(c.expires_on) from public.medical_clearances c
                              where c.gym_id = p_gym_id and c.gym_member_id = v_member.id)
    );
  end if;

  perform private.audit('member.view', p_gym_id, 'gym_member', v_member.id);
  return v_result;
end $$;

-- ---------------------------------------------------------------------------
-- P3-29 · La Admin sabe qué accesos de emergencia son propios.
-- ---------------------------------------------------------------------------
create or replace function public.admin_list_access_grants()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.starts_at desc), '[]'::jsonb) into v_items
  from (
    select g.id, g.gym_id, (select gy.name from public.gyms gy where gy.id = g.gym_id) as gym_name,
           g.target_user_id, g.data_scope, g.reason, g.starts_at, g.expires_at, g.closed_at,
           (select p.display_name from public.profiles p where p.user_id = g.staff_user_id) as staff_name,
           -- Solo quien lo abrió lo puede cerrar (admin_close_access_grant): la pantalla ofrece el botón con esto.
           g.staff_user_id = (select auth.uid()) as mine
      from public.admin_access_grants g
     where g.closed_at is null and g.expires_at > now()
     order by g.starts_at desc
     limit 20
  ) t;

  return v_items;
end $$;

-- ---------------------------------------------------------------------------
-- P3-15 · Recordatorios de vencimiento por rango de fechas.
-- ---------------------------------------------------------------------------
create or replace function private.job_due_reminders()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run  bigint := private.job_start('due_reminders');
  r      record;
  v_n    integer := 0;
  v_err  integer := 0;
  v_last text;
begin
  for r in
    select b.invoice_id, b.gym_id, b.gym_member_id, b.due_date, g.name as gym_name,
           (now() at time zone g.timezone)::date as today, s.due_soon_days
    from public.invoice_balances b
    join public.gyms g on g.id = b.gym_id and g.status = 'active'
    join public.gym_settings s on s.gym_id = b.gym_id
    where b.status in ('open', 'partial')
      -- P3-15: por rango y no por igualdad, para que un día sin job no pierda avisos; el dedupe_key
      -- de notify_member evita repetirlos. Atrasos de hasta 3 días: más viejos ya no tienen sentido.
      -- Con due_soon_days = 0 el aviso sale el mismo día del vencimiento, como antes.
      and (b.due_date between (now() at time zone g.timezone)::date + least(1, s.due_soon_days)
                          and (now() at time zone g.timezone)::date + s.due_soon_days
        or b.due_date between (now() at time zone g.timezone)::date - 3
                          and (now() at time zone g.timezone)::date - 1)
  loop
    begin
      if r.due_date < r.today then
        perform private.notify_member(r.gym_id, r.gym_member_id, 'invoice_overdue.v1',
          jsonb_build_object('gym_name', r.gym_name, 'due_date', r.due_date),
          'overdue:' || r.invoice_id);
      else
        perform private.notify_member(r.gym_id, r.gym_member_id, 'invoice_due_soon.v1',
          jsonb_build_object('gym_name', r.gym_name, 'due_date', r.due_date),
          'due_soon:' || r.invoice_id);
      end if;
      v_n := v_n + 1;
    exception when others then
      v_err := v_err + 1;
      v_last := sqlerrm;
    end;
  end loop;
  perform private.job_finish(v_run, v_n, v_err, v_last);
end $$;

call private.apply_grants();
