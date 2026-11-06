-- T16 · Socios: búsqueda, ficha, edición de contacto, archivo y desarchivo.
-- create_gym_member y reveal_member_contact ya existen en 0007.

create or replace function public.search_gym_members(
  p_gym_id uuid, p_query text, p_phone_hmac text,
  p_status text default 'active', p_limit integer default 30, p_offset integer default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_is_trainer boolean;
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

  v_is_trainer := not private.has_gym_role(p_gym_id, array['owner', 'reception']);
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
     order by m.display_name
     limit p_limit offset p_offset
  ) t;

  -- Auditoría sin el texto buscado (AGENTS.md §2.6).
  perform private.audit('member.search', p_gym_id, 'gym', null, null,
                        jsonb_build_object('status', p_status, 'has_query', p_query is not null));
  return v_items;
end $$;

create or replace function public.get_gym_member(p_gym_id uuid, p_member_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
  if v_is_trainer then
    return v_result || jsonb_build_object('viewer_role', 'trainer');
  end if;

  v_result := v_result || jsonb_build_object(
    'viewer_role', case when v_is_owner then 'owner' else 'reception' end,
    'credit', coalesce((select c.credit from public.member_credits c
                         where c.gym_id = p_gym_id and c.gym_member_id = v_member.id), 0),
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

create or replace function public.update_gym_member_name(p_gym_id uuid, p_member_id uuid, p_display_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 120 then
    perform private.fail('INVALID_INPUT', 'display_name');
  end if;

  update public.gym_members set display_name = btrim(p_display_name)
   where id = p_member_id and gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('member.rename', p_gym_id, 'gym_member', p_member_id);
end $$;

-- Devuelve {status:'updated'} o {status:'duplicate', candidates:[...]} como create_gym_member.
create or replace function public.set_gym_member_phone(
  p_gym_id uuid, p_member_id uuid, p_enc text, p_hmac text, p_hint text,
  p_allow_duplicate boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_dups jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  if p_enc is not null or p_hmac is not null or p_hint is not null then
    -- Los tres o ninguno: con null explícito, !~ daría NULL y no fallaría.
    if p_enc is null or p_enc not like 'v1:%'
       or p_hmac is null or p_hmac !~ '^[0-9a-f]{64}$'
       or p_hint is null or p_hint !~ '^[0-9]{2,4}$' then
      perform private.fail('INVALID_INPUT', 'phone');
    end if;
  end if;

  if not exists (select 1 from public.gym_members m where m.id = p_member_id and m.gym_id = p_gym_id) then
    perform private.fail('NOT_FOUND');
  end if;

  if p_hmac is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_gym_id::text || p_hmac, 0));
    if not coalesce(p_allow_duplicate, false) then
      select jsonb_agg(jsonb_build_object('gym_member_id', m.id, 'display_name', m.display_name,
                                          'phone_hint', m.phone_hint, 'email_hint', m.email_hint))
        into v_dups
      from public.gym_members m
      where m.gym_id = p_gym_id and m.status = 'active' and m.id <> p_member_id and m.phone_hmac = p_hmac;
      if v_dups is not null then
        return jsonb_build_object('status', 'duplicate', 'candidates', v_dups);
      end if;
    end if;
  end if;

  update public.gym_members
     set phone_encrypted = p_enc, phone_hmac = p_hmac, phone_hint = p_hint
   where id = p_member_id and gym_id = p_gym_id;

  perform private.audit('member.phone_set', p_gym_id, 'gym_member', p_member_id);
  return jsonb_build_object('status', 'updated');
end $$;

create or replace function public.set_gym_member_email(
  p_gym_id uuid, p_member_id uuid, p_enc text, p_hmac text, p_hint text,
  p_allow_duplicate boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_dups jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  if p_enc is not null or p_hmac is not null or p_hint is not null then
    if p_enc is null or p_enc not like 'v1:%'
       or p_hmac is null or p_hmac !~ '^[0-9a-f]{64}$'
       or p_hint is null or char_length(p_hint) > 80 then
      perform private.fail('INVALID_INPUT', 'email');
    end if;
  end if;

  if not exists (select 1 from public.gym_members m where m.id = p_member_id and m.gym_id = p_gym_id) then
    perform private.fail('NOT_FOUND');
  end if;

  if p_hmac is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_gym_id::text || p_hmac, 0));
    if not coalesce(p_allow_duplicate, false) then
      select jsonb_agg(jsonb_build_object('gym_member_id', m.id, 'display_name', m.display_name,
                                          'phone_hint', m.phone_hint, 'email_hint', m.email_hint))
        into v_dups
      from public.gym_members m
      where m.gym_id = p_gym_id and m.status = 'active' and m.id <> p_member_id and m.email_hmac = p_hmac;
      if v_dups is not null then
        return jsonb_build_object('status', 'duplicate', 'candidates', v_dups);
      end if;
    end if;
  end if;

  update public.gym_members
     set email_encrypted = p_enc, email_hmac = p_hmac, email_hint = p_hint
   where id = p_member_id and gym_id = p_gym_id;

  perform private.audit('member.email_set', p_gym_id, 'gym_member', p_member_id);
  return jsonb_build_object('status', 'updated');
end $$;

create or replace function public.archive_gym_member(p_gym_id uuid, p_member_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  if exists (select 1 from public.memberships ms
              where ms.gym_id = p_gym_id and ms.gym_member_id = p_member_id and ms.status = 'active') then
    perform private.fail('HAS_ACTIVE_MEMBERSHIP');
  end if;

  update public.gym_members set status = 'archived'
   where id = p_member_id and gym_id = p_gym_id and status = 'active';
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('member.archive', p_gym_id, 'gym_member', p_member_id, nullif(btrim(coalesce(p_reason, '')), ''));
end $$;

create or replace function public.unarchive_gym_member(p_gym_id uuid, p_member_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  update public.gym_members set status = 'active'
   where id = p_member_id and gym_id = p_gym_id and status = 'archived';
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('member.unarchive', p_gym_id, 'gym_member', p_member_id);
end $$;

call private.apply_grants();


