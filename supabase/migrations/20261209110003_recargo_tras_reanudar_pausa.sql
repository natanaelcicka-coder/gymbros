-- Revisión de la auditoría 4: reanudar una pausa revive la cuota que había anulado. Si ya estaba vencida,
-- el recargo caía esa misma noche, por días en que la cuota estaba anulada y no se podía pagar. Ahora la
-- cuota revivida tiene la misma gracia que una recién emitida, contada desde el día en que vuelve.
-- invoices es inmutable: la fecha se guarda en la membresía, con el inicio de la pausa para saber a qué
-- cuotas alcanza (todas las de esa pausa que siguen vigentes fueron revividas: con pagos no se pausa).
-- atajo: guarda solo la última reanudación; si se pausa y reanuda otra vez dentro de la gracia, las
-- revividas antes cuentan desde su vencimiento. Si molesta, se guarda la fecha por cuota.
alter table public.memberships
  add column pause_resumed_on   date,
  add column pause_resumed_from date;

-- Copia de 20261209020001: al revivir cuotas guarda el día y el inicio de la pausa.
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
       and i.void_reason = 'Pausa del plan'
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

-- Copia de 20261209030006: suma la reanudación de la pausa al greatest de la gracia.
create or replace function private.job_apply_late_fees()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run bigint := private.job_start('apply_late_fees');
  v_n   integer;
begin
  update public.gym_settings s
     set late_fees_from = (now() at time zone g.timezone)::date
    from public.gyms g
   where g.id = s.gym_id
     and private.gym_write_block(g.id) is not null
     and s.late_fees_from is distinct from (now() at time zone g.timezone)::date;

  with writable_gyms as materialized (
    select g.id, g.timezone, (now() at time zone g.timezone)::date as today
      from public.gyms g
     where g.status = 'active' and private.gym_write_block(g.id) is null
  )
  insert into public.invoice_adjustments (gym_id, invoice_id, kind, amount, reason)
  select b.gym_id, b.invoice_id, 'late_fee',
         case s.late_fee_type when 'fixed' then s.late_fee_value
                              else round(b.amount * s.late_fee_value / 100, 2) end,
         'Recargo automático por mora'
  from public.invoice_balances b
  join public.invoices i on i.id = b.invoice_id
  join public.memberships ms on ms.id = i.membership_id
  join public.gym_members m on m.id = b.gym_member_id and m.status = 'active'
  join public.gym_settings s on s.gym_id = b.gym_id
  join writable_gyms g on g.id = b.gym_id
  where b.status in ('open', 'partial')
    and s.late_fee_type <> 'none'
    and s.late_fee_value > 0
    -- greatest ignora los null: sin late_fees_from ni reanudación queda la regla de antes. Una cuota que
    -- anuló una pausa y revivió al reanudar cuenta la gracia desde ese día: antes no se podía pagar.
    and greatest(b.due_date, (i.created_at at time zone g.timezone)::date, s.late_fees_from,
                 case when i.period_start >= ms.pause_resumed_from then ms.pause_resumed_on end)
        + s.late_fee_after_days < g.today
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

call private.apply_grants();
