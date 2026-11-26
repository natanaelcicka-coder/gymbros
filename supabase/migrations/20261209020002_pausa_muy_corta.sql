-- Auditoría 4, A4 (decisión del dueño del 26/11: rechazar): el período que empieza dentro de una pausa
-- no se cobra, dure lo que dure la pausa. Una pausa de un día sobre la renovación regalaba el mes (o el
-- trimestre, o el año), y la puede cargar recepción. Ahora la pausa tiene que durar al menos la mitad del
-- período que deja sin cobrar.

-- Copia de 20261125000002: suma el rechazo de la pausa muy corta y guarda las fechas en la auditoría.
create or replace function public.pause_membership(
  p_gym_id uuid, p_membership_id uuid, p_from date, p_until date
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
  v_plan  public.gym_plans%rowtype;
  v_index integer;
  v_start date;
  v_end   date;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  -- Mismo orden de bloqueo que el cobro: primero la ficha del socio, después la membresía.
  perform 1 from public.gym_members gm
   where gm.id = (select m.gym_member_id from public.memberships m where m.id = p_membership_id and m.gym_id = p_gym_id)
     for update;
  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if p_from is null or p_from < v_today then perform private.fail('INVALID_INPUT', 'from'); end if;
  if p_until is null or p_until <= p_from then perform private.fail('INVALID_INPUT', 'until'); end if;
  if p_until - p_from > 180 then perform private.fail('INVALID_INPUT', 'too_long'); end if;
  -- Una pausa en curso no se pisa: se reanuda primero.
  if v_ms.paused_from is not null and v_ms.paused_from <= v_today and v_ms.paused_until > v_today then
    perform private.fail('ALREADY_EXISTS', 'pause');
  end if;
  -- Cada período que empieza dentro de la pausa queda sin cobrar: la pausa tiene que durar al menos la
  -- mitad de ese período. El anterior al último emitido ya empezó antes de hoy: se arranca desde ahí.
  select * into v_plan from public.gym_plans p where p.id = v_ms.plan_id;
  v_index := greatest(v_ms.periods_emitted - 1, 0);
  loop
    v_start := private.period_start(v_ms.anchor_date, v_plan.period_unit, v_plan.period_count, v_index);
    exit when v_start >= p_until;
    v_end := private.period_start(v_ms.anchor_date, v_plan.period_unit, v_plan.period_count, v_index + 1);
    if v_start >= p_from and (p_until - p_from) * 2 < v_end - v_start
       -- Los que igual no se cobran (pase libre o baja) no cuentan.
       and not (v_ms.free_from is not null and v_start >= v_ms.free_from and v_start < v_ms.free_until)
       and (v_ms.cancel_effective_date is null or v_start < v_ms.cancel_effective_date) then
      perform private.fail('PAUSE_TOO_SHORT');
    end if;
    v_index := v_index + 1;
  end loop;
  -- El mismo rango y el mismo criterio de "tiene pagos" que private.void_unpaid_invoices.
  if exists (
    select 1 from public.invoices i
     where i.membership_id = p_membership_id
       and i.voided_at is null
       and i.period_start >= p_from and i.period_start < p_until
       and exists (
         select 1 from public.payment_allocations pa
          where pa.invoice_id = i.id
            and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id))
  ) then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  update public.memberships
     set paused_from = p_from, paused_until = p_until
   where id = p_membership_id;
  perform private.void_unpaid_invoices(p_membership_id, p_from, p_until, 'Pausa del plan');

  -- Con las fechas: sin ellas el registro no dice qué períodos dejó sin cobrar la pausa.
  perform private.audit('membership.pause', p_gym_id, 'membership', p_membership_id, null,
                        jsonb_build_object('from', p_from, 'until', p_until));
end $$;

call private.apply_grants();
