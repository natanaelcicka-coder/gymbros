-- Si dos beneficios coinciden, el último en retirarse recupera la cuota del primero.
create or replace function public.clear_membership_pause(p_gym_id uuid, p_membership_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today   date := private.gym_today(p_gym_id);
  v_ms      public.memberships%rowtype;
  v_plan    public.gym_plans%rowtype;
  v_revived integer := 0;
  v_index   integer;
  v_back    integer;
  v_start   date;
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

  update public.memberships set paused_from = null, paused_until = null where id = p_membership_id;

  if v_ms.paused_from is not null then
    -- Las que anuló esta pausa, salvo las que igual no se cobrarían (pase libre o baja).
    update public.invoices i
       set voided_at = null, void_reason = null, voided_by = null
     where i.membership_id = p_membership_id
       and i.void_reason in ('Pausa del plan', 'Pase libre')
       and i.period_start >= v_ms.paused_from and i.period_start < v_ms.paused_until
       and (i.period_start >= v_today or (v_today - v_ms.paused_from) * 2 < i.period_end - i.period_start)
       and not (v_ms.free_from is not null and i.period_start >= v_ms.free_from and i.period_start < v_ms.free_until)
       and (v_ms.cancel_effective_date is null or i.period_start < v_ms.cancel_effective_date);

    get diagnostics v_revived = row_count;
    if v_revived > 0 then
      -- La gracia del recargo de las revividas corre desde hoy, como la de una cuota recién emitida.
      update public.memberships
         set pause_resumed_on = v_today, pause_resumed_from = v_ms.paused_from
       where id = p_membership_id;
      perform private.apply_member_credit(p_gym_id, v_ms.gym_member_id);
    end if;

    -- La emisión avanza de a un período. Se retrocede hasta el primero que salteó por la pausa (no tiene
    -- cuota) y que ahora se cobra, para que lo vuelva a recorrer; los que ya tienen cuota no se duplican.
    select * into v_plan from public.gym_plans p where p.id = v_ms.plan_id;
    v_index := v_ms.periods_emitted;
    loop
      v_index := v_index - 1;
      exit when v_index < 0;
      v_start := private.period_start(v_ms.anchor_date, v_plan.period_unit, v_plan.period_count, v_index);
      exit when v_start < v_ms.paused_from;
      if v_start < v_ms.paused_until
         and (v_start >= v_today
              or (v_today - v_ms.paused_from) * 2
                 < private.period_start(v_ms.anchor_date, v_plan.period_unit, v_plan.period_count, v_index + 1) - v_start)
         and not (v_ms.free_from is not null and v_start >= v_ms.free_from and v_start < v_ms.free_until)
         and not exists (select 1 from public.invoices i
                          where i.membership_id = p_membership_id and i.period_index = v_index) then
        v_back := v_index;
      end if;
    end loop;
    if v_back is not null then
      update public.memberships set periods_emitted = v_back where id = p_membership_id;
    end if;
  end if;
  perform private.emit_invoices_for_membership(p_membership_id);

  -- Cuántas cuotas volvieron a cobrarse: sin esto el registro no muestra que reanudar movió plata.
  perform private.audit('membership.pause_clear', p_gym_id, 'membership', p_membership_id, null,
                        jsonb_build_object('invoices_revived', v_revived));
end $$;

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
     and i.void_reason in ('Pausa del plan', 'Pase libre')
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
