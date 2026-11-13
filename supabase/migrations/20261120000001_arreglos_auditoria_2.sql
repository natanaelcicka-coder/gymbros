-- Arreglos de la segunda auditoría. Cada función reemplaza a su versión anterior completa.

-- 4. El tope de búsquedas cortaba a recepción a principio de mes: cada carga o página del listado de Socios
--    contaba como búsqueda. Ahora solo cuenta buscar por texto o por teléfono, con un tope más alto.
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
  -- El tope es contra la enumeración de socios por nombre o teléfono, no contra listar.
  if nullif(btrim(p_query), '') is not null or p_phone_hmac is not null then
    perform private.rate_limit('member_search:' || (select auth.uid()), 1000, 3600);
  end if;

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

-- 13. La emisión diaria bloqueaba y reescribía todas las membresías activas aunque no les tocara cuota.
--     Ahora el job solo toma las que tienen un período dentro de la ventana de emisión.
-- atajo: sigue siendo una sola transacción para todo el job; si un día tarda minutos, pasarlo a un procedure con commit por lote.
create or replace function private.job_emit_invoices()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run    bigint := private.job_start('emit_invoices');
  v_id     uuid;
  v_n      integer := 0;
  v_err    integer := 0;
  v_last   text;
begin
  for v_id in
    select ms.id from public.memberships ms
    join public.gyms g on g.id = ms.gym_id and g.status = 'active'
    join public.gym_plans pl on pl.id = ms.plan_id
    join public.gym_settings s on s.gym_id = ms.gym_id
    where ms.status = 'active'
      -- La misma condición con la que emit_invoices_for_membership sale sin emitir (gym_today = esta fecha).
      and private.period_start(ms.anchor_date, pl.period_unit, pl.period_count, ms.periods_emitted)
          <= (now() at time zone g.timezone)::date + s.invoice_lead_days
  loop
    begin
      v_n := v_n + private.emit_invoices_for_membership(v_id);
    exception when others then
      v_err := v_err + 1;
      v_last := sqlerrm;
    end;
  end loop;
  perform private.job_finish(v_run, v_n, v_err, v_last);
end $$;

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

  -- Sin avance no se escribe: no mueve updated_at ni genera una versión nueva de la fila.
  if m.periods_emitted <> v_initial then
    update public.memberships set periods_emitted = m.periods_emitted where id = m.id;
  end if;
  if v_emitted > 0 then
    perform private.apply_member_credit(m.gym_id, m.gym_member_id);
  end if;
  return v_emitted;
end $$;

-- 18. Una baja deja viva la cuota de un período posterior que ya tenía un pago parcial (no se anula para no
--     perder ese pago). Esa cuota no es mora: no genera recargo ni aparece en Morosos.
--     Qué hacer con lo ya pagado (devolverlo o dejarlo como saldo a favor) es la decisión DEC-05 del dueño.
create or replace function private.job_apply_late_fees()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run bigint := private.job_start('apply_late_fees');
  v_n   integer;
begin
  insert into public.invoice_adjustments (gym_id, invoice_id, kind, amount, reason)
  select b.gym_id, b.invoice_id, 'late_fee',
         case s.late_fee_type when 'fixed' then s.late_fee_value
                              else round(b.amount * s.late_fee_value / 100, 2) end,
         'Recargo automático por mora'
  from public.invoice_balances b
  join public.gym_settings s on s.gym_id = b.gym_id
  join public.gyms g on g.id = b.gym_id and g.status = 'active'
  where b.status in ('open', 'partial')
    and s.late_fee_type <> 'none'
    and s.late_fee_value > 0
    and b.due_date + s.late_fee_after_days < (now() at time zone g.timezone)::date
    and (case s.late_fee_type when 'fixed' then s.late_fee_value
                              else round(b.amount * s.late_fee_value / 100, 2) end) > 0
    and not exists (
      select 1 from public.memberships ms
       where ms.id = b.membership_id
         and ms.cancel_effective_date is not null and b.period_start >= ms.cancel_effective_date)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  perform private.job_finish(v_run, v_n, 0);
end $$;

create or replace function public.list_debtors(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date;
  v_total numeric(12,2);
  v_count integer;
  v_items jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  v_today := private.gym_today(p_gym_id);

  with overdue as (
    select m.id,
           m.display_name,
           m.phone_hint,
           (m.user_id is not null) as linked,
           sum(b.balance)::numeric(12,2) as overdue_total,
           min(b.due_date)                 as oldest_due_date
      from public.invoice_balances b
      join public.gym_members m on m.id = b.gym_member_id and m.gym_id = b.gym_id
     where b.gym_id = p_gym_id
       and b.status in ('open', 'partial')
       and b.due_date < v_today
       and m.status = 'active'
       and not exists (
         select 1 from public.memberships ms
          where ms.id = b.membership_id
            and ms.cancel_effective_date is not null and b.period_start >= ms.cancel_effective_date)
     group by m.id, m.display_name, m.phone_hint, m.user_id
  )
  select coalesce(sum(overdue_total), 0)::numeric(12,2),
         count(*)::int,
         coalesce(
           jsonb_agg(
             jsonb_build_object(
               'gym_member_id', id,
               'display_name', display_name,
               'phone_hint', phone_hint,
               'linked', linked,
               'overdue_total', overdue_total::text,
               'oldest_due_date', oldest_due_date,
               'days_overdue', v_today - oldest_due_date
             )
             order by (v_today - oldest_due_date) desc, display_name
           ),
           '[]'::jsonb
         )
    into v_total, v_count, v_items
    from overdue;

  -- El total va en la base para que la pantalla no sume plata en JS.
  return jsonb_build_object('overdue_total', v_total::text, 'members', v_count, 'items', v_items);
end $$;

call private.apply_grants();
