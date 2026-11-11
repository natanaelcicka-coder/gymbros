-- Arreglos de la auditoría del 11/11/2026. Cada función reemplaza a su versión anterior completa.

-- 3. Plan de día fijo: el primer período puede empezar antes del alta (y antes del primer precio del plan).
--    El precio se busca a la fecha más tardía entre el inicio del período y el alta del socio.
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
begin
  select * into m from public.memberships where id = p_membership_id for update;
  if not found or m.status <> 'active' then
    return 0;
  end if;
  select * into pl from public.gym_plans where id = m.plan_id;
  select s.invoice_lead_days into v_lead from public.gym_settings s where s.gym_id = m.gym_id;
  v_today := private.gym_today(m.gym_id);

  loop
    v_loops := v_loops + 1;
    exit when v_loops > 36;                                   -- tope de seguridad
    v_start := private.period_start(m.anchor_date, pl.period_unit, pl.period_count, m.periods_emitted);
    exit when v_start > v_today + v_lead;
    exit when m.cancel_effective_date is not null and v_start >= m.cancel_effective_date;
    v_end := private.period_start(m.anchor_date, pl.period_unit, pl.period_count, m.periods_emitted + 1);

    -- Períodos que empiezan dentro de una pausa no se cobran
    if not (m.paused_from is not null and v_start >= m.paused_from and v_start < m.paused_until) then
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

  update public.memberships set periods_emitted = m.periods_emitted where id = m.id;
  if v_emitted > 0 then
    perform private.apply_member_credit(m.gym_id, m.gym_member_id);
  end if;
  return v_emitted;
end $$;

-- 2. Las cuotas se emiten días antes de que empiece el período. Una baja o una pausa cargada en esos días
--    anula las cuotas sin pagos de los períodos que ya no corresponden.
create or replace function private.void_unpaid_invoices(
  p_membership_id uuid, p_from date, p_until date, p_reason text
) returns void language sql security definer set search_path = '' as $$
  update public.invoices i
     set voided_at = now(), void_reason = p_reason
   where i.membership_id = p_membership_id
     and i.voided_at is null
     and i.period_start >= p_from
     and (p_until is null or i.period_start < p_until)
     and not exists (
       select 1 from public.payment_allocations pa
        where pa.invoice_id = i.id
          and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)
     );
$$;

create or replace function public.pause_membership(
  p_gym_id uuid, p_membership_id uuid, p_from date, p_until date
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  -- Mismo orden de bloqueo que el cobro: primero la ficha del socio, después la membresía.
  perform 1 from public.gym_members gm
   where gm.id = (select m.gym_member_id from public.memberships m where m.id = p_membership_id and m.gym_id = p_gym_id)
     for update;
  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_from is null or p_from < v_today then perform private.fail('INVALID_INPUT', 'from'); end if;
  if p_until is null or p_until <= p_from then perform private.fail('INVALID_INPUT', 'until'); end if;
  if p_until - p_from > 180 then perform private.fail('INVALID_INPUT', 'too_long'); end if;
  -- Una pausa ya empezada no se pisa: se reanuda primero.
  if v_ms.paused_from is not null and v_ms.paused_from <= v_today then
    perform private.fail('ALREADY_EXISTS', 'pause');
  end if;

  update public.memberships
     set paused_from = p_from, paused_until = p_until
   where id = p_membership_id;
  perform private.void_unpaid_invoices(p_membership_id, p_from, p_until, 'Pausa del plan');

  perform private.audit('membership.pause', p_gym_id, 'membership', p_membership_id);
end $$;

create or replace function public.cancel_membership(
  p_gym_id uuid, p_membership_id uuid, p_effective_date date, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
  v_name  text;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  perform 1 from public.gym_members gm
   where gm.id = (select m.gym_member_id from public.memberships m where m.id = p_membership_id and m.gym_id = p_gym_id)
     for update;
  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_effective_date is null or p_effective_date < greatest(v_today, v_ms.start_date) then
    perform private.fail('INVALID_INPUT', 'effective_date');
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 300 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  -- Las cuotas pagadas o del período en curso quedan; las de períodos posteriores a la baja sin pagos se anulan.
  update public.memberships
     set cancel_effective_date = p_effective_date,
         cancel_reason = btrim(p_reason),
         cancelled_by = (select auth.uid()),
         status = case when p_effective_date <= v_today then 'ended' else status end,
         ended_at = case when p_effective_date <= v_today then now() else ended_at end
   where id = p_membership_id;
  perform private.void_unpaid_invoices(p_membership_id, p_effective_date, null, 'Baja del plan');

  select p.name into v_name from public.gym_plans p where p.id = v_ms.plan_id;
  perform private.notify_member(
    p_gym_id, v_ms.gym_member_id, 'membership_cancelled.v1',
    jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = p_gym_id),
                       'plan_name', v_name, 'effective_date', p_effective_date),
    'membership_cancel:' || p_membership_id);

  perform private.audit('membership.cancel', p_gym_id, 'membership', p_membership_id, btrim(p_reason));
