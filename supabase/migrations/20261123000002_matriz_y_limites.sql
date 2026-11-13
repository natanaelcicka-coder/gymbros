-- P1 · Matriz y límites: Free sin importar, sin aumentos programados, sin apto, sin CSV y con la marca
-- en el carnet; equipo 2/5/15/sin tope (el dueño cuenta); CSV por día 10/30/sin tope (Free no incluye).
-- Bajar de plan no borra nada: solo se frena crear cosas nuevas con la función.

-- 1. Tope de exportaciones por día. Null = sin tope; "no incluye" es csv_export apagada (el check no deja 0).
alter table public.saas_plans add column max_csv_exports_per_day integer check (max_csv_exports_per_day > 0);

-- 2. La matriz, para que staging y prod reciban los valores (local: lo mismo en seed.sql).
insert into public.saas_plan_features (plan_code, feature, enabled)
select p.code, f.feature, p.code <> 'free'
  from public.saas_plans p
 cross join (values ('member_import'), ('scheduled_price_increases'), ('medical_clearance'),
                    ('csv_export'), ('custom_branding')) f(feature)
on conflict (plan_code, feature) do update set enabled = excluded.enabled;
update public.saas_plans set max_staff = 2  where code = 'free';
update public.saas_plans set max_staff = 5  where code = 'estandar';
update public.saas_plans set max_staff = 15 where code = 'plus';
update public.saas_plans set max_staff = null where code = 'max';
-- Free guarda 10 aunque no tenga CSV: si algún día se le prende, arranca con un tope razonable.
update public.saas_plans set max_csv_exports_per_day = 10 where code in ('free', 'estandar');
update public.saas_plans set max_csv_exports_per_day = 30 where code = 'plus';
update public.saas_plans set max_csv_exports_per_day = null where code = 'max';

-- 3. Aumentos programados. Copia de 20261114000001: solo suma el control de función. La llaman
-- preview_price_increase, schedule_price_increase y set_plan_price con fecha futura.
create or replace function private.assert_price_date(p_gym_id uuid, p_valid_from date)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.assert_feature(p_gym_id, 'scheduled_price_increases');
  if p_valid_from is null or p_valid_from <= private.gym_today(p_gym_id) then
    perform private.fail('INVALID_INPUT', 'valid_from');
  end if;
  if p_valid_from <= private.gym_today(p_gym_id)
       + (select s.invoice_lead_days from public.gym_settings s where s.gym_id = p_gym_id) then
    perform private.fail('PRICE_IN_LEAD_WINDOW');
  end if;
end $$;

-- Copia de 20261116000001: solo cambia que un precio desde hoy no pasa por assert_price_date.
-- Decisión del dueño (13/11): cambiar el precio actual lo puede cualquier plan; a futuro es un aumento programado.
create or replace function public.set_plan_price(
  p_gym_id uuid, p_plan_id uuid, p_amount numeric, p_valid_from date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_amount is null or p_amount <= 0 or p_amount > 9999999999.99 then perform private.fail('INVALID_INPUT', 'amount'); end if;
  if p_valid_from is null or p_valid_from < private.gym_today(p_gym_id) then
    perform private.fail('INVALID_INPUT', 'valid_from');
  end if;
  if p_valid_from > private.gym_today(p_gym_id) then
    perform private.assert_price_date(p_gym_id, p_valid_from);
  end if;
  if not exists (select 1 from public.gym_plans p where p.id = p_plan_id and p.gym_id = p_gym_id) then
    perform private.fail('NOT_FOUND');
  end if;

  insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from, created_by)
  values (p_gym_id, p_plan_id, p_amount, p_valid_from, (select auth.uid()))
  returning id into v_id;

  -- Auditoría sin montos (AGENTS.md §2.6).
  perform private.audit('plan.price_set', p_gym_id, 'gym_plan_price', v_id);
  return v_id;
exception when unique_violation then
  perform private.fail('ALREADY_EXISTS', 'price');
end $$;

