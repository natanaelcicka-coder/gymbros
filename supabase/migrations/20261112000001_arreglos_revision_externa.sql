-- Arreglos de la revisión externa de T16–T45 (puntos 1 a 7). No edita migraciones anteriores.

-- 1. search_gym_members filtra "con deuda" y "apto por vencer" en SQL, para que la paginación cuente sobre el total.
--    Cambia la firma: se borra la anterior para no dejar dos versiones.
drop function if exists public.search_gym_members(uuid, text, text, text, integer, integer);

create or replace function public.search_gym_members(
  p_gym_id uuid, p_query text, p_phone_hmac text,
  p_status text default 'active', p_limit integer default 30, p_offset integer default 0,
  p_filter text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_is_trainer boolean;
  v_is_owner   boolean;
  v_today      date;
  v_items      jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);
  perform private.rate_limit('member_search:' || (select auth.uid()), 120, 3600);

  if p_status is null or p_status not in ('active', 'archived', 'all') then
    perform private.fail('INVALID_INPUT', 'status');
  end if;
  if p_query is not null and char_length(btrim(p_query)) not between 2 and 60 then
    perform private.fail('INVALID_INPUT', 'query');
  end if;
  if p_phone_hmac is not null and p_phone_hmac !~ '^[0-9a-f]{64}$' then
    perform private.fail('INVALID_INPUT', 'phone');
  end if;
  if p_limit is null or p_limit not between 1 and 100 then perform private.fail('INVALID_INPUT', 'limit'); end if;
  if p_offset is null or p_offset < 0 then perform private.fail('INVALID_INPUT', 'offset'); end if;
  if p_filter is not null and p_filter not in ('deuda', 'apto') then perform private.fail('INVALID_INPUT', 'filter'); end if;

  v_is_owner := private.has_gym_role(p_gym_id, array['owner']);
  v_is_trainer := not private.has_gym_role(p_gym_id, array['owner', 'reception']);
  -- El entrenador no ve plata: tampoco puede filtrar por deuda.
  if p_filter = 'deuda' and v_is_trainer then perform private.fail('FORBIDDEN'); end if;
  v_today := private.gym_today(p_gym_id);

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.display_name), '[]'::jsonb) into v_items
  from (
    select m.id as gym_member_id,
           m.display_name,
           m.phone_hint,
           m.email_hint,
           (m.user_id is not null) as linked,
           m.status,
           private.member_access_status(m.id) as access_status,
           exists (
             select 1 from public.medical_clearances c
              where c.gym_id = p_gym_id and c.gym_member_id = m.id and c.expires_on >= v_today
           ) as medical_valid,
           case when v_is_trainer then null else (
             select coalesce(sum(b.balance), 0)::numeric(12,2)
               from public.invoice_balances b
              where b.gym_id = p_gym_id and b.gym_member_id = m.id and b.status in ('open', 'partial')
           ) end as balance_due,
           (select max(k.created_at) from public.checkins k
             where k.gym_id = p_gym_id and k.gym_member_id = m.id) as last_checkin_at
      from public.gym_members m
     where m.gym_id = p_gym_id
       and (p_status = 'all' or m.status = p_status)
       and (p_query is null or m.display_name ilike '%' || btrim(p_query) || '%')
       and (p_phone_hmac is null or m.phone_hmac = p_phone_hmac)
       and (p_filter is distinct from 'deuda' or exists (
             select 1 from public.invoice_balances b
              where b.gym_id = p_gym_id and b.gym_member_id = m.id
                and b.status in ('open', 'partial') and b.balance > 0))
       -- "Apto": sin apto vigente; el dueño además ve los que vencen en 30 días (es dato de salud, 05 §socios).
       and (p_filter is distinct from 'apto' or not exists (
             select 1 from public.medical_clearances c
              where c.gym_id = p_gym_id and c.gym_member_id = m.id
                and c.expires_on >= case when v_is_owner then v_today + 31 else v_today end))
     order by m.display_name
     limit p_limit offset p_offset
  ) t;

  -- Auditoría sin el texto buscado (AGENTS.md §2.6).
  perform private.audit('member.search', p_gym_id, 'gym', null, null,
                        jsonb_build_object('status', p_status, 'has_query', p_query is not null, 'filter', p_filter));
  return v_items;
end $$;

