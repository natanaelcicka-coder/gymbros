-- T18 · Importación de planilla: vista previa (no escribe) y confirmación idempotente.
-- El CSV se parsea, normaliza y cifra en el servidor (Server Action); acá llegan filas ya listas.

create table if not exists public.member_imports (
  id                  uuid primary key default gen_random_uuid(),
  gym_id              uuid not null references public.gyms (id) on delete restrict,
  created_by          uuid not null references auth.users (id),
  rows_total          integer not null default 0,
  created_count       integer not null default 0,
  skipped_count       integer not null default 0,
  linked_count        integer not null default 0,
  limit_reached_count integer not null default 0,
  result              jsonb,
  created_at          timestamptz not null default now(),
  unique (gym_id, id)
);
create index if not exists member_imports_gym on public.member_imports (gym_id, created_at desc);

alter table public.member_imports enable row level security;
create policy member_imports_select on public.member_imports for select to authenticated
using (private.has_gym_role(gym_id, array['owner', 'reception']));

create or replace function public.import_members_preview(p_gym_id uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_total integer;
  v_out   jsonb := '[]'::jsonb;
  r       jsonb;
  v_name  text;
  v_phone text;
  v_email text;
  v_errors text[];
  v_dups  integer[];
  v_existing uuid;
  i       integer := 0;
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
    v_name  := nullif(btrim(coalesce(r->>'display_name', '')), '');
    v_phone := r->>'phone_hmac';
    v_email := r->>'email_hmac';

    if v_name is null or char_length(v_name) > 120 then v_errors := array_append(v_errors, 'nombre'); end if;
    if v_phone is null and v_email is null then v_errors := array_append(v_errors, 'sin_contacto'); end if;
    if v_phone is not null and v_phone !~ '^[0-9a-f]{64}$' then v_errors := array_append(v_errors, 'telefono'); end if;
    if v_email is not null and v_email !~ '^[0-9a-f]{64}$' then v_errors := array_append(v_errors, 'email'); end if;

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

  for r in select * from jsonb_array_elements(p_rows) loop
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

    insert into public.gym_members (gym_id, display_name, phone_encrypted, phone_hmac, phone_hint,
                                    email_encrypted, email_hmac, email_hint, source, created_by)
    values (p_gym_id, v_name, r->>'phone_enc', r->>'phone_hmac', r->>'phone_hint',
            r->>'email_enc', r->>'email_hmac', r->>'email_hint', 'import', v_uid)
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

