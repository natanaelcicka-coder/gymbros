-- D13 · Textos libres del staff cifrados (decisión del dueño, 13/12/2026).
-- La nota de un pago, los motivos de una baja, de anular un pago o una cuota, de archivar una ficha y de un
-- acceso de emergencia, y la nota de un código de promoción llegan cifrados por el servidor (@gymbros/crypto,
-- propósito staff_text), igual que las notas de soporte. Las RPC rechazan lo que no tiene forma de sobre
-- cifrado: nadie guarda texto en claro llamándolas directo. La auditoría guarda el mismo cifrado.
-- Lo viejo en claro lo cifra `pnpm rotate-keys` (la llave no está en la base); hasta entonces la
-- lectura muestra lo que no tiene forma de cifrado tal cual. Las marcas del sistema ("Pausa del plan",
-- "Pase libre", "Baja del plan", "Cambio de plan") siguen en claro: la lógica las compara.

-- -----------------------------------------------------------------------------
-- 1. Forma del sobre: la misma que arma encryptField (v1:<llave>:<nonce 12 B>:<cifrado>:<tag 16 B>, base64url).
--    El tope es para p_max_chars caracteres de hasta 4 bytes: base64 suma 4/3 y el encabezado ~40.
-- -----------------------------------------------------------------------------
create or replace function private.is_staff_text(p_value text, p_max_chars integer)
returns boolean language sql immutable set search_path = '' as $$
  select p_value ~ '^v1:[a-z0-9]{1,16}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]+:[A-Za-z0-9_-]{22}$'
     and char_length(p_value) <= 64 + ceil(p_max_chars * 16 / 3.0);
$$;

-- -----------------------------------------------------------------------------
-- 2. El cifrado es más largo que el texto: los topes de largo pasan al del cifrado más largo (500 caracteres).
--    El mínimo de cada motivo lo valida la Server Action antes de cifrar.
-- -----------------------------------------------------------------------------
alter table public.payments drop constraint payments_notes_check,
  add constraint payments_notes_check check (char_length(notes) <= 3000);
alter table public.payment_voids drop constraint payment_voids_reason_check,
  add constraint payment_voids_reason_check check (char_length(btrim(reason)) between 5 and 3000);
alter table public.invoices drop constraint invoices_void_reason_check,
  add constraint invoices_void_reason_check check (char_length(void_reason) <= 3000);
alter table public.memberships drop constraint memberships_cancel_reason_check,
  add constraint memberships_cancel_reason_check check (char_length(cancel_reason) <= 3000);
alter table public.admin_access_grants drop constraint admin_access_grants_reason_check,
  add constraint admin_access_grants_reason_check check (char_length(btrim(reason)) between 10 and 3000);
alter table public.promo_codes drop constraint promo_codes_note_check,
  add constraint promo_codes_note_check check (char_length(note) <= 3000);
alter table public.audit_logs drop constraint audit_logs_reason_check,
  add constraint audit_logs_reason_check check (char_length(reason) <= 3000);

-- -----------------------------------------------------------------------------
-- 3. Pagos, anulaciones, auditoría y cuotas anuladas son inmutables. La única excepción: la herramienta de
--    llaves (secret key = rol service_role) cifra un texto viejo en claro o lo recifra con la llave nueva.
--    Solo cambia esa columna, solo si ya tenía valor y solo hacia un sobre cifrado. Argumentos: la columna y,
--    en la auditoría, las acciones cuyo motivo es un texto del staff (las demás siguen sin cambiar nunca).
-- -----------------------------------------------------------------------------
create or replace function private.forbid_change_except_staff_text()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and current_user = 'service_role'
     and to_jsonb(old) ->> tg_argv[0] is not null
     and (tg_nargs = 1 or to_jsonb(old) ->> 'action' = any (tg_argv[1:tg_nargs - 1]))
     and private.is_staff_text(to_jsonb(new) ->> tg_argv[0], 500)
     and (to_jsonb(new) - tg_argv[0]) = (to_jsonb(old) - tg_argv[0]) then
    return new;
  end if;
  raise exception 'IMMUTABLE_ROW' using errcode = 'P0001',
    detail = format('%s no admite %s', tg_table_name, tg_op);
