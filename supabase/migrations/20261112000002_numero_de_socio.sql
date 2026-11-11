-- T60 · Número de socio correlativo por gimnasio y "socio desde".
-- El número lo pone un trigger: alcanza a todas las altas (manual, planilla y solicitud) sin tocarlas.

alter table public.gyms add column next_member_number integer not null default 1
  check (next_member_number > 0);
alter table public.gym_members add column member_number integer check (member_number between 1 and 9999999);

-- Las fichas que ya existen se numeran por orden de alta.
update public.gym_members m
   set member_number = n.rn
  from (select id, row_number() over (partition by gym_id order by created_at, id) as rn
          from public.gym_members) n
 where n.id = m.id;
update public.gyms g
   set next_member_number = coalesce((select max(m.member_number) + 1 from public.gym_members m where m.gym_id = g.id), 1);

alter table public.gym_members alter column member_number set not null;
alter table public.gym_members add constraint gym_members_number_unique unique (gym_id, member_number);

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
    new.member_number := v_next;
  end if;

  update public.gyms set next_member_number = greatest(next_member_number, new.member_number + 1)
   where id = new.gym_id;
  return new;
end $$;

create trigger gym_members_member_number before insert on public.gym_members
  for each row execute function private.assign_member_number();

-- "Socio desde": la primera membresía en ese gimnasio; sin membresías, el alta de la ficha.
create or replace function private.member_since(p_member_id uuid)
returns date language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select min(ms.start_date) from public.memberships ms where ms.gym_member_id = p_member_id),
    (select (m.created_at at time zone g.timezone)::date
       from public.gym_members m join public.gyms g on g.id = m.gym_id where m.id = p_member_id)
  );
$$;

-- El dueño puede corregir un número (por ejemplo, para respetar el que el socio tenía en papel).
create or replace function public.set_member_number(
  p_gym_id uuid, p_member_id uuid, p_number integer, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old integer;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);
  if p_number is null or p_number not between 1 and 9999999 then perform private.fail('INVALID_INPUT', 'number'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 300 then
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
  perform private.audit('member.number', p_gym_id, 'gym_member', p_member_id, btrim(p_reason),
                        jsonb_build_object('from', v_old, 'to', p_number));
end $$;

-- Búsqueda: "#184" o "184" también encuentra por número de socio, y cada fila trae su número.
create or replace function public.search_gym_members(
  p_gym_id uuid, p_query text, p_phone_hmac text,
  p_status text default 'active', p_limit integer default 30, p_offset integer default 0,
  p_filter text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_is_trainer boolean;
  v_is_owner   boolean;
  v_today      date;
  v_number     integer;
  v_items      jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);
  perform private.rate_limit('member_search:' || (select auth.uid()), 120, 3600);

  if p_status is null or p_status not in ('active', 'archived', 'all') then
    perform private.fail('INVALID_INPUT', 'status');
  end if;
  -- Un número de socio puede tener un solo dígito: el mínimo de 2 caracteres es para los nombres.
  if p_query is not null and btrim(p_query) ~ '^#?[0-9]{1,7}$' then
    v_number := ltrim(btrim(p_query), '#')::integer;
  elsif p_query is not null and char_length(btrim(p_query)) not between 2 and 60 then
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
           m.member_number,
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
       and (p_query is null
            or m.member_number = v_number
            or (char_length(btrim(p_query)) >= 2 and m.display_name ilike '%' || btrim(p_query) || '%'))
       and (p_phone_hmac is null or m.phone_hmac = p_phone_hmac)
       and (p_filter is distinct from 'deuda' or exists (
             select 1 from public.invoice_balances b
              where b.gym_id = p_gym_id and b.gym_member_id = m.id
                and b.status in ('open', 'partial') and b.balance > 0))
       -- "Apto": sin apto vigente; el dueño además ve los que vencen en 30 días (es dato de salud).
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

-- Importación: columna opcional "N° de socio". Se valida en la vista previa y se respeta al confirmar.
create or replace function public.import_members_preview(p_gym_id uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_total  integer;
  v_out    jsonb := '[]'::jsonb;
  r        jsonb;
  v_name   text;
  v_phone  text;
  v_email  text;
  v_numraw text;
  v_errors text[];
  v_dups   integer[];
  v_existing uuid;
  i        integer := 0;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    perform private.fail('INVALID_INPUT', 'rows');
  end if;
  select jsonb_array_length(p_rows) into v_total;
  if v_total < 1 or v_total > 2000 then perform private.fail('INVALID_INPUT', 'rows'); end if;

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
      elsif (select count(*) from jsonb_array_elements(p_rows) e
              where nullif(btrim(coalesce(e->>'member_number', '')), '') ~ '^[0-9]{1,7}$'
                and btrim(e->>'member_number')::integer = v_numraw::integer) > 1 then
        v_errors := array_append(v_errors, 'numero_repetido');
      end if;
    end if;

    -- Filas repetidas dentro del mismo archivo.
    select coalesce(array_agg(x.n::integer), '{}') into v_dups
      from (
        select (e.ordinality) as n
          from jsonb_array_elements(p_rows) with ordinality e
         where e.ordinality - 1 <> i
           and ((v_phone is not null and e.value->>'phone_hmac' = v_phone)
             or (v_email is not null and e.value->>'email_hmac' = v_email))
      ) x;

    select m.id into v_existing
      from public.gym_members m
     where m.gym_id = p_gym_id and m.status = 'active'
       and ((v_phone is not null and m.phone_hmac = v_phone) or (v_email is not null and m.email_hmac = v_email))
     limit 1;

    v_out := v_out || jsonb_build_object(
      'row', coalesce((r->>'row')::integer, i + 1),
      'display_name', v_name,
      'member_number', case when v_numraw ~ '^[0-9]{1,7}$' then v_numraw::integer end,
      'errors', to_jsonb(v_errors),
      'dup_in_file_rows', to_jsonb(v_dups),
      'existing_member_id', v_existing
    );
    i := i + 1;
  end loop;

  return v_out;
end $$;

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
                                     'linked', v_linked, 'limit_reached', v_limit)
   where id = p_import_id and gym_id = p_gym_id;

  perform private.audit('member.import', p_gym_id, 'member_imports', p_import_id, null,
                        jsonb_build_object('created', v_created, 'skipped', v_skipped,
                                           'linked', v_linked, 'limit_reached', v_limit));

  return (select result from public.member_imports where id = p_import_id);
end $$;

call private.apply_grants();
