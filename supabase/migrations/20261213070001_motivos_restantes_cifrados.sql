-- D13 · Los motivos que faltaban, cifrados (decisión del dueño, 13/12/2026; sigue a 20261213040001).
-- Desvincular una cuenta, cambiar el número de socio y ajustar una cuota (panel del gimnasio); cambiar el plan, la
-- prueba, el precio especial, el grupo beta y el estado de un gimnasio, anular una factura SaaS y guardar una opción
-- de "Qué construimos después" (Admin). La Server Action cifra (@gymbros/crypto, propósito staff_text), la RPC
-- rechaza lo que no tiene forma de sobre y la tabla y la auditoría guardan el cifrado tal cual.
-- Las marcas del sistema siguen en claro: "Recargo automático por mora" (invoice_adjustments) y
-- "Cambio desde Planes (sin motivo)" (Planes de la Admin, que no pide motivo).
-- Lo viejo en claro lo cifra `pnpm rotate-keys`; hasta entonces la Admin lo muestra tal cual.

-- -----------------------------------------------------------------------------
-- 1. El cifrado es más largo que el texto: los topes pasan al del cifrado (como en 20261213040001).
--    El mínimo de cada motivo lo valida la Server Action antes de cifrar.
-- -----------------------------------------------------------------------------
alter table public.invoice_adjustments drop constraint invoice_adjustments_reason_check,
  add constraint invoice_adjustments_reason_check check (char_length(reason) <= 3000);
alter table public.gym_status_events drop constraint gym_status_events_reason_check,
  add constraint gym_status_events_reason_check check (char_length(btrim(reason)) between 5 and 3000);

-- -----------------------------------------------------------------------------
-- 2. Ajustes de cuota e historial de estados son inmutables: la herramienta de llaves (secret key) solo cifra o
--    recifra el motivo, como en pagos y anulaciones. saas_invoices no tiene guardián: rotate.mts la actualiza igual.
-- -----------------------------------------------------------------------------
drop trigger invoice_adjustments_immutable on public.invoice_adjustments;
create trigger invoice_adjustments_immutable before update or delete on public.invoice_adjustments
  for each row execute function private.forbid_change_except_staff_text('reason');
drop trigger gym_status_events_immutable on public.gym_status_events;
create trigger gym_status_events_immutable before update or delete on public.gym_status_events
  for each row execute function private.forbid_change_except_staff_text('reason');

-- -----------------------------------------------------------------------------
-- 3. Copia de 20261213060002: el guardián de la auditoría suma las acciones nuevas. Las dos excepciones quedan:
--    la purga de más de un año y el recifrado. La lista es la misma que recorre tools/keys/rotate.mts.
-- -----------------------------------------------------------------------------
create or replace function private.audit_logs_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- La purga nocturna (job_purge_audit_logs): solo filas de más de un año.
  if tg_op = 'DELETE'
     and current_setting('gymbros.purge_audit_logs', true) = 'on'
     and old.occurred_at < now() - interval '1 year' then
    return old;
  end if;
  -- tools/keys/rotate.mts: con la secret key, solo el motivo de estas acciones y solo hacia otro cifrado.
  if tg_op = 'UPDATE' and current_user = 'service_role'
     and old.reason is not null
     and old.action in ('payment.void', 'invoice.void', 'membership.cancel', 'member.archive',
                        'admin.access_grant', 'admin.reveal_phone',
                        'member.unlink', 'member.number', 'admin.gym_plan', 'admin.gym_trial', 'admin.gym_price',
                        'admin.early_access', 'admin.gym_status', 'admin.saas_invoice_void', 'admin.roadmap_option')
     and private.is_staff_text(new.reason, 500)
     and (to_jsonb(new) - 'reason') = (to_jsonb(old) - 'reason') then
    return new;
  end if;
  raise exception 'IMMUTABLE_ROW' using errcode = 'P0001',
    detail = format('%s no admite %s', tg_table_name, tg_op);