end $$;

drop trigger payments_immutable on public.payments;
create trigger payments_immutable before update or delete on public.payments
  for each row execute function private.forbid_change_except_staff_text('notes');
drop trigger payment_voids_immutable on public.payment_voids;
create trigger payment_voids_immutable before update or delete on public.payment_voids
  for each row execute function private.forbid_change_except_staff_text('reason');
drop trigger audit_logs_immutable on public.audit_logs;
-- Las mismas acciones que recorre tools/keys/rotate.mts.
create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function private.forbid_change_except_staff_text('reason', 'payment.void', 'invoice.void',
    'membership.cancel', 'member.archive', 'admin.access_grant', 'admin.reveal_phone');

-- Copia de 20261209020001: suma la misma excepción para el motivo de una cuota anulada.
create or replace function private.invoices_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'IMMUTABLE_ROW' using errcode = 'P0001';
  end if;
  -- Cifrar un motivo viejo en claro o recifrarlo con otra llave (tools/keys): solo el motivo cambia.
  if current_user = 'service_role' and old.void_reason is not null
     and private.is_staff_text(new.void_reason, 500)
     and (to_jsonb(new) - 'void_reason') = (to_jsonb(old) - 'void_reason') then
    return new;
  end if;
  if old.voided_at is not null
     and not (old.void_reason in ('Pase libre', 'Pausa del plan')
              and new.voided_at is null and new.void_reason is null and new.voided_by is null) then
    raise exception 'IMMUTABLE_ROW' using errcode = 'P0001';
  end if;
  if (new.gym_id, new.gym_member_id, new.membership_id, new.period_index, new.period_start,
      new.period_end, new.due_date, new.amount, new.currency, new.plan_price_id, new.created_at)
     is distinct from
     (old.gym_id, old.gym_member_id, old.membership_id, old.period_index, old.period_start,
      old.period_end, old.due_date, old.amount, old.currency, old.plan_price_id, old.created_at)
  then
    raise exception 'IMMUTABLE_ROW' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- -----------------------------------------------------------------------------
-- 4. RPC: reciben el texto cifrado. Copias de su última versión; solo cambia la validación del texto y que
--    se guarda (y se audita) el cifrado tal cual llega.
-- -----------------------------------------------------------------------------

