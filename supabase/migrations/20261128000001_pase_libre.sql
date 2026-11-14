-- Pase libre: el dueño le regala a un socio N meses de su plan (un sorteo, un canje). Mientras dura,
-- el socio entra y no se le emiten cuotas; al terminar, las cuotas vuelven a salir solas con el precio
-- del plan. Es lo opuesto a la pausa: misma mecánica de "este rango no se cobra", pero con acceso.

alter table public.memberships
  add column free_from  date,
  add column free_until date,
  add constraint memberships_free_pass_pair check ((free_from is null) = (free_until is null)),
  add constraint memberships_free_pass_range check (free_until is null or free_until > free_from);

-- -----------------------------------------------------------------------------
-- Otorgar. Solo el dueño: es plata que el gimnasio deja de cobrar.
-- Rango [p_from, p_from + p_months meses). Mismo criterio que la pausa para las cuotas ya emitidas:
-- sin pagos se anulan; con pagos vivos frena (primero se anula el pago o se arranca el pase después).
-- -----------------------------------------------------------------------------
create or replace function public.grant_free_pass(
  p_gym_id uuid, p_membership_id uuid, p_from date, p_months integer
) returns date language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
  v_until date;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  -- Mismo orden de bloqueo que el cobro: primero la ficha del socio, después la membresía.
  perform 1 from public.gym_members gm
   where gm.id = (select m.gym_member_id from public.memberships m where m.id = p_membership_id and m.gym_id = p_gym_id)
     for update;
  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_from is null or p_from < v_today then perform private.fail('INVALID_INPUT', 'from'); end if;
  if p_months is null or p_months not between 1 and 24 then perform private.fail('INVALID_INPUT', 'months'); end if;
  -- Con la baja pedida no hay plan al que volver a cobrar.
  if v_ms.cancel_effective_date is not null then perform private.fail('INVALID_INPUT', 'cancelling'); end if;
  -- Un pase vigente o programado no se pisa: se quita primero.
  if v_ms.free_until is not null and v_ms.free_until > v_today then
    perform private.fail('ALREADY_EXISTS', 'free_pass');
  end if;
  v_until := (p_from + make_interval(months => p_months))::date;

  if exists (
    select 1 from public.invoices i
     where i.membership_id = p_membership_id
       and i.voided_at is null
       and i.period_start >= p_from and i.period_start < v_until
       and exists (
         select 1 from public.payment_allocations pa
          where pa.invoice_id = i.id
            and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id))
  ) then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  update public.memberships set free_from = p_from, free_until = v_until where id = p_membership_id;
  perform private.void_unpaid_invoices(p_membership_id, p_from, v_until, 'Pase libre');

  perform private.audit('membership.free_pass', p_gym_id, 'membership', p_membership_id, null,
                        jsonb_build_object('from', p_from, 'until', v_until, 'months', p_months));
  return v_until;
end $$;