-- 4. Importar socios. El commit también inserta sin pasar por el preview: se gatean los dos.
-- Copia de 20261117000002: solo suma assert_feature.
create or replace function public.import_members_preview(p_gym_id uuid, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total  integer;
  v_out    jsonb[] := '{}';
  r        jsonb;
  v_name   text;
  v_phone  text;
  v_email  text;
  v_numraw text;
  v_errors text[];
  v_dups   integer[];
  v_existing uuid;
  v_by_phone  jsonb;
  v_by_email  jsonb;
  v_num_count jsonb;
  i        integer := 0;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_feature(p_gym_id, 'member_import');
  perform private.assert_gym_writable(p_gym_id);

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    perform private.fail('INVALID_INPUT', 'rows');
  end if;
  select jsonb_array_length(p_rows) into v_total;
  if v_total < 1 or v_total > 2000 then perform private.fail('INVALID_INPUT', 'rows'); end if;

  -- La respuesta dice si un teléfono o email ya es socio: sin tope sirve para probar contactos de a miles.
  perform private.rate_limit('import_preview:' || (select auth.uid()), 20, 86400);
  perform private.audit('import.preview', p_gym_id, 'gym', p_gym_id, null, jsonb_build_object('rows', v_total));

  -- Mapas armados una sola vez: recorrer el archivo entero por cada fila tardaba segundos con 2000 filas.
  select coalesce(jsonb_object_agg(s.k, s.ns), '{}'::jsonb) into v_by_phone
    from (select e.value->>'phone_hmac' as k, jsonb_agg(e.ordinality order by e.ordinality) as ns
            from jsonb_array_elements(p_rows) with ordinality e
           where e.value->>'phone_hmac' is not null
           group by 1) s;
  select coalesce(jsonb_object_agg(s.k, s.ns), '{}'::jsonb) into v_by_email
    from (select e.value->>'email_hmac' as k, jsonb_agg(e.ordinality order by e.ordinality) as ns
            from jsonb_array_elements(p_rows) with ordinality e
           where e.value->>'email_hmac' is not null
           group by 1) s;
  select coalesce(jsonb_object_agg(s.k, s.c), '{}'::jsonb) into v_num_count
    from (select btrim(e->>'member_number')::integer::text as k, count(*) as c
            from jsonb_array_elements(p_rows) e
           where nullif(btrim(coalesce(e->>'member_number', '')), '') ~ '^[0-9]{1,7}$'
           group by 1) s;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_errors := '{}';
    v_name   := nullif(btrim(coalesce(r->>'display_name', '')), '');
    v_phone  := r->>'phone_hmac';
    v_email  := r->>'email_hmac';
    v_numraw := nullif(btrim(coalesce(r->>'member_number', '')), '');

    if v_name is null or char_length(v_name) > 120 then v_errors := array_append(v_errors, 'nombre'); end if;
    if v_phone is null and v_email is null then v_errors := array_append(v_errors, 'sin_contacto'); end if;
    if v_phone is not null and v_phone !~ '^[0-9a-f]{64}$' then v_errors := array_append(v_errors, 'telefono'); end if;
    if v_email is not null and v_email !~ '^[0-9a-f]{64}$' then v_errors := array_append(v_errors, 'email'); end if;

    if v_numraw is not null then
      if v_numraw !~ '^[0-9]{1,7}$' or v_numraw::integer < 1 then
        v_errors := array_append(v_errors, 'numero');
      elsif exists (select 1 from public.gym_members m where m.gym_id = p_gym_id and m.member_number = v_numraw::integer) then
        v_errors := array_append(v_errors, 'numero_en_uso');
      elsif (v_num_count->>(v_numraw::integer::text))::integer > 1 then
        v_errors := array_append(v_errors, 'numero_repetido');
      end if;
    end if;

    -- Filas repetidas dentro del mismo archivo.
    select coalesce(array_agg(x.n order by x.n), '{}') into v_dups
      from (
        select jsonb_array_elements_text(v_by_phone->v_phone)::integer as n
        union
        select jsonb_array_elements_text(v_by_email->v_email)::integer
      ) x
     where x.n <> i + 1;

    select m.id into v_existing
      from public.gym_members m
     where m.gym_id = p_gym_id and m.status = 'active'
       and ((v_phone is not null and m.phone_hmac = v_phone) or (v_email is not null and m.email_hmac = v_email))
     limit 1;

    v_out := array_append(v_out, jsonb_build_object(
      'row', coalesce((r->>'row')::integer, i + 1),
      'display_name', v_name,
      'member_number', case when v_numraw ~ '^[0-9]{1,7}$' then v_numraw::integer end,
      'errors', to_jsonb(v_errors),
      'dup_in_file_rows', to_jsonb(v_dups),
      'existing_member_id', v_existing
    ));
    i := i + 1;
  end loop;

  return to_jsonb(v_out);
end $$;

-- Copia de 20261114000001: solo suma assert_feature.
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
  perform private.assert_feature(p_gym_id, 'member_import');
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


-- 5. Apto físico. Copia de 20261112000001: solo suma assert_feature. get_medical_file_path no se toca:
-- los aptos ya cargados se siguen abriendo después de bajar de plan.
create or replace function public.record_medical_clearance(
  p_gym_id uuid, p_member_id uuid, p_issued_on date, p_expires_on date, p_file_path text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_feature(p_gym_id, 'medical_clearance');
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


-- 6. CSV por día, por gimnasio y por día del gimnasio: suma socios y pagos. Cuenta en audit_logs
-- (índice gym_id, occurred_at): una exportación que falla se deshace con su auditoría y no cuenta.
create or replace function private.gym_exports_today(p_gym_id uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.audit_logs a
   where a.gym_id = p_gym_id and a.action in ('export.members', 'export.payments')
     and a.occurred_at >= (select private.gym_today(p_gym_id)::timestamp at time zone g.timezone
                             from public.gyms g where g.id = p_gym_id);
$$;

create or replace function private.assert_export_slot(p_gym_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_max integer;
begin
  -- atajo: Free sin CSV igual exporta mientras está en solo lectura por exceso de socios, para poder llevarse
  -- sus datos (decisión del 13/11 que espera la confirmación del dueño); si cambia, se borra este if.
  if private.gym_write_block(p_gym_id) is distinct from 'over_limit' then
    perform private.assert_feature(p_gym_id, 'csv_export');
  end if;
  -- Una exportación a la vez por gimnasio. Advisory y no `gyms for update`: la exportación puede tardar y
  -- ese lock frenaría las altas (create_membership y el número de socio también lockean gyms).
  perform pg_advisory_xact_lock(hashtextextended('export:' || p_gym_id::text, 0));
  select p.max_csv_exports_per_day into v_max
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = s.plan_code
   where s.gym_id = p_gym_id;
  if v_max is not null and private.gym_exports_today(p_gym_id) >= v_max then
    perform private.fail('EXPORT_LIMIT_REACHED');
  end if;
end $$;

-- Copia de 20261111000015: solo cambia el tope de 10 por persona y tipo por assert_export_slot y el freno técnico.
create or replace function public.export_members(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_export_slot(p_gym_id);
  -- Freno técnico, no es un límite del plan: corta abusos aun en Max.
  perform private.rate_limit('export:' || p_gym_id, 100, 86400);

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.display_name), '[]'::jsonb)
    into v_items
    from (
      select m.display_name,
             m.phone_encrypted,
             m.email_encrypted,
             m.status,
             (m.created_at at time zone g.timezone)::date as joined_on,
             (select pl.name
                from public.memberships ms
                join public.gym_plans pl on pl.id = ms.plan_id
               where ms.gym_id = m.gym_id and ms.gym_member_id = m.id and ms.status = 'active'
               order by ms.start_date desc
               limit 1) as plan_name,
             (select coalesce(sum(b.balance), 0)::numeric(12,2)::text
                from public.invoice_balances b
               where b.gym_id = m.gym_id and b.gym_member_id = m.id and b.status in ('open', 'partial')) as balance_due,
             (select max(k.created_at) from public.checkins k
               where k.gym_id = m.gym_id and k.gym_member_id = m.id) as last_checkin_at
        from public.gym_members m
        join public.gyms g on g.id = m.gym_id
       where m.gym_id = p_gym_id
    ) t;

  perform private.audit('export.members', p_gym_id, 'gym', null);
  return v_items;
end $$;


-- Copia de 20261111000015: igual que export_members.
create or replace function public.export_payments(p_gym_id uuid, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_tz    text;
  v_items jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  if p_from is null or p_to is null then perform private.fail('INVALID_INPUT', 'range'); end if;
  if p_to < p_from or (p_to - p_from) > 366 then perform private.fail('INVALID_INPUT', 'range'); end if;
  perform private.assert_export_slot(p_gym_id);
  -- Freno técnico, no es un límite del plan: corta abusos aun en Max.
  perform private.rate_limit('export:' || p_gym_id, 100, 86400);

  select g.timezone into v_tz from public.gyms g where g.id = p_gym_id;

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.paid_at), '[]'::jsonb)
    into v_items
    from (
      select p.paid_at,
             m.display_name,
             p.amount::text as amount,
             p.method,
             p.reference
        from public.payments p
        join public.gym_members m on m.id = p.gym_member_id
       where p.gym_id = p_gym_id
         and not exists (select 1 from public.payment_voids v where v.payment_id = p.id)
         and (p.paid_at at time zone v_tz)::date between p_from and p_to
    ) t;

  perform private.audit('export.payments', p_gym_id, 'gym', null, null,
                        jsonb_build_object('from', p_from, 'to', p_to));
  return v_items;
end $$;


-- 7. Equipo. Copia de 20261111000002: solo suman el lock del gimnasio y que reenviar no cuente.
-- El dueño cuenta en el total (Free = el dueño + 1). El staff que ya está no se toca al bajar de plan.
create or replace function public.invite_staff(
  p_gym_id uuid, p_email_sha256 text, p_email_hint text, p_role text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_max   integer;
  v_count integer;
  v_token text;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  perform private.rate_limit('invite_staff:' || v_uid, 20, 3600);

  if p_role is null or p_role not in ('owner', 'reception', 'trainer') then
    perform private.fail('INVALID_INPUT', 'role');
  end if;
  if p_email_sha256 is null or p_email_sha256 !~ '^[0-9a-f]{64}$' then
    perform private.fail('INVALID_INPUT', 'email');
  end if;
  if p_email_hint is null or char_length(p_email_hint) not between 3 and 80 then
    perform private.fail('INVALID_INPUT', 'email_hint');
  end if;

  -- Cuentan el staff activo y las invitaciones vigentes (03 §5.2). El lock serializa dos invitaciones a la vez.
  perform 1 from public.gyms g where g.id = p_gym_id for update;
  select coalesce(p.max_staff, 2147483647) into v_max
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = s.plan_code
   where s.gym_id = p_gym_id;

  select (select count(*) from public.gym_staff s where s.gym_id = p_gym_id and s.status = 'active')
       + (select count(*) from public.gym_staff_invites i
           where i.gym_id = p_gym_id and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
             -- Reenviar a un email con invitación pendiente la reemplaza: no suma.
             and i.email_sha256 <> p_email_sha256)
    into v_count;
  if v_count >= coalesce(v_max, 2147483647) then
    perform private.fail('STAFF_LIMIT_REACHED');
  end if;

  if exists (
    select 1 from public.gym_staff s join auth.users u on u.id = s.user_id
     where s.gym_id = p_gym_id and s.status = 'active'
       and private.sha256_hex(lower(u.email)) = p_email_sha256
  ) then
    perform private.fail('ALREADY_EXISTS', 'staff');
  end if;

  -- Una invitación vigente por email: la anterior se revoca.
  update public.gym_staff_invites
     set revoked_at = now()
   where gym_id = p_gym_id and email_sha256 = p_email_sha256
     and accepted_at is null and revoked_at is null;

  -- gen_random_uuid() es de pg_catalog (gen_random_bytes es de pgcrypto y no siempre está).
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  insert into public.gym_staff_invites (gym_id, role, email_sha256, email_hint, token_sha256, expires_at, created_by)
  values (p_gym_id, p_role, p_email_sha256, p_email_hint, private.sha256_hex(v_token), now() + interval '7 days', v_uid);

  perform private.audit('staff.invite', p_gym_id, 'gym_staff_invite', null, null,
                        jsonb_build_object('role', p_role));
  return v_token;
end $$;


-- Copia de 20261111000002: solo suma el tope de staff al aceptar. Las invitaciones que quedaron pendientes
-- al bajar de plan (a mano o al terminar la prueba) no pueden pasar el límite del plan nuevo.
create or replace function public.accept_staff_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_invite public.gym_staff_invites%rowtype;
  v_email  text;
  v_slug   text;
  v_max    integer;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_token is null or char_length(p_token) not between 32 and 128 then
    perform private.fail('TOKEN_INVALID');
  end if;
  if not exists (select 1 from public.profiles p where p.user_id = v_uid) then
    perform private.fail('PROFILE_REQUIRED');
  end if;

  select * into v_invite
    from public.gym_staff_invites i
   where i.token_sha256 = private.sha256_hex(p_token)
     and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
   for update;
  if not found then perform private.fail('TOKEN_INVALID'); end if;

  select lower(u.email) into v_email
    from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null or private.sha256_hex(v_email) <> v_invite.email_sha256 then
    perform private.fail('EMAIL_MISMATCH');
  end if;

  -- Mismo lock que invite_staff: dos aceptaciones a la vez no pasan juntas el tope.
  perform 1 from public.gyms g where g.id = v_invite.gym_id for update;
  select p.max_staff into v_max
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = s.plan_code
   where s.gym_id = v_invite.gym_id;
  -- Quien ya está activo y acepta otro rol no suma.
  if (select count(*) from public.gym_staff s
       where s.gym_id = v_invite.gym_id and s.status = 'active' and s.user_id <> v_uid)
     >= coalesce(v_max, 2147483647) then
    perform private.fail('STAFF_INVITE_OVER_LIMIT');
  end if;

  insert into public.gym_staff (gym_id, user_id, role)
  values (v_invite.gym_id, v_uid, v_invite.role)
  on conflict (gym_id, user_id) do update
    set role = excluded.role, status = 'active', revoked_at = null;

  update public.gym_staff_invites
     set accepted_at = now(), accepted_by = v_uid
   where id = v_invite.id;

  perform private.audit('staff.join', v_invite.gym_id, 'gym_staff', null, null,
                        jsonb_build_object('role', v_invite.role));

  select g.slug into v_slug from public.gyms g where g.id = v_invite.gym_id;
  return jsonb_build_object('gym_id', v_invite.gym_id, 'slug', v_slug);
end $$;

-- 9. Marca en el carnet. Copia de 20261112000007: solo suma gymbros_mark.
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
      -- Sin custom_branding (Free), el carnet dice "Hecho con GymBrOS".
      'gymbros_mark', not private.gym_has_feature(p_gym_id, 'custom_branding')
    )
    from public.gyms g where g.id = p_gym_id
  );
end $$;


-- 10. Admin → Planes. Copia de 20261111000019: suma p_max_csv_exports_per_day (cambia la firma).
drop function public.admin_update_saas_plan(text, integer, integer, integer, numeric, text);
create function public.admin_update_saas_plan(
  p_code text, p_max_active_members integer, p_max_staff integer, p_max_branches integer,
  p_max_csv_exports_per_day integer, p_monthly_price numeric, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_code is null or not exists (select 1 from public.saas_plans where code = p_code) then
    perform private.fail('NOT_FOUND', 'plan');
  end if;
  if p_max_active_members is not null and p_max_active_members < 1 then perform private.fail('INVALID_INPUT', 'members'); end if;
  if p_max_staff is not null and p_max_staff < 1 then perform private.fail('INVALID_INPUT', 'staff'); end if;
  if p_max_branches is not null and p_max_branches < 1 then perform private.fail('INVALID_INPUT', 'branches'); end if;
  if p_max_csv_exports_per_day is not null and p_max_csv_exports_per_day < 1 then
    perform private.fail('INVALID_INPUT', 'exports');
  end if;
  if p_monthly_price is null or p_monthly_price < 0 or p_monthly_price > 100000000 then
    perform private.fail('INVALID_INPUT', 'price');
  end if;

  update public.saas_plans
     set max_active_members = p_max_active_members,
         max_staff = p_max_staff,
         max_branches = p_max_branches,
         max_csv_exports_per_day = p_max_csv_exports_per_day,
         monthly_price = p_monthly_price
   where code = p_code;

  perform private.audit('admin.saas_plan', null, 'saas_plan', null, btrim(p_reason),
                        jsonb_build_object('code', p_code, 'max_active_members', p_max_active_members,
                                           'max_staff', p_max_staff, 'max_branches', p_max_branches,
                                           'max_csv_exports_per_day', p_max_csv_exports_per_day,
                                           'monthly_price', p_monthly_price), 'platform');
end $$;

-- Copia de 20261123000001: solo suma limits.csv_exports_today (mismo conteo que assert_export_slot).
create or replace function public.my_gym_plan(p_gym_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_plan public.saas_plans%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);

  select p.* into v_plan
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = s.plan_code
   where s.gym_id = p_gym_id;

  return jsonb_build_object(
    'plan_code', v_plan.code,
    'plan_name', v_plan.name,
    'features', coalesce((
      select jsonb_object_agg(f.code, jsonb_build_object(
               'enabled', private.gym_has_feature(p_gym_id, f.code),
               'label', f.label,
               'min_plan', (select p.name from public.saas_plans p
                              join public.saas_plan_features pf on pf.plan_code = p.code
                             where pf.feature = f.code and pf.enabled and p.active
                             order by p.sort_order limit 1)))
        from public.saas_features f), '{}'::jsonb),
    'limits', jsonb_build_object(
      'members', jsonb_build_object('used', private.gym_active_member_count(p_gym_id),
                                    'max', v_plan.max_active_members),
      -- Mismo conteo que invite_staff: staff activo + invitaciones vigentes.
      'staff', jsonb_build_object(
        'used', (select count(*) from public.gym_staff s where s.gym_id = p_gym_id and s.status = 'active')
              + (select count(*) from public.gym_staff_invites i
                  where i.gym_id = p_gym_id and i.accepted_at is null and i.revoked_at is null
                    and i.expires_at > now()),
        'max', v_plan.max_staff),
      'branches', jsonb_build_object(
        'used', (select count(*) from public.gym_branches b where b.gym_id = p_gym_id and b.active),
        'max', v_plan.max_branches),
      'csv_exports_today', jsonb_build_object('used', private.gym_exports_today(p_gym_id),
                                              'max', v_plan.max_csv_exports_per_day)));
end $$;

call private.apply_grants();