end $$;

-- 10. Un aumento que empieza dentro de la ventana de emisión no se cobraría: esas cuotas ya salieron.
create or replace function private.assert_price_date(p_gym_id uuid, p_valid_from date)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_valid_from is null or p_valid_from <= private.gym_today(p_gym_id) then
    perform private.fail('INVALID_INPUT', 'valid_from');
  end if;
  if p_valid_from <= private.gym_today(p_gym_id)
       + (select s.invoice_lead_days from public.gym_settings s where s.gym_id = p_gym_id) then
    perform private.fail('PRICE_IN_LEAD_WINDOW');
  end if;
end $$;

create or replace function public.preview_price_increase(
  p_gym_id uuid, p_plan_ids uuid[], p_percent numeric, p_valid_from date, p_round_to numeric default 1
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_plan uuid;
  v_old  numeric;
  v_new  numeric;
  v_out  jsonb := '[]'::jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);

  if p_plan_ids is null or array_length(p_plan_ids, 1) is null then perform private.fail('INVALID_INPUT', 'plans'); end if;
  if p_percent is null or p_percent < -50 or p_percent > 300 then perform private.fail('INVALID_INPUT', 'percent'); end if;
  perform private.assert_price_date(p_gym_id, p_valid_from);
  if coalesce(p_round_to, 1) not in (1, 10, 100, 500, 1000) then perform private.fail('INVALID_INPUT', 'round_to'); end if;

  foreach v_plan in array p_plan_ids loop
    select pr.amount into v_old from public.gym_plan_prices pr
     where pr.gym_id = p_gym_id and pr.plan_id = v_plan and pr.valid_from <= p_valid_from - 1
     order by pr.valid_from desc limit 1;
    if v_old is null then perform private.fail('NO_PRICE'); end if;

    v_new := round(v_old * (1 + p_percent / 100) / p_round_to) * p_round_to;
    v_out := v_out || jsonb_build_object(
      'plan_id', v_plan,
      'plan_name', (select p.name from public.gym_plans p where p.id = v_plan),
      'old_amount', v_old,
      'new_amount', v_new
    );
  end loop;

  return v_out;
end $$;

create or replace function public.schedule_price_increase(
  p_gym_id uuid, p_plan_ids uuid[], p_percent numeric, p_valid_from date,
  p_round_to numeric default 1, p_notify boolean default true
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  v_plan    uuid;
  v_old     numeric;
  v_new     numeric;
  v_price   uuid;
  v_out     jsonb := '[]'::jsonb;
  v_member  record;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_plan_ids is null or array_length(p_plan_ids, 1) is null then perform private.fail('INVALID_INPUT', 'plans'); end if;
  if p_percent is null or p_percent < -50 or p_percent > 300 then perform private.fail('INVALID_INPUT', 'percent'); end if;
  perform private.assert_price_date(p_gym_id, p_valid_from);
  if coalesce(p_round_to, 1) not in (1, 10, 100, 500, 1000) then perform private.fail('INVALID_INPUT', 'round_to'); end if;

  foreach v_plan in array p_plan_ids loop
    if not exists (select 1 from public.gym_plans p where p.id = v_plan and p.gym_id = p_gym_id) then
      perform private.fail('NOT_FOUND', 'plan');
    end if;

    select amount into v_old from public.gym_plan_prices pr
     where pr.gym_id = p_gym_id and pr.plan_id = v_plan and pr.valid_from <= p_valid_from - 1
     order by pr.valid_from desc limit 1;
    if v_old is null then perform private.fail('NO_PRICE'); end if;

    -- redondeo al múltiplo de p_round_to más cercano
    v_new := round(v_old * (1 + p_percent / 100) / p_round_to) * p_round_to;
    if v_new <= 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;

    insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from, created_by)
    values (p_gym_id, v_plan, v_new, p_valid_from, v_uid)
    returning id into v_price;

    if coalesce(p_notify, true) then
      for v_member in
        select ms.gym_member_id from public.memberships ms
         where ms.gym_id = p_gym_id and ms.plan_id = v_plan and ms.status = 'active'
      loop
        perform private.notify_member(
          p_gym_id, v_member.gym_member_id, 'price_increase.v1',
          jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = p_gym_id),
                             'plan_name', (select p.name from public.gym_plans p where p.id = v_plan),
                             'amount', v_new, 'valid_from', p_valid_from),
          'price:' || v_price || ':' || v_member.gym_member_id);
      end loop;
    end if;

    v_out := v_out || jsonb_build_object('plan_id', v_plan, 'old_amount', v_old, 'new_amount', v_new);
  end loop;

  -- Auditoría sin montos (AGENTS.md §2.6).
  perform private.audit('plan.price_increase', p_gym_id, 'gym', p_gym_id, null,
                        jsonb_build_object('plans', array_length(p_plan_ids, 1), 'percent', p_percent));
  return v_out;