-- -----------------------------------------------------------------------------
-- Quitar. Un pase en curso termina hoy; uno que todavía no arrancó (o arrancó hoy) se borra.
-- atajo: un período que ya arrancó dentro del pase no se cobra para atrás (periods_emitted no retrocede);
-- si hace falta, se le carga a mano.
-- -----------------------------------------------------------------------------
create or replace function public.end_free_pass(p_gym_id uuid, p_membership_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found or v_ms.free_until is null or v_ms.free_until <= v_today then
    perform private.fail('NOT_FOUND');
  end if;

  if v_ms.free_from < v_today then
    update public.memberships set free_until = v_today where id = p_membership_id;
  else
    update public.memberships set free_from = null, free_until = null where id = p_membership_id;
  end if;
  perform private.emit_invoices_for_membership(p_membership_id);

  perform private.audit('membership.free_pass_end', p_gym_id, 'membership', p_membership_id);
end $$;

-- Copia de 20261126000002: los períodos que empiezan dentro del pase libre tampoco se cobran.
create or replace function private.emit_invoices_for_membership(p_membership_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  m        public.memberships%rowtype;
  pl       public.gym_plans%rowtype;
  v_lead   integer;
  v_today  date;
  v_start  date;
  v_end    date;
  v_price  public.gym_plan_prices%rowtype;
  v_emitted integer := 0;
  v_loops  integer := 0;
  v_initial integer;
begin
  select * into m from public.memberships where id = p_membership_id for update;
  if not found or m.status <> 'active' then
    return 0;
  end if;
  v_initial := m.periods_emitted;
  select * into pl from public.gym_plans where id = m.plan_id;
  select s.invoice_lead_days into v_lead from public.gym_settings s where s.gym_id = m.gym_id;
  v_today := private.gym_today(m.gym_id);

  loop
    v_loops := v_loops + 1;
    exit when v_loops > 36;                                   -- tope de seguridad
    v_start := private.period_start(m.anchor_date, pl.period_unit, pl.period_count, m.periods_emitted);
    exit when v_start > v_today + v_lead;
    -- Anticipación acotada al largo del período menos un día: nunca hay más de una cuota futura.
    exit when m.periods_emitted > 0
          and private.period_start(m.anchor_date, pl.period_unit, pl.period_count, m.periods_emitted - 1) >= v_today;
    exit when m.cancel_effective_date is not null and v_start >= m.cancel_effective_date;
    v_end := private.period_start(m.anchor_date, pl.period_unit, pl.period_count, m.periods_emitted + 1);

    -- Períodos que empiezan dentro de una pausa o de un pase libre no se cobran
    if not (m.paused_from is not null and v_start >= m.paused_from and v_start < m.paused_until)
       and not (m.free_from is not null and v_start >= m.free_from and v_start < m.free_until) then
      select * into v_price from public.gym_plan_prices
      where plan_id = m.plan_id and valid_from <= greatest(v_start, m.start_date)
      order by valid_from desc limit 1;
      if not found then
        perform private.fail('NO_PRICE', m.plan_id::text);
      end if;

      insert into public.invoices (gym_id, gym_member_id, membership_id, period_index, period_start,
                                   period_end, due_date, amount, currency, plan_price_id)
      values (m.gym_id, m.gym_member_id, m.id, m.periods_emitted, v_start,
              v_end, greatest(v_start, m.start_date), v_price.amount, v_price.currency, v_price.id)
      on conflict (membership_id, period_index) do nothing;
      v_emitted := v_emitted + 1;
    end if;

    m.periods_emitted := m.periods_emitted + 1;
  end loop;

  -- Sin avance no se escribe: no mueve updated_at ni genera una versión nueva de la fila.
  if m.periods_emitted <> v_initial then
    update public.memberships set periods_emitted = m.periods_emitted where id = m.id;
  end if;
  if v_emitted > 0 then
    perform private.apply_member_credit(m.gym_id, m.gym_member_id);
  end if;
  return v_emitted;
end $$;

-- Copia de 20261122000005: un socio con pase libre vigente o programado queda como estaba (se cuenta
-- con los pausados): pasarlo de plan le emitiría cuotas del plan nuevo durante el pase.
create or replace function public.move_plan_members(p_gym_id uuid, p_from_plan_id uuid, p_to_plan_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  v_today   date;
  v_from    public.gym_plans%rowtype;
  v_to      public.gym_plans%rowtype;
  v_gym     text;
  v_id      uuid;
  ms        public.memberships%rowtype;
  v_eff     date;
  v_anchor  date;
  v_first   date;
  v_end_now boolean;
  v_new     uuid;
  v_amount  numeric(12,2);
  v_moved   integer := 0;
  v_paused  integer := 0;
  v_cancel  integer := 0;
  v_dup     integer := 0;
  v_min     date;
  v_max     date;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  if p_from_plan_id is null then perform private.fail('INVALID_INPUT', 'from_plan'); end if;
  if p_to_plan_id is null then perform private.fail('INVALID_INPUT', 'to_plan'); end if;
  if p_from_plan_id = p_to_plan_id then perform private.fail('SAME_PLAN'); end if;
  perform private.rate_limit('move_plan_members:' || v_uid, 20, 3600);

  -- Mismo candado que create_membership: las altas y bajas de planes de este gimnasio esperan.
  perform 1 from public.gyms where id = p_gym_id for update;
  select * into v_from from public.gym_plans where id = p_from_plan_id and gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND', 'from_plan'); end if;
  select * into v_to from public.gym_plans where id = p_to_plan_id and gym_id = p_gym_id and active;
  if not found then perform private.fail('NOT_FOUND', 'to_plan'); end if;

  v_today := private.gym_today(p_gym_id);
  select g.name into v_gym from public.gyms g where g.id = p_gym_id;

  for v_id in
    select m.id from public.memberships m
     where m.gym_id = p_gym_id and m.plan_id = p_from_plan_id and m.status = 'active'
     order by m.id
  loop
    -- Mismo orden de bloqueo que el cobro y la baja: primero la ficha del socio, después la membresía.
    perform 1 from public.gym_members gm
     where gm.id = (select m.gym_member_id from public.memberships m where m.id = v_id) for update;
    select * into ms from public.memberships m where m.id = v_id and m.status = 'active' for update;
    continue when not found;

    if (ms.paused_from is not null and ms.paused_until > v_today) or ms.free_until > v_today then
      v_paused := v_paused + 1;
      continue;
    end if;
    if ms.cancel_effective_date is not null then
      v_cancel := v_cancel + 1;
      continue;
    end if;
    if exists (select 1 from public.memberships m
                where m.gym_member_id = ms.gym_member_id and m.plan_id = p_to_plan_id and m.status = 'active') then
      v_dup := v_dup + 1;
      continue;
    end if;

    -- Fin de la cobertura emitida: el inicio del primer período sin cuota, el mismo cálculo con el que
    -- emit_invoices_for_membership sigue emitiendo. Sin cuotas emitidas, la nueva arranca en la misma fecha de alta.
    v_eff := case when ms.periods_emitted = 0 then ms.start_date
                  else private.period_start(ms.anchor_date, v_from.period_unit, v_from.period_count, ms.periods_emitted)
             end;

    -- Ancla del plan nuevo, como en create_membership. Con día fijo cae antes de v_eff, y esos días ya los
    -- cobró el plan viejo: la primera cuota nueva va el próximo día fijo y el tramo del medio no se cobra
    -- dos veces (sin prorrateo, queda sin cargo). Sin cuotas emitidas no hubo cobro y queda como un alta.
    v_anchor := private.membership_anchor(v_eff, v_to.billing_anchor, v_to.fixed_day);
    if ms.periods_emitted > 0 and v_anchor < v_eff then
      v_anchor := (v_anchor + interval '1 month')::date;
    end if;
    v_first := greatest(v_anchor, v_eff);

    -- Precio del plan nuevo para la primera cuota: el mismo que va a tomar emit_invoices_for_membership.
    select pp.amount into v_amount from public.gym_plan_prices pp
     where pp.plan_id = p_to_plan_id and pp.valid_from <= v_first
     order by pp.valid_from desc limit 1;
    if not found then perform private.fail('NO_PRICE', p_to_plan_id::text); end if;

    -- La vieja: misma baja que cancel_membership con esa fecha. No hay cuotas desde esa fecha (son las que
    -- todavía no se emitieron), así que no se anula nada. Sin cuotas emitidas se cierra ya: con día fijo,
    -- seguir activa le emitiría el período del ancla, que empieza antes de la fecha de alta.
    v_end_now := ms.periods_emitted = 0 or v_eff <= v_today;
    update public.memberships
       set cancel_effective_date = v_eff,
           cancel_reason = 'Cambio de plan',
           cancelled_by = v_uid,
           status = case when v_end_now then 'ended' else status end,
           ended_at = case when v_end_now then now() else ended_at end
     where id = ms.id;

    -- La nueva: misma alta que create_membership (ancla según el plan nuevo y emisión inmediata si ya toca).
    -- El límite de socios no cambia: es el mismo socio activo.
    insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date, created_by)
    values (p_gym_id, ms.gym_member_id, p_to_plan_id, v_eff, v_anchor, v_uid)
    returning id into v_new;
    perform private.emit_invoices_for_membership(v_new);

    perform private.notify_member(
      p_gym_id, ms.gym_member_id, 'plan_changed.v1',
      jsonb_build_object('gym_name', v_gym, 'plan_name', v_to.name, 'amount', v_amount::text,
                         'effective_from', to_char(v_first, 'DD/MM')),
      'plan_changed:' || v_new);

    v_moved := v_moved + 1;
    v_min := least(v_min, v_eff);
    v_max := greatest(v_max, v_eff);
  end loop;

  perform private.audit('plan.move_members', p_gym_id, 'gym_plan', p_from_plan_id, null,
                        jsonb_build_object('to_plan_id', p_to_plan_id, 'moved', v_moved, 'skipped_paused', v_paused,
                                           'skipped_cancelling', v_cancel, 'skipped_duplicate', v_dup));

  return jsonb_build_object('moved', v_moved, 'skipped_paused', v_paused, 'skipped_cancelling', v_cancel,
                            'skipped_duplicate', v_dup, 'effective_from_min', v_min, 'effective_from_max', v_max);
end $$;

-- Copia de 20261118000001: la ficha muestra el pase libre de cada plan.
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
               'paused_from', ms.paused_from, 'paused_until', ms.paused_until,
               'free_from', ms.free_from, 'free_until', ms.free_until) order by ms.start_date desc)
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