end $$;

-- -----------------------------------------------------------------------------
-- 4. RPC: copias de su última versión (las de la Admin, con assert_recent_totp de 20261213050003).
-- -----------------------------------------------------------------------------

-- Copia de 20261213050003 (public.admin_set_gym_status): solo cambia la validación del motivo y que se guarda el cifrado tal cual.
create or replace function public.admin_set_gym_status(p_gym_id uuid, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_from  text;
  v_owner uuid;
  v_creator uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  perform private.assert_recent_totp();
  if p_status is null or p_status not in ('active', 'suspended', 'closed') then perform private.fail('INVALID_INPUT', 'status'); end if;
  if p_reason is null or not private.is_staff_text(p_reason, 500) then perform private.fail('INVALID_INPUT', 'reason'); end if;

  select status, created_by into v_from, v_creator from public.gyms where id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_from = p_status then return; end if;
  -- Cerrado no ocupa el lugar Gratis de quien lo creó: al reabrirlo no puede quedar con dos en Gratis o en prueba.
  if v_from = 'closed'
     and exists (select 1 from public.gym_saas_subscriptions s
                  where s.gym_id = p_gym_id and (s.plan_code = 'free' or s.status = 'trialing') and s.status <> 'cancelled')
     and private.free_slot_taken(v_creator, p_gym_id) then
    perform private.fail('FREE_PLAN_ALREADY_USED');
  end if;

  update public.gyms set status = p_status where id = p_gym_id;
  insert into public.gym_status_events (gym_id, from_status, to_status, reason, actor_id)
  values (p_gym_id, v_from, p_status, p_reason, (select auth.uid()));
  perform private.audit('admin.gym_status', p_gym_id, 'gym', p_gym_id, p_reason,
                        jsonb_build_object('from', v_from, 'to', p_status), 'platform');

  -- Un gimnasio cerrado no manda nada más: lo que quedó en cola se saltea. El aviso del cierre se encola después.
  -- Salvo los avisos al dueño que no dependen de que siga abierto: que soporte entró a sus datos y un cambio de estado.
  if p_status = 'closed' then
    update public.notification_deliveries set status = 'skipped'
     where gym_id = p_gym_id and status = 'pending'
       and template not in ('support_access.v1', 'gym_status_changed.v1');
  end if;

  for v_owner in select user_id from public.gym_staff where gym_id = p_gym_id and role = 'owner' and status = 'active' loop
    perform private.notify_user(v_owner, p_gym_id, 'gym_status_changed.v1',
                                jsonb_build_object('status', p_status),
                                'gym_status:' || p_gym_id || ':' || extract(epoch from now())::bigint || ':' || v_owner);
  end loop;
end $$;

-- Copia de 20261209020005 (public.add_invoice_adjustment): solo cambia la validación del motivo y que se guarda el cifrado tal cual.
create or replace function public.add_invoice_adjustment(
  p_gym_id uuid, p_invoice_id uuid, p_kind text, p_amount numeric, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_member uuid;
  v_balance numeric;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_kind is null or p_kind not in ('discount', 'correction') then
    perform private.fail('INVALID_INPUT', 'kind');
  end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 9999999999.99 or p_amount <> round(p_amount, 2) then
    perform private.fail('INVALID_INPUT', 'amount');
  end if;
  if p_kind = 'discount' and p_amount > 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;
  if p_reason is null or not private.is_staff_text(p_reason, 300) then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  select i.gym_member_id into v_member
    from public.invoices i
   where i.id = p_invoice_id and i.gym_id = p_gym_id and i.voided_at is null
   for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  select b.balance into v_balance from public.invoice_balances b
   where b.invoice_id = p_invoice_id and b.gym_id = p_gym_id;
  if v_balance + p_amount < 0 then perform private.fail('DISCOUNT_EXCEEDS_BALANCE'); end if;

  insert into public.invoice_adjustments (gym_id, invoice_id, kind, amount, reason, created_by)
  values (p_gym_id, p_invoice_id, p_kind, p_amount, p_reason, (select auth.uid()));

  perform private.apply_member_credit(p_gym_id, v_member);

  -- Auditoría sin montos (AGENTS.md §2.6).
  perform private.audit('invoice.adjust', p_gym_id, 'invoice', p_invoice_id, null,
                        jsonb_build_object('kind', p_kind));
end $$;

-- Copia de 20261213050003 (public.admin_change_gym_plan): solo cambia la validación del motivo y que se guarda el cifrado tal cual.
create or replace function public.admin_change_gym_plan(p_gym_id uuid, p_plan_code text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_from   text;
  v_status text;
  v_use    integer;
  v_max    integer;
  v_old_price numeric(12,2);
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  perform private.assert_recent_totp();
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or not private.is_staff_text(p_reason, 500) then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_plan_code is null or not exists (select 1 from public.saas_plans where code = p_plan_code) then
    perform private.fail('NOT_FOUND', 'plan');
  end if;

  select plan_code, status, price_override into v_from, v_status, v_old_price
    from public.gym_saas_subscriptions where gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  -- El precio especial se negoció para el plan anterior: con el mismo plan se queda.
  if v_from = p_plan_code then v_old_price := null; end if;

  if v_status = 'trialing' then
    update public.gym_saas_subscriptions
       set plan_code = p_plan_code, status = 'active', trial_ends_on = null,
           current_period_start = private.gym_today(p_gym_id),
           price_override = case when plan_code = p_plan_code then price_override end
     where gym_id = p_gym_id;
  elsif v_from <> p_plan_code then
    update public.gym_saas_subscriptions
       set plan_code = p_plan_code, current_period_start = private.gym_today(p_gym_id), price_override = null
     where gym_id = p_gym_id;
  end if;

  v_use := private.gym_active_member_count(p_gym_id);
  select max_active_members into v_max from public.saas_plans where code = p_plan_code;

  perform private.audit('admin.gym_plan', p_gym_id, 'gym', p_gym_id, p_reason,
                        jsonb_strip_nulls(jsonb_build_object('from', v_from, 'to', p_plan_code, 'active_members', v_use,
                                                             'trial_ended', v_status = 'trialing',
                                                             'price_override_cleared', v_old_price)), 'platform');

  -- Si el plan nuevo tiene menos lugares que el uso actual, se aplica igual y se avisa.
  return jsonb_build_object(
    'plan_code', p_plan_code,
    'active_members', v_use,
    'max_active_members', v_max,
    'over_limit', v_max is not null and v_use > v_max,
    'price_override_cleared', v_old_price is not null
  );
end $$;

-- Copia de 20261213050003 (public.admin_extend_trial): solo cambia la validación del motivo y que se guarda el cifrado tal cual.
create or replace function public.admin_extend_trial(p_gym_id uuid, p_until date, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_before date;
  v_status text;
begin
  perform private.assert_platform_role(array['superadmin', 'finance', 'support']);
  perform private.assert_recent_totp();
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or not private.is_staff_text(p_reason, 500) then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_until is null or p_until < private.gym_today(p_gym_id) then
    perform private.fail('INVALID_INPUT', 'until');
  end if;

  select trial_ends_on, status into v_before, v_status from public.gym_saas_subscriptions where gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_status <> 'trialing' then perform private.fail('NOT_IN_TRIAL'); end if;

  update public.gym_saas_subscriptions set trial_ends_on = p_until where gym_id = p_gym_id;

  perform private.audit('admin.gym_trial', p_gym_id, 'gym', p_gym_id, p_reason,
                        jsonb_build_object('from', v_before, 'to', p_until), 'platform');
  return jsonb_build_object('trial_ends_on', p_until);
end $$;

-- Copia de 20261213050003 (public.admin_set_price_override): solo cambia la validación del motivo y que se guarda el cifrado tal cual.
create or replace function public.admin_set_price_override(p_gym_id uuid, p_price numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_before numeric(12,2);
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  perform private.assert_recent_totp();
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or not private.is_staff_text(p_reason, 500) then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_price is not null and (p_price < 0 or p_price > 100000000) then
    perform private.fail('INVALID_INPUT', 'price');
  end if;

  select price_override into v_before from public.gym_saas_subscriptions where gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  update public.gym_saas_subscriptions
     set price_override = p_price,
         current_period_start = case when price_override is distinct from p_price
                                     then private.gym_today(p_gym_id) else current_period_start end
   where gym_id = p_gym_id;

  perform private.audit('admin.gym_price', p_gym_id, 'gym', p_gym_id, p_reason,
                        jsonb_build_object('from', v_before, 'to', p_price), 'platform');
  return jsonb_build_object('price_override', p_price);
end $$;

-- Copia de 20261209040004 (public.admin_void_saas_invoice): solo cambia la validación del motivo y que se guarda el cifrado tal cual.
create or replace function public.admin_void_saas_invoice(p_invoice_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_gym uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or not private.is_staff_text(p_reason, 300) then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  select gym_id, voided_at into v_gym from public.saas_invoices where id = p_invoice_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if exists (select 1 from public.saas_invoices where id = p_invoice_id and voided_at is not null) then
    perform private.fail('ALREADY_VOIDED');
  end if;
  -- saas_payments no se borra ni se anula: una factura anulada con pagos dejaba plata cobrada sin factura.
  if exists (select 1 from public.saas_payments where saas_invoice_id = p_invoice_id) then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  update public.saas_invoices
     set voided_at = now(), void_reason = p_reason
   where id = p_invoice_id;

  perform private.audit('admin.saas_invoice_void', v_gym, 'saas_invoice', p_invoice_id, p_reason, '{}'::jsonb, 'platform');
end $$;

-- Copia de 20261112000002 (public.set_member_number): solo cambia la validación del motivo y que se guarda el cifrado tal cual.
create or replace function public.set_member_number(
  p_gym_id uuid, p_member_id uuid, p_number integer, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old integer;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  if p_number is null or p_number not between 1 and 9999999 then perform private.fail('INVALID_INPUT', 'number'); end if;
  if p_reason is null or not private.is_staff_text(p_reason, 300) then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  perform 1 from public.gyms where id = p_gym_id for update;
  select m.member_number into v_old from public.gym_members m where m.id = p_member_id and m.gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_old = p_number then return; end if;
  if exists (select 1 from public.gym_members m where m.gym_id = p_gym_id and m.member_number = p_number) then
    perform private.fail('MEMBER_NUMBER_TAKEN');
  end if;

  update public.gym_members set member_number = p_number where id = p_member_id;
  update public.gyms set next_member_number = greatest(next_member_number, p_number + 1) where id = p_gym_id;
  perform private.audit('member.number', p_gym_id, 'gym_member', p_member_id, p_reason,
                        jsonb_build_object('from', v_old, 'to', p_number));
end $$;

-- Copia de 20261213050003 (public.admin_set_early_access): solo cambia la validación del motivo y que se guarda el cifrado tal cual.
create or replace function public.admin_set_early_access(p_gym_id uuid, p_enabled boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_from boolean;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  perform private.assert_recent_totp();
  if p_enabled is null then perform private.fail('INVALID_INPUT', 'enabled'); end if;
  if p_reason is null or not private.is_staff_text(p_reason, 500) then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  select s.early_access into v_from from public.gym_saas_subscriptions s where s.gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_from = p_enabled then return; end if;

  update public.gym_saas_subscriptions set early_access = p_enabled where gym_id = p_gym_id;
  perform private.audit('admin.early_access', p_gym_id, 'gym', p_gym_id, p_reason,
                        jsonb_build_object('enabled', p_enabled), 'platform');
end $$;

-- Copia de 20261123000003 (public.admin_save_roadmap_option): solo cambia la validación del motivo y que se guarda el cifrado tal cual.
create or replace function public.admin_save_roadmap_option(
  p_id uuid, p_title text, p_description text, p_active boolean, p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_title text := btrim(p_title);
  v_desc  text := nullif(btrim(p_description), '');
begin
  perform private.assert_platform_role(array['superadmin']);
  if v_title is null or char_length(v_title) not between 3 and 80 then perform private.fail('INVALID_INPUT', 'title'); end if;
  if char_length(v_desc) > 240 then perform private.fail('INVALID_INPUT', 'description'); end if;
  if p_active is null then perform private.fail('INVALID_INPUT', 'active'); end if;
  if p_reason is null or not private.is_staff_text(p_reason, 500) then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  -- Dos altas a la vez pasarían el conteo las dos (quedarían 9): una por vez.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('roadmap_options'));

  if p_id is null then
    insert into public.roadmap_options (title, description, active, sort_order, created_by)
    values (v_title, v_desc, p_active,
            (select coalesce(max(o.sort_order), 0) + 1 from public.roadmap_options o), (select auth.uid()))
    returning id into v_id;
  else
    update public.roadmap_options o
       set title = v_title, description = v_desc, active = p_active
     where o.id = p_id
    returning o.id into v_id;
    if v_id is null then perform private.fail('NOT_FOUND'); end if;
  end if;

  if (select count(*) from public.roadmap_options o where o.active) > 8 then
    perform private.fail('ROADMAP_FULL');
  end if;

  perform private.audit('admin.roadmap_option', null, 'roadmap_option', v_id, p_reason,
                        jsonb_build_object('created', p_id is null, 'active', p_active), 'platform');
  return v_id;
end $$;

-- Copia de 20261209140001 (public.unlink_gym_member): solo cambia la validación del motivo y que se guarda el cifrado tal cual.
create or replace function public.unlink_gym_member(p_gym_id uuid, p_member_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user      uuid;
  v_cancelled integer;
  v_phone     boolean;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_not_suspended(p_gym_id);
  if p_member_id is null then perform private.fail('INVALID_INPUT', 'member_id'); end if;
  if p_reason is not null and not private.is_staff_text(p_reason, 300) then perform private.fail('INVALID_INPUT', 'reason'); end if;

  -- El gimnasio primero, como request/resolve_member_transfer: no se cruza con aceptar un pase al mismo tiempo.
  perform 1 from public.gyms g where g.id = p_gym_id for update;
  select m.user_id, m.phone_from_account into v_user, v_phone from public.gym_members m
   where m.id = p_member_id and m.gym_id = p_gym_id
   for update;
  if v_user is null then perform private.fail('NOT_FOUND', 'gym_member_linked'); end if;

  -- El teléfono que copió la cuenta que se va no queda en la ficha: no era el del socio. El de recepción queda.
  update public.gym_members m
     set user_id = null, phone_from_account = false,
         phone_encrypted = case when v_phone then null else m.phone_encrypted end,
         phone_hmac      = case when v_phone then null else m.phone_hmac end,
         phone_hint      = case when v_phone then null else m.phone_hint end
   where m.id = p_member_id;

  -- Un pase pendiente espera que lo acepte esa cuenta desde la app: ya no es de ella.
  update public.member_transfers set status = 'cancelled', resolved_at = now()
   where from_gym_id = p_gym_id and from_member_id = p_member_id and status = 'pending';
  get diagnostics v_cancelled = row_count;

  perform private.audit('member.unlink', p_gym_id, 'gym_member', p_member_id, p_reason,
                        jsonb_build_object('user_id', v_user, 'cancelled_transfers', v_cancelled, 'phone_cleared', v_phone));
end $$;

call private.apply_grants();