end $$;

-- 11. Anular una cuota bloquea primero la ficha del socio, como el cobro: si no, un pago simultáneo
--     puede quedar imputado a la cuota anulada.
create or replace function public.void_invoice(p_gym_id uuid, p_invoice_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 300 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  perform 1 from public.gym_members gm
   where gm.id = (select i.gym_member_id from public.invoices i where i.id = p_invoice_id and i.gym_id = p_gym_id)
     for update;
  perform 1 from public.invoices i
   where i.id = p_invoice_id and i.gym_id = p_gym_id and i.voided_at is null
     for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  -- Con pagos imputados primero hay que anular los pagos.
  if exists (
    select 1 from public.payment_allocations pa
     where pa.invoice_id = p_invoice_id and pa.gym_id = p_gym_id
       and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)
  ) then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  update public.invoices set voided_at = now(), void_reason = btrim(p_reason) where id = p_invoice_id;
  perform private.audit('invoice.void', p_gym_id, 'invoice', p_invoice_id, btrim(p_reason));
end $$;

-- 12. Un pago SaaS no puede superar el saldo de su factura: no hay forma de anularlo después.
create or replace function public.admin_register_saas_payment(
  p_invoice_id uuid, p_amount numeric, p_method text, p_paid_at timestamptz,
  p_reference text, p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_gym    uuid;
  v_voided timestamptz;
  v_id     uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then perform private.fail('INVALID_INPUT', 'amount'); end if;
  if p_method is null or p_method not in ('transfer', 'cash', 'mercadopago', 'other') then
    perform private.fail('INVALID_INPUT', 'method');
  end if;
  if p_idempotency_key is null then perform private.fail('INVALID_INPUT', 'key'); end if;
  if p_reference is not null and char_length(p_reference) > 120 then
    perform private.fail('INVALID_INPUT', 'reference');
  end if;

  select gym_id, voided_at into v_gym, v_voided from public.saas_invoices where id = p_invoice_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  -- Un reintento de un pago ya registrado sigue respondiendo "duplicado", aunque después se anule la factura.
  if exists (select 1 from public.saas_payments where idempotency_key = p_idempotency_key) then
    return jsonb_build_object('duplicate', true);
  end if;
  if v_voided is not null then perform private.fail('ALREADY_VOIDED'); end if;
  if p_amount > (select b.balance from public.saas_invoice_balances b where b.invoice_id = p_invoice_id) then
    perform private.fail('PAYMENT_EXCEEDS_BALANCE');
  end if;

  insert into public.saas_payments (saas_invoice_id, gym_id, amount, method, paid_at, reference, registered_by, idempotency_key)
  values (p_invoice_id, v_gym, p_amount, p_method, coalesce(p_paid_at, now()), p_reference,
          (select auth.uid()), p_idempotency_key)
  on conflict (idempotency_key) do nothing
  returning id into v_id;

  if v_id is null then
    return jsonb_build_object('duplicate', true);
  end if;

  perform private.audit('admin.saas_payment', v_gym, 'saas_invoice', p_invoice_id, null,
                        jsonb_build_object('payment_id', v_id), 'platform');
  return jsonb_build_object('payment_id', v_id, 'duplicate', false);
end $$;

-- 6 y 13. Facturas SaaS de la más nueva a la más vieja (la recién emitida aparece primero) y con un desempate
--         estable: muchas vencen el mismo día y, sin él, las páginas del CSV repetían o perdían facturas.
create or replace function public.admin_list_saas_invoices(
  p_status text default null, p_overdue boolean default null,
  p_limit integer default 50, p_offset integer default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_status is not null and p_status not in ('open', 'partial', 'paid', 'void') then
    perform private.fail('INVALID_INPUT', 'status');
  end if;
  if p_limit is null or p_limit not between 1 and 200 then perform private.fail('INVALID_INPUT', 'limit'); end if;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.due_date desc, t.invoice_id), '[]'::jsonb)
    into v_items
    from (
      select b.invoice_id, b.gym_id, g.name as gym_name, b.period_start, b.period_end, b.due_date,
             b.amount::text as amount, b.paid::text as paid, b.balance::text as balance,
             b.status, b.arca_cae
        from public.saas_invoice_balances b
        join public.gyms g on g.id = b.gym_id
       where (p_status is null or b.status = p_status)
         and (p_overdue is not true
              or (b.status in ('open', 'partial') and b.due_date < (now() at time zone g.timezone)::date))
       order by b.due_date desc, b.invoice_id
       limit p_limit offset coalesce(p_offset, 0)
    ) t;

  return v_items;