-- 2. void_invoice bloquea la cuota antes de mirar los pagos: un cobro simultáneo no se cuela.
create or replace function public.void_invoice(p_gym_id uuid, p_invoice_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 300 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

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

-- 3. El archivo del apto tiene que estar en la carpeta de ese gimnasio y ese socio.
create or replace function public.record_medical_clearance(
  p_gym_id uuid, p_member_id uuid, p_issued_on date, p_expires_on date, p_file_path text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  if p_expires_on is null then perform private.fail('INVALID_INPUT', 'expires_on'); end if;
  if p_issued_on is not null and p_expires_on <= p_issued_on then perform private.fail('INVALID_INPUT', 'dates'); end if;
  if p_file_path is not null and (
       p_file_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.bin$'
       or left(p_file_path, 74) <> p_gym_id::text || '/' || p_member_id::text || '/'
     ) then
    perform private.fail('INVALID_INPUT', 'file');
  end if;
  if not exists (select 1 from public.gym_members m where m.id = p_member_id and m.gym_id = p_gym_id) then
    perform private.fail('NOT_FOUND');
  end if;

  insert into public.medical_clearances (gym_id, gym_member_id, issued_on, expires_on, file_path, uploaded_by)
  values (p_gym_id, p_member_id, p_issued_on, p_expires_on, p_file_path, (select auth.uid()))
  returning id into v_id;

  perform private.audit('medical.record', p_gym_id, 'gym_member', p_member_id);
  return v_id;
end $$;

-- 4. La auditoría de la Admin no muestra el motivo ni los datos de lo que hacen los gimnasios
--    (pueden hablar de cobros a socios): solo los de las acciones de la plataforma.
create or replace function public.admin_audit_search(
  p_query text, p_gym_id uuid, p_limit integer default 50, p_offset integer default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.assert_platform_role(array['superadmin', 'support', 'finance', 'readonly']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_query is not null and char_length(btrim(p_query)) not between 2 and 80 then
    perform private.fail('INVALID_INPUT', 'query');
  end if;
  if p_limit is null or p_limit not between 1 and 100 then perform private.fail('INVALID_INPUT', 'limit'); end if;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.created_at desc), '[]'::jsonb) into v_result
  from (
    -- audit_logs tiene actor_id y occurred_at: la versión anterior pedía columnas inexistentes y fallaba siempre.
    select a.id, a.action, a.gym_id, a.actor_id as actor_user_id, a.actor_kind, a.target_type, a.target_id,
           case when a.actor_kind = 'platform' then a.reason end as reason,
           case when a.actor_kind = 'platform' then a.metadata end as metadata,
           a.occurred_at as created_at
      from public.audit_logs a
     where (p_gym_id is null or a.gym_id = p_gym_id)
       and (p_query is null or a.action ilike '%' || btrim(p_query) || '%')
     order by a.occurred_at desc
     limit p_limit offset coalesce(p_offset, 0)
  ) t;

  return v_result;
end $$;

-- 5. Pedir ingreso: tope por usuario (lo pone cada RPC pública) y gimnasio editable. La lógica queda en un helper
--    para que el pedido desde el buscador (T62) la reuse.
create or replace function private.create_join_request(p_gym_id uuid, p_share_phone boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  v_name    text;
  v_contact public.user_contacts%rowtype;
  v_id      uuid;
  v_staff   record;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if not exists (select 1 from public.profiles p where p.user_id = v_uid) then
    perform private.fail('PROFILE_REQUIRED');
  end if;
  perform private.assert_gym_writable(p_gym_id);

  if exists (select 1 from public.gym_members m where m.gym_id = p_gym_id and m.user_id = v_uid) then
    perform private.fail('ALREADY_LINKED');
  end if;

  -- Pedir dos veces no duplica: queda la solicitud pendiente que ya existía.
  select r.id into v_id from public.gym_join_requests r
   where r.gym_id = p_gym_id and r.user_id = v_uid and r.status = 'pending';
  if v_id is not null then
    return jsonb_build_object('status', 'pending');
  end if;

  select p.display_name into v_name from public.profiles p where p.user_id = v_uid;
  if coalesce(p_share_phone, false) then
    select * into v_contact from public.user_contacts c where c.user_id = v_uid and c.kind = 'phone';
  end if;

  insert into public.gym_join_requests (gym_id, user_id, display_name, phone_encrypted, phone_hmac, phone_hint)
  values (p_gym_id, v_uid, v_name,
          case when v_contact.user_id is null then null else v_contact.value_encrypted end,
          case when v_contact.user_id is null then null else v_contact.value_hmac end,
          case when v_contact.user_id is null then null else v_contact.value_hint end)
  returning id into v_id;

  -- Aviso en la app a recepción y dueños (sin datos de salud ni teléfonos).
  for v_staff in
    select s.user_id from public.gym_staff s
     where s.gym_id = p_gym_id and s.status = 'active' and s.role in ('owner', 'reception')
  loop
    perform private.notify_user(
      v_staff.user_id, p_gym_id, 'gym_join_request.v1',
      jsonb_build_object('gym_name', (select g.name from public.gyms g where g.id = p_gym_id), 'member_name', v_name),
      'join_request:' || v_id || ':' || v_staff.user_id, array['in_app']);
  end loop;

  return jsonb_build_object('status', 'pending');
end $$;

create or replace function public.request_join(p_token text, p_share_phone boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_gym uuid;
begin
  if (select auth.uid()) is null then perform private.fail('UNAUTHENTICATED'); end if;
  -- Frena el spam de pedidos. Ojo: un pedido que falla (token inválido) deshace también su conteo;
  -- adivinar un token de 256 bits no es viable, así que alcanza con contar los que llegan a escribir.
  perform private.rate_limit('join_request:' || (select auth.uid()), 10, 3600);
  select l.gym_id into v_gym
    from public.gym_join_links l
   where l.token_sha256 = private.sha256_hex(p_token) and l.active;
  if v_gym is null then perform private.fail('TOKEN_INVALID'); end if;
  return private.create_join_request(v_gym, p_share_phone);
end $$;

-- 6. Un pago SaaS bloquea la factura y no entra en una factura anulada.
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

-- 7. El CAE no se carga en facturas anuladas ni pisa uno ya cargado.
create or replace function public.admin_set_arca_cae(p_invoice_id uuid, p_cae text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_gym    uuid;
  v_voided timestamptz;
  v_cae    text;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  -- El CAE de ARCA son 14 dígitos.
  if p_cae is null or p_cae !~ '^[0-9]{14}$' then perform private.fail('INVALID_INPUT', 'cae'); end if;

  select gym_id, voided_at, arca_cae into v_gym, v_voided, v_cae
    from public.saas_invoices where id = p_invoice_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_voided is not null then perform private.fail('ALREADY_VOIDED'); end if;
  if v_cae is not null and v_cae <> p_cae then perform private.fail('ALREADY_EXISTS', 'cae'); end if;

  update public.saas_invoices set arca_cae = p_cae where id = p_invoice_id;
  perform private.audit('admin.saas_cae', v_gym, 'saas_invoice', p_invoice_id, null,
                        jsonb_build_object('cae', p_cae), 'platform');
end $$;

call private.apply_grants();
