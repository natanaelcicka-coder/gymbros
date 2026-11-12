-- P2-05 y P2-07 · Vista previa de importación: sin costo cuadrático, con tope diario y auditoría.
-- Misma firma y misma salida que la versión de 20261112000002: solo cambia cómo se buscan los repetidos.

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

call private.apply_grants();
