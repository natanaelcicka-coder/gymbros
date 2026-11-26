-- Auditoría 4 (B18): el apto del socio se leía con dos reglas. El kiosco (private.medical_valid) mira el ÚLTIMO
-- apto cargado; la ficha, la lista de socios y el filtro «apto» miraban cualquiera sin vencer (el vencimiento más
-- lejano). Como un apto no se edita ni se borra, uno cargado con la fecha mal (por ejemplo 2036) dejaba a la ficha
-- diciendo «vigente» para siempre, aunque el kiosco dijera «vencido». Ahora todos miran el último cargado: un apto
-- mal cargado se corrige cargando otro.

-- Copia de 20261208000009: medical_valid y medical_expires_on salen del último apto cargado.
create or replace function public.get_gym_member(p_gym_id uuid, p_member_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_trainer boolean;
  v_is_owner   boolean;
  v_today      date;
  v_member     public.gym_members%rowtype;
  v_apto       date;
  v_result     jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);
  v_is_owner := private.has_gym_role(p_gym_id, array['owner']);
  v_is_trainer := not private.has_gym_role(p_gym_id, array['owner', 'reception']);
  v_today := private.gym_today(p_gym_id);

  select * into v_member from public.gym_members m where m.id = p_member_id and m.gym_id = p_gym_id;
  if not found then perform private.fail('NOT_FOUND'); end if;

  -- El apto que vale es el último cargado, como en el kiosco (private.medical_valid).
  select c.expires_on into v_apto from public.medical_clearances c
   where c.gym_id = p_gym_id and c.gym_member_id = v_member.id
   order by c.created_at desc limit 1;

  v_result := jsonb_build_object(
    'gym_member_id', v_member.id,
    'display_name', v_member.display_name,
    'status', v_member.status,
    'source', v_member.source,
    'linked', v_member.user_id is not null,
    'phone_hint', v_member.phone_hint,
    'email_hint', v_member.email_hint,
    'access_status', private.member_access_status(v_member.id),
    'medical_valid', coalesce(v_apto >= v_today, false),
    'checkins', coalesce((
      select jsonb_agg(jsonb_build_object('created_at', k.created_at, 'method', k.method,
                                          'access_status', k.access_status) order by k.created_at desc)
      from (select * from public.checkins k
             where k.gym_id = p_gym_id and k.gym_member_id = v_member.id
             order by k.created_at desc limit 30) k
    ), '[]'::jsonb)
  );

  -- El entrenador solo ve nombre, estado, apto y check-ins (03 §5.3).
  -- P3-08: tampoco las pistas de contacto, y la apertura queda auditada como la de cualquiera.
  if v_is_trainer then
    perform private.audit('member.view', p_gym_id, 'gym_member', v_member.id);
    return (v_result - 'phone_hint' - 'email_hint') || jsonb_build_object('viewer_role', 'trainer');
  end if;

  v_result := v_result || jsonb_build_object(
    'viewer_role', case when v_is_owner then 'owner' else 'reception' end,
    'credit', coalesce((select c.credit from public.member_credits c
                         where c.gym_id = p_gym_id and c.gym_member_id = v_member.id), 0),
    -- Mismo criterio que search_gym_members; como texto para que no pase por un float en JS.
    'balance_due', (
      select coalesce(sum(b.balance), 0)::numeric(12,2)::text
        from public.invoice_balances b
       where b.gym_id = p_gym_id and b.gym_member_id = v_member.id and b.status in ('open', 'partial')
    ),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
               'membership_id', ms.id, 'plan_id', ms.plan_id, 'plan_name', pl.name,
               'status', ms.status, 'start_date', ms.start_date,
               'cancel_effective_date', ms.cancel_effective_date,
               'paused_from', ms.paused_from, 'paused_until', ms.paused_until,
               'free_from', ms.free_from, 'free_until', ms.free_until) order by ms.start_date desc)
      from public.memberships ms join public.gym_plans pl on pl.id = ms.plan_id
      where ms.gym_id = p_gym_id and ms.gym_member_id = v_member.id
    ), '[]'::jsonb),
    -- Todas las que se deben (la ficha las cuenta y desde acá se anulan) y, de historial, las 24 últimas.
    -- atajo: las abiertas no tienen tope; si un socio acumula cientos, paginar la lista.
    'invoices', coalesce((
      select jsonb_agg(row_to_json(i)::jsonb order by i.due_date desc)
      from (
        (select b.invoice_id, b.membership_id, b.period_start, b.period_end, b.due_date,
                b.amount, b.adjustments, b.paid, b.balance, b.status
           from public.invoice_balances b
          where b.gym_id = p_gym_id and b.gym_member_id = v_member.id and b.status in ('open', 'partial'))
        union all
        (select b.invoice_id, b.membership_id, b.period_start, b.period_end, b.due_date,
                b.amount, b.adjustments, b.paid, b.balance, b.status
           from public.invoice_balances b
          where b.gym_id = p_gym_id and b.gym_member_id = v_member.id and b.status not in ('open', 'partial')
          order by b.due_date desc limit 24)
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
    v_result := v_result || jsonb_build_object('medical_expires_on', v_apto);
  end if;

  perform private.audit('member.view', p_gym_id, 'gym_member', v_member.id);
  return v_result;
end $$;

-- Copia de 20261126000001: la columna medical_valid y el filtro «apto» salen del último apto cargado.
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
  v_is_trainer := not private.has_gym_role(p_gym_id, array['owner', 'reception']);
  -- El entrenador no ve contactos: buscar por teléfono le confirmaría de quién es un número. Va antes del
  -- tope para que su respuesta no cambie según el índice que mande.
  if p_phone_hmac is not null and v_is_trainer then perform private.fail('FORBIDDEN'); end if;
  -- El tope es contra la enumeración de socios por nombre o teléfono, no contra listar. El teléfono de un
  -- pedido pendiente lo puso quien pidió ingresar, no quien busca: Solicitudes lo cruza sin gastar el tope
  -- (con el QR recién pegado son cientos de pedidos y recepción se quedaba sin buscador).
  if nullif(btrim(p_query), '') is not null
     or (p_phone_hmac is not null and not exists (
           select 1 from public.gym_join_requests r
            where r.gym_id = p_gym_id and r.status = 'pending' and r.phone_hmac = p_phone_hmac)) then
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
  if p_filter is not null and p_filter not in ('deuda', 'apto', 'green', 'yellow', 'red') then perform private.fail('INVALID_INPUT', 'filter'); end if;

  v_is_owner := private.has_gym_role(p_gym_id, array['owner']);
  -- El entrenador no ve plata: tampoco puede filtrar por deuda.
  if p_filter = 'deuda' and v_is_trainer then perform private.fail('FORBIDDEN'); end if;
  v_today := private.gym_today(p_gym_id);

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.display_name), '[]'::jsonb) into v_items
  from (
    select m.id as gym_member_id,
           m.member_number,
           m.display_name,
           case when v_is_trainer then null else m.phone_hint end as phone_hint,
           case when v_is_trainer then null else m.email_hint end as email_hint,
           (m.user_id is not null) as linked,
           m.status,
           private.member_access_status(m.id) as access_status,
           coalesce(apto.expires_on >= v_today, false) as medical_valid,
           case when v_is_trainer then null else (
             select coalesce(sum(b.balance), 0)::numeric(12,2)
               from public.invoice_balances b
              where b.gym_id = p_gym_id and b.gym_member_id = m.id and b.status in ('open', 'partial')
           ) end as balance_due,
           (select max(k.created_at) from public.checkins k
             where k.gym_id = p_gym_id and k.gym_member_id = m.id) as last_checkin_at
      from public.gym_members m
      -- El apto que vale es el último cargado, como en el kiosco (private.medical_valid).
      left join lateral (
        select c.expires_on from public.medical_clearances c
         where c.gym_id = p_gym_id and c.gym_member_id = m.id
         order by c.created_at desc limit 1
      ) apto on true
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
       and (p_filter is distinct from 'apto'
            or coalesce(apto.expires_on < case when v_is_owner then v_today + 31 else v_today end, true))
       -- Semáforo: el mismo cálculo que la columna access_status, para que la pastilla y el ícono coincidan.
       -- atajo: calcula el semáforo socio por socio; si un gimnasio pasa de unos miles de socios, guardarlo en una columna.
       and (p_filter is null or p_filter not in ('green', 'yellow', 'red')
            or private.member_access_status(m.id) = p_filter)
     order by m.display_name
     limit p_limit offset p_offset
  ) t;

  -- Auditoría sin el texto buscado (AGENTS.md §2.6).
  perform private.audit('member.search', p_gym_id, 'gym', null, null,
                        jsonb_build_object('status', p_status, 'has_query', p_query is not null, 'filter', p_filter));
  return v_items;
end $$;

call private.apply_grants();