-- Copia de 20261125000002.
create or replace function public.register_payment(
  p_gym_id uuid, p_gym_member_id uuid, p_amount numeric, p_method text, p_paid_at timestamptz,
  p_idempotency_key uuid, p_reference text default null, p_notes text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id       uuid;
  v_currency text;
  v_prev     public.payments%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  if p_idempotency_key is null then perform private.fail('INVALID_INPUT', 'idempotency_key'); end if;
  if p_amount is null or p_amount <= 0 or p_amount > 9999999999.99 or p_amount <> round(p_amount, 2) then
    perform private.fail('INVALID_INPUT', 'amount');
  end if;
  if p_method is null or p_method not in ('cash', 'transfer', 'mercadopago_gym', 'card', 'other') then
    perform private.fail('INVALID_INPUT', 'method');
  end if;
  if p_paid_at is null or p_paid_at > now() + interval '5 minutes' or p_paid_at < now() - interval '400 days' then
    perform private.fail('INVALID_INPUT', 'paid_at');
  end if;
  if char_length(p_reference) > 120 then
    perform private.fail('INVALID_INPUT', 'text_too_long');
  end if;
  if p_notes is not null and not private.is_staff_text(p_notes, 500) then
    perform private.fail('INVALID_INPUT', 'notes');
  end if;

  -- Serializa por socio (pagos, anulaciones y emisión concurrentes)
  perform 1 from public.gym_members where id = p_gym_member_id and gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND', 'gym_member'); end if;

  select * into v_prev from public.payments where gym_id = p_gym_id and idempotency_key = p_idempotency_key;
  if found then
    -- La fecha no se compara: el formulario la recalcula en cada envío.
    if v_prev.gym_member_id <> p_gym_member_id or v_prev.amount <> p_amount or v_prev.method <> p_method then
      perform private.fail('IDEMPOTENCY_MISMATCH');
    end if;
    return v_prev.id;                          -- reintento: mismo resultado, sin duplicar
  end if;

  select currency into v_currency from public.gyms where id = p_gym_id;
  insert into public.payments (gym_id, gym_member_id, amount, currency, method, paid_at,
                               reference, notes, registered_by, idempotency_key)
  values (p_gym_id, p_gym_member_id, p_amount, v_currency, p_method, p_paid_at,
          nullif(btrim(p_reference), ''), p_notes, (select auth.uid()), p_idempotency_key)
  returning id into v_id;

  perform private.apply_member_credit(p_gym_id, p_gym_member_id);
  -- Sin montos en la auditoría: la Admin no debe ver el dinero de los gimnasios
  perform private.audit('payment.register', p_gym_id, 'payment', v_id);
  return v_id;
end $$;

-- Copia de 20261110000007.
create or replace function public.void_payment(p_gym_id uuid, p_payment_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_member uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);
  if p_reason is null or not private.is_staff_text(p_reason, 300) then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  select gym_member_id into v_member from public.payments where id = p_payment_id and gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND', 'payment'); end if;
  perform 1 from public.gym_members where id = v_member for update;

  if exists (select 1 from public.payment_voids where payment_id = p_payment_id) then
    perform private.fail('ALREADY_VOIDED');
  end if;
  insert into public.payment_voids (payment_id, gym_id, reason, voided_by)
  values (p_payment_id, p_gym_id, p_reason, (select auth.uid()));

  -- Las cuotas que pagaba quedan abiertas; si hay otro saldo a favor, se reimputa
  perform private.apply_member_credit(p_gym_id, v_member);
  perform private.audit('payment.void', p_gym_id, 'payment', p_payment_id, p_reason);
end $$;

-- Copia de 20261211000005.
create or replace function public.void_invoice(p_gym_id uuid, p_invoice_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_reason is null or not private.is_staff_text(p_reason, 300) then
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
  if coalesce((
    select sum(pa.amount) from public.payment_allocations pa
     where pa.invoice_id = p_invoice_id and pa.gym_id = p_gym_id
       and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)
  ), 0) > 0 then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  update public.invoices set voided_at = now(), void_reason = p_reason where id = p_invoice_id;
  perform private.audit('invoice.void', p_gym_id, 'invoice', p_invoice_id, p_reason);
end $$;

-- Copia de 20261209020006.
create or replace function public.cancel_membership(
  p_gym_id uuid, p_membership_id uuid, p_effective_date date, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
  v_name  text;
  v_released integer;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_not_suspended(p_gym_id);

  perform 1 from public.gym_members gm
   where gm.id = (select m.gym_member_id from public.memberships m where m.id = p_membership_id and m.gym_id = p_gym_id)
     for update;
  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_effective_date is null or p_effective_date < greatest(v_today, v_ms.start_date) then
    perform private.fail('INVALID_INPUT', 'effective_date');
  end if;
  if p_reason is null or not private.is_staff_text(p_reason, 300) then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  -- Una baja ya programada (también la de un cambio de plan) solo se adelanta: correrla para después
  -- volvería a emitir cuotas del plan viejo en períodos que ya cobra el nuevo.
  if v_ms.cancel_effective_date is not null and p_effective_date > v_ms.cancel_effective_date then
    perform private.fail('CANCEL_ALREADY_SCHEDULED');
  end if;
  -- Una cuota desde la fecha de baja con un pago cargado a mano (imputado al registrarlo) no se anularía
  -- y quedaría abierta para siempre. Se elige una baja posterior a ese período o se anula el pago.
  if exists (
    select 1 from public.invoices i
     where i.membership_id = p_membership_id
       and i.voided_at is null
       and i.period_start >= p_effective_date
       and exists (
         select 1 from public.payment_allocations pa
           join public.payments p on p.id = pa.payment_id
          where pa.invoice_id = i.id
            and pa.created_at <= p.created_at
            and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id))
  ) then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  -- Las cuotas del período en curso quedan; las de períodos posteriores a la baja se anulan.
  update public.memberships
     set cancel_effective_date = p_effective_date,
         cancel_reason = p_reason,
         cancelled_by = (select auth.uid()),
         status = case when p_effective_date <= v_today then 'ended' else status end,
         ended_at = case when p_effective_date <= v_today then now() else ended_at end
   where id = p_membership_id;

  -- Lo que queda imputado en esas cuotas lo puso el sistema con saldo a favor: vuelve a saldo a favor con
  -- una imputación contraria por pago y cuota.
  insert into public.payment_allocations (gym_id, payment_id, invoice_id, amount)
  select pa.gym_id, pa.payment_id, pa.invoice_id, -sum(pa.amount)
    from public.payment_allocations pa
    join public.invoices i on i.id = pa.invoice_id
   where i.membership_id = p_membership_id
     and i.voided_at is null
     and i.period_start >= p_effective_date
     and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)
   group by pa.gym_id, pa.payment_id, pa.invoice_id
  having sum(pa.amount) <> 0;
  get diagnostics v_released = row_count;

  perform private.void_unpaid_invoices(p_membership_id, p_effective_date, null, 'Baja del plan');
  -- El saldo devuelto paga primero otra deuda del socio, como cualquier saldo a favor.
  if v_released > 0 then
    perform private.apply_member_credit(p_gym_id, v_ms.gym_member_id);
  end if;

  select p.name into v_name from public.gym_plans p where p.id = v_ms.plan_id;
  perform private.notify_member(
    p_gym_id, v_ms.gym_member_id, 'membership_cancelled.v1',
    jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = p_gym_id),
                       'plan_name', v_name, 'effective_date', p_effective_date),
    -- Con la fecha en la clave: adelantar la baja es otro aviso; repetir la misma fecha no lo duplica.
    'membership_cancel:' || p_membership_id || ':' || p_effective_date);

  perform private.audit('membership.cancel', p_gym_id, 'membership', p_membership_id, p_reason,
                        jsonb_build_object('credit_allocations_released', v_released));
