-- Auditoría 3 #5: quitar un pase libre dejaba sin cobrar el período que el pase había anulado o salteado.
-- Ahora las cuotas anuladas por el pase de hoy en adelante vuelven a estar vigentes, y el período que la
-- emisión salteó por el pase se emite. Queda exactamente una cuota vigente por período.

-- Copia de 20261110000003: una cuota anulada sigue siendo inmutable, salvo la que anuló un pase libre,
-- que se puede revivir (volver a vigente sin tocar nada más) cuando se quita el pase.
create or replace function private.invoices_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'IMMUTABLE_ROW' using errcode = 'P0001';
  end if;
  if old.voided_at is not null
     and not (old.void_reason = 'Pase libre'
              and new.voided_at is null and new.void_reason is null and new.voided_by is null) then
    raise exception 'IMMUTABLE_ROW' using errcode = 'P0001';
  end if;
  if (new.gym_id, new.gym_member_id, new.membership_id, new.period_index, new.period_start,
      new.period_end, new.due_date, new.amount, new.currency, new.plan_price_id, new.created_at)
     is distinct from
     (old.gym_id, old.gym_member_id, old.membership_id, old.period_index, old.period_start,
      old.period_end, old.due_date, old.amount, old.currency, old.plan_price_id, old.created_at)
  then
    raise exception 'IMMUTABLE_ROW' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- -----------------------------------------------------------------------------
-- Copia de 20261128000001: bloquea la ficha antes que la membresía (como grant_free_pass), revive las
-- cuotas que anuló el pase y hace que la emisión vuelva a recorrer el período que salteó.
-- Un pase en curso termina hoy; uno que todavía no arrancó (o arrancó hoy) se borra.
-- atajo: un período que ya arrancó dentro del pase no se cobra para atrás; si hace falta, se le carga a mano.
-- -----------------------------------------------------------------------------
create or replace function public.end_free_pass(p_gym_id uuid, p_membership_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := private.gym_today(p_gym_id);
  v_ms    public.memberships%rowtype;
  v_plan  public.gym_plans%rowtype;
  v_revived integer;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  -- Mismo orden de bloqueo que el cobro: primero la ficha del socio, después la membresía.
  perform 1 from public.gym_members gm
   where gm.id = (select m.gym_member_id from public.memberships m where m.id = p_membership_id and m.gym_id = p_gym_id)
     for update;
  select * into v_ms from public.memberships m
   where m.id = p_membership_id and m.gym_id = p_gym_id and m.status = 'active' for update;
  if not found or v_ms.free_until is null or v_ms.free_until <= v_today then
    perform private.fail('NOT_FOUND');
  end if;

  if v_ms.free_from < v_today then
    update public.memberships set free_until = v_today where id = p_membership_id;
  else
    update public.memberships set free_from = null, free_until = null where id = p_membership_id;
  end if;

  -- Las que anuló este pase de hoy en adelante, salvo las que igual no se cobrarían (pausa o baja).
  update public.invoices i
     set voided_at = null, void_reason = null, voided_by = null
   where i.membership_id = p_membership_id
     and i.void_reason = 'Pase libre'
     and i.period_start >= greatest(v_today, v_ms.free_from) and i.period_start < v_ms.free_until
     and not (v_ms.paused_from is not null and i.period_start >= v_ms.paused_from and i.period_start < v_ms.paused_until)
     and (v_ms.cancel_effective_date is null or i.period_start < v_ms.cancel_effective_date);

  get diagnostics v_revived = row_count;
  if v_revived > 0 then
    perform private.apply_member_credit(p_gym_id, v_ms.gym_member_id);
  end if;

  -- La emisión recorre como mucho un período que empieza hoy o después. Si lo salteó por el pase
  -- (no tiene cuota), se retrocede uno para que lo vuelva a recorrer y lo emita.
  select * into v_plan from public.gym_plans p where p.id = v_ms.plan_id;
  if v_ms.periods_emitted > 0
     and private.period_start(v_ms.anchor_date, v_plan.period_unit, v_plan.period_count, v_ms.periods_emitted - 1) >= v_today
     and not exists (select 1 from public.invoices i
                      where i.membership_id = p_membership_id and i.period_index = v_ms.periods_emitted - 1) then
    update public.memberships set periods_emitted = v_ms.periods_emitted - 1 where id = p_membership_id;
  end if;
  perform private.emit_invoices_for_membership(p_membership_id);

  -- Cuántas cuotas volvieron a cobrarse: sin esto el registro no muestra que el pase movió plata.
  perform private.audit('membership.free_pass_end', p_gym_id, 'membership', p_membership_id, null,
                        jsonb_build_object('invoices_revived', v_revived));
end $$;

call private.apply_grants();