-- Copia de 20261123000002: el socio ve su pase libre vigente o programado en Inicio.
create or replace function public.get_my_member_card(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_member public.gym_members%rowtype;
  v_today  date;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  select * into v_member from public.gym_members m
   where m.gym_id = p_gym_id and m.user_id = v_uid and m.status = 'active';
  -- Pedir el carnet de un gimnasio donde no sos socio es lo mismo que pedir el de otro.
  if not found then perform private.fail('FORBIDDEN'); end if;
  v_today := private.gym_today(p_gym_id);

  return (
    select jsonb_build_object(
      'gym_name', g.name,
      'slug', g.slug,
      'logo_path', g.logo_path,
      'member_number', v_member.member_number,
      'display_name', coalesce((select p.display_name from public.profiles p where p.user_id = v_uid), v_member.display_name),
      'avatar_path', (select p.avatar_path from public.profiles p where p.user_id = v_uid),
      'member_since', private.member_since(v_member.id),
      'today', v_today,
      'access_status', private.member_access_status(v_member.id),
      'plan_name', (
        select gp.name from public.memberships ms join public.gym_plans gp on gp.id = ms.plan_id
         where ms.gym_member_id = v_member.id and ms.status = 'active'
         order by ms.start_date desc limit 1),
      'next_due_date', (
        select min(b.due_date) from public.invoice_balances b
         where b.gym_member_id = v_member.id and b.status in ('open', 'partial')),
      'free_pass', (
        -- until es el primer día que se vuelve a cobrar.
        select jsonb_build_object('from', ms.free_from, 'until', ms.free_until,
                                  'months', extract(year from age(ms.free_until, ms.free_from))::int * 12
                                            + extract(month from age(ms.free_until, ms.free_from))::int)
          from public.memberships ms
         where ms.gym_member_id = v_member.id and ms.status = 'active' and ms.free_until > v_today
         order by ms.free_from limit 1),
      -- Sin custom_branding (Free), el carnet dice "Hecho con GymBrOS".
      'gymbros_mark', not private.gym_has_feature(p_gym_id, 'custom_branding')
    )
    from public.gyms g where g.id = p_gym_id
  );
end $$;

call private.apply_grants();