end $$;

-- 17. Si alguien carga el 9999999 (a mano o por planilla), el próximo automático se pasaba del máximo y
--     fallaban todas las altas. Ahí se usa el primer número libre.
create or replace function private.assign_member_number()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_next integer;
begin
  -- Bloquea la fila del gimnasio: dos altas simultáneas esperan su turno y no repiten número.
  select g.next_member_number into v_next from public.gyms g where g.id = new.gym_id for update;

  if new.member_number is null then
    -- Saltea los números que ya trajo una planilla.
    while exists (select 1 from public.gym_members m where m.gym_id = new.gym_id and m.member_number = v_next) loop
      v_next := v_next + 1;
    end loop;
    if v_next > 9999999 then
      select min(c.n) into v_next from (
        select 1 as n
         where not exists (select 1 from public.gym_members m where m.gym_id = new.gym_id and m.member_number = 1)
        union all
        select m.member_number + 1 from public.gym_members m
         where m.gym_id = new.gym_id and m.member_number < 9999999
           and not exists (select 1 from public.gym_members x
                            where x.gym_id = new.gym_id and x.member_number = m.member_number + 1)
      ) c;
    end if;
    new.member_number := v_next;
  end if;

  update public.gyms set next_member_number = greatest(next_member_number, new.member_number + 1)
   where id = new.gym_id;
  return new;
end $$;