end $$;

-- Copia de 20261209050008: el motivo sigue siendo opcional (null).
create or replace function public.archive_gym_member(p_gym_id uuid, p_member_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_not_suspended(p_gym_id);
  if p_reason is not null and not private.is_staff_text(p_reason, 300) then perform private.fail('INVALID_INPUT', 'reason'); end if;

  if exists (select 1 from public.memberships ms
              where ms.gym_id = p_gym_id and ms.gym_member_id = p_member_id and ms.status = 'active') then
    perform private.fail('HAS_ACTIVE_MEMBERSHIP');
  end if;

  update public.gym_members set status = 'archived'
   where id = p_member_id and gym_id = p_gym_id and status = 'active';
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('member.archive', p_gym_id, 'gym_member', p_member_id, p_reason);
end $$;

-- Copia de 20261111000022. El aviso a los dueños lleva el cifrado: la app lo descifra al mostrarlo y al
-- mandar el mail. admin_reveal_user_phone audita el motivo del acceso, que ya es el cifrado.
create or replace function public.admin_open_access_grant(
  p_gym_id uuid, p_target_user_id uuid, p_data_scope text, p_reason text, p_minutes integer default 60
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_gym   text;
  v_owner uuid;
begin
  perform private.assert_platform_role(array['superadmin']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or not private.is_staff_text(p_reason, 500) then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_data_scope is null or p_data_scope not in ('contact', 'gym_detail') then
    perform private.fail('INVALID_INPUT', 'scope');
  end if;
  if p_minutes is null or p_minutes not between 1 and 60 then perform private.fail('INVALID_INPUT', 'minutes'); end if;
  if p_gym_id is null and p_target_user_id is null then perform private.fail('INVALID_INPUT', 'target'); end if;
  if p_gym_id is not null and not exists (select 1 from public.gyms where id = p_gym_id) then
    perform private.fail('NOT_FOUND', 'gym');
  end if;

  insert into public.admin_access_grants (staff_user_id, gym_id, target_user_id, data_scope, reason, approved_by, expires_at)
  values ((select auth.uid()), p_gym_id, p_target_user_id, p_data_scope, p_reason,
          (select auth.uid()), now() + make_interval(mins => p_minutes))
  returning id into v_id;

  if p_gym_id is not null then
    select name into v_gym from public.gyms where id = p_gym_id;
    for v_owner in
      select s.user_id from public.gym_staff s
       where s.gym_id = p_gym_id and s.role = 'owner' and s.status = 'active'
    loop
      perform private.notify_user(v_owner, p_gym_id, 'support_access.v1',
        jsonb_build_object('minutes', p_minutes, 'reason', p_reason, 'gym_name', v_gym),
        'support_access:' || v_id || ':' || v_owner);
    end loop;
  end if;

  if p_target_user_id is not null and (p_gym_id is null or p_target_user_id not in (
    select user_id from public.gym_staff where gym_id = p_gym_id and role = 'owner' and status = 'active'
  )) then
    perform private.notify_user(p_target_user_id, p_gym_id, 'support_access.v1',
      jsonb_build_object('minutes', p_minutes, 'reason', p_reason),
      'support_access:' || v_id || ':' || p_target_user_id);
  end if;

  perform private.audit('admin.access_grant', p_gym_id, 'access_grant', v_id, p_reason,
                        jsonb_build_object('scope', p_data_scope, 'minutes', p_minutes), 'platform');
  return v_id;
end $$;

-- Copia de 20261122000001.
create or replace function public.admin_create_promo_code(
  p_code text, p_kind text, p_plan_code text, p_free_days integer, p_percent_off integer,
  p_discount_months integer, p_expires_on date, p_max_redemptions integer, p_note text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_id   uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);

  if v_code !~ '^[A-Z0-9][A-Z0-9-]{2,30}[A-Z0-9]$' then perform private.fail('INVALID_INPUT', 'code'); end if;
  if p_kind is null or p_kind not in ('free_days', 'percent_off') then perform private.fail('INVALID_INPUT', 'kind'); end if;
  if p_kind = 'free_days' then
    -- Días gratis de un plan pago y vigente: los del plan Gratis no tienen sentido.
    if p_plan_code is null or p_plan_code = 'free'
       or not exists (select 1 from public.saas_plans sp where sp.code = p_plan_code and sp.active) then
      perform private.fail('INVALID_INPUT', 'plan_code');
    end if;
    if p_free_days is null or p_free_days not between 1 and 365 then perform private.fail('INVALID_INPUT', 'free_days'); end if;
  else
    if p_percent_off is null or p_percent_off not between 1 and 100 then perform private.fail('INVALID_INPUT', 'percent_off'); end if;
    if p_discount_months is null or p_discount_months not between 1 and 24 then
      perform private.fail('INVALID_INPUT', 'discount_months');
    end if;
  end if;
  if p_expires_on is not null and p_expires_on < (now() at time zone 'America/Argentina/Buenos_Aires')::date then
    perform private.fail('INVALID_INPUT', 'expires_on');
  end if;
  if p_max_redemptions is not null and p_max_redemptions not between 1 and 100000 then
    perform private.fail('INVALID_INPUT', 'max_redemptions');
  end if;
  if p_note is not null and not private.is_staff_text(p_note, 200) then perform private.fail('INVALID_INPUT', 'note'); end if;

  -- Los campos del otro tipo se ignoran: el formulario puede mandarlos todos.
  begin
    insert into public.promo_codes (code, kind, plan_code, free_days, percent_off, discount_months,
                                    expires_on, max_redemptions, note, created_by)
    values (v_code, p_kind,
            case when p_kind = 'free_days' then p_plan_code end,
            case when p_kind = 'free_days' then p_free_days end,
            case when p_kind = 'percent_off' then p_percent_off end,
            case when p_kind = 'percent_off' then p_discount_months end,
            p_expires_on, p_max_redemptions, p_note, (select auth.uid()))
    returning id into v_id;
  exception when unique_violation then
    perform private.fail('ALREADY_EXISTS');
  end;

  perform private.audit('admin.promo_create', null, 'promo_code', v_id, null,
                        jsonb_build_object('code', v_code, 'kind', p_kind), 'platform');
  return jsonb_build_object('id', v_id);
end $$;

call private.apply_grants();
