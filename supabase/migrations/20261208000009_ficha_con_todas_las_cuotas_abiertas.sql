-- La ficha del socio trae todas las cuotas abiertas o parciales, no solo las que entraban entre las 24 últimas
-- (auditoría del 16/11, #13). La pantalla cuenta las cuotas por pagar y las vencidas con esa lista, y solo desde
-- ahí se ajusta o anula una cuota: con un plan diario, o con las últimas anuladas, la ficha mostraba menos deuda
-- que Cobrar y las cuotas viejas no se podían corregir. Pagadas y anuladas siguen con el tope de 24.

-- Copia de 20261128000001_pase_libre.sql: 'invoices' suma todas las abiertas o parciales a las 24 últimas de las demás.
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
    v_result := v_result || jsonb_build_object(
      'medical_expires_on', (select max(c.expires_on) from public.medical_clearances c
                              where c.gym_id = p_gym_id and c.gym_member_id = v_member.id)
    );
  end if;

  perform private.audit('member.view', p_gym_id, 'gym_member', v_member.id);
  return v_result;
end $$;

call private.apply_grants();