-- 5. Una fila con "pagó hasta" de hace más de 31 días (o un plan sin precio a esa fecha) ya no tira abajo
--    toda la importación: la ficha se crea sin plan y el resultado la cuenta aparte.
create or replace function public.import_members_commit(p_gym_id uuid, p_import_id uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid      uuid := (select auth.uid());
  v_prev     public.member_imports%rowtype;
  v_total    integer;
  v_created  integer := 0;
  v_skipped  integer := 0;
  v_linked   integer := 0;
  v_limit    integer := 0;
  v_no_plan  integer := 0;
  v_rows     jsonb := '[]'::jsonb;
  r          jsonb;
  v_member   uuid;
  v_link     text;
  v_name     text;
  v_number   integer;
  v_plan     uuid;
  v_due      date;
  v_exists   boolean := false;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);
  if p_import_id is null then perform private.fail('INVALID_INPUT', 'import_id'); end if;

  -- Idempotencia: si este lote ya se aplicó, se devuelve el resultado guardado.
  select * into v_prev from public.member_imports mi where mi.id = p_import_id and mi.gym_id = p_gym_id;
  v_exists := found;  -- FOUND cambia en cada SELECT INTO: se guarda acá
  if v_exists and v_prev.result is not null then
    return v_prev.result;
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    perform private.fail('INVALID_INPUT', 'rows');
  end if;
  select jsonb_array_length(p_rows) into v_total;
  if v_total < 1 or v_total > 2000 then perform private.fail('INVALID_INPUT', 'rows'); end if;

  if not v_exists then
    insert into public.member_imports (id, gym_id, created_by, rows_total)
    values (p_import_id, p_gym_id, v_uid, v_total);
  end if;

  -- Primero las filas con número propio: así los números automáticos no les ganan el lugar.
  for r in select e.value from jsonb_array_elements(p_rows) e
            order by nullif(btrim(coalesce(e.value->>'member_number', '')), '') is null,
                     (e.value->>'row')::integer loop
    v_link := coalesce(r->>'decision', 'create');
    v_name := nullif(btrim(coalesce(r->>'display_name', '')), '');

    if v_link = 'skip' then
      v_skipped := v_skipped + 1;
      v_rows := v_rows || jsonb_build_object('row', (r->>'row')::integer, 'status', 'skipped');
      continue;
    end if;

    if v_link like 'link:%' then
      v_member := nullif(split_part(v_link, ':', 2), '')::uuid;
      if v_member is null or not exists (
        select 1 from public.gym_members m where m.id = v_member and m.gym_id = p_gym_id
      ) then
        perform private.fail('INVALID_INPUT', 'link');
      end if;
      v_linked := v_linked + 1;
      v_rows := v_rows || jsonb_build_object('row', (r->>'row')::integer, 'status', 'linked', 'gym_member_id', v_member);
      continue;
    end if;

    if v_name is null then perform private.fail('INVALID_INPUT', 'display_name'); end if;
    v_number := null;
    if nullif(btrim(coalesce(r->>'member_number', '')), '') is not null then
      if btrim(r->>'member_number') !~ '^[0-9]{1,7}$' or btrim(r->>'member_number')::integer < 1 then
        perform private.fail('INVALID_INPUT', 'member_number');
      end if;
      v_number := btrim(r->>'member_number')::integer;
      if exists (select 1 from public.gym_members m where m.gym_id = p_gym_id and m.member_number = v_number) then
        perform private.fail('MEMBER_NUMBER_TAKEN');
      end if;
    end if;

    insert into public.gym_members (gym_id, display_name, phone_encrypted, phone_hmac, phone_hint,
                                    email_encrypted, email_hmac, email_hint, source, created_by, member_number)
    values (p_gym_id, v_name, r->>'phone_enc', r->>'phone_hmac', r->>'phone_hint',
            r->>'email_enc', r->>'email_hmac', r->>'email_hint', 'import', v_uid, v_number)
    returning id into v_member;
    v_created := v_created + 1;

    v_plan := nullif(r->>'plan_id', '')::uuid;
    v_due  := nullif(r->>'next_due_date', '')::date;
    if v_plan is not null and v_due is not null then
      begin
        -- Reusa la RPC de membresías: emite la cuota, valida el plan y respeta su límite.
        perform public.create_membership(p_gym_id, v_member, v_plan, v_due);
      exception when others then
        if sqlerrm = 'PLAN_LIMIT_REACHED' then
          v_limit := v_limit + 1;
          v_rows := v_rows || jsonb_build_object('row', (r->>'row')::integer, 'status', 'limit_reached', 'gym_member_id', v_member);
          continue;
        elsif sqlerrm in ('INVALID_INPUT', 'NO_PRICE') then
          v_no_plan := v_no_plan + 1;
          v_rows := v_rows || jsonb_build_object('row', (r->>'row')::integer, 'status', 'no_plan', 'gym_member_id', v_member);
          continue;
        else
          raise;
        end if;
      end;
    end if;

    v_rows := v_rows || jsonb_build_object('row', (r->>'row')::integer, 'status', 'created', 'gym_member_id', v_member);
  end loop;

  update public.member_imports
     set rows_total = v_total, created_count = v_created, skipped_count = v_skipped,
         linked_count = v_linked, limit_reached_count = v_limit,
         result = jsonb_build_object('rows', v_rows, 'created', v_created, 'skipped', v_skipped,
                                     'linked', v_linked, 'limit_reached', v_limit, 'no_plan', v_no_plan)
   where id = p_import_id and gym_id = p_gym_id;

  perform private.audit('member.import', p_gym_id, 'member_imports', p_import_id, null,
                        jsonb_build_object('created', v_created, 'skipped', v_skipped,
                                           'linked', v_linked, 'limit_reached', v_limit, 'no_plan', v_no_plan));

  return (select result from public.member_imports where id = p_import_id);
end $$;

call private.apply_grants();
