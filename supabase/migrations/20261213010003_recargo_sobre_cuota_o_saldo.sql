-- Decisión del dueño (13/12): el recargo en porcentaje se calcula sobre la base que elige el dueño en
-- Configuración: la cuota completa ('invoice', lo de siempre) o lo que el socio todavía debe ('balance').
-- Ejemplo: cuota $30.000, pagó $20.000, 10 %: $3.000 sobre la cuota, $1.000 sobre lo que debe.
alter table public.gym_settings
  add column late_fee_percent_base text not null default 'invoice'
    check (late_fee_percent_base in ('invoice', 'balance'));

-- Copia de 20261111000001 con la base del porcentaje. Cambia la firma: se borra la anterior para que la
-- llamada con nombres no quede ambigua entre las dos.
-- Null deja la base que estaba: la app de antes del cambio no la manda y no se la pisa al guardar.
drop function if exists public.update_gym_settings(uuid, integer, integer, integer, text, numeric, integer, integer);
create function public.update_gym_settings(
  p_gym_id uuid, p_grace_days integer, p_due_soon_days integer, p_invoice_lead_days integer,
  p_late_fee_type text, p_late_fee_value numeric, p_late_fee_after_days integer, p_inactivity_alert_days integer,
  p_late_fee_percent_base text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old_base text;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_grace_days is null or p_grace_days not between 0 and 60 then perform private.fail('INVALID_INPUT', 'grace_days'); end if;
  if p_due_soon_days is null or p_due_soon_days not between 0 and 30 then perform private.fail('INVALID_INPUT', 'due_soon_days'); end if;
  if p_invoice_lead_days is null or p_invoice_lead_days not between 0 and 31 then perform private.fail('INVALID_INPUT', 'invoice_lead_days'); end if;
  if p_late_fee_type is null or p_late_fee_type not in ('none', 'fixed', 'percent') then perform private.fail('INVALID_INPUT', 'late_fee_type'); end if;
  if p_late_fee_value is null or p_late_fee_value < 0 then perform private.fail('INVALID_INPUT', 'late_fee_value'); end if;
  if p_late_fee_type = 'percent' and p_late_fee_value > 100 then perform private.fail('INVALID_INPUT', 'late_fee_value'); end if;
  if p_late_fee_after_days is null or p_late_fee_after_days not between 0 and 90 then perform private.fail('INVALID_INPUT', 'late_fee_after_days'); end if;
  if p_inactivity_alert_days is null or p_inactivity_alert_days not between 3 and 90 then perform private.fail('INVALID_INPUT', 'inactivity_alert_days'); end if;
  if p_late_fee_percent_base is not null and p_late_fee_percent_base not in ('invoice', 'balance') then
    perform private.fail('INVALID_INPUT', 'late_fee_percent_base');
  end if;

  select s.late_fee_percent_base into v_old_base from public.gym_settings s where s.gym_id = p_gym_id for update;

  update public.gym_settings
     set grace_days = p_grace_days, due_soon_days = p_due_soon_days, invoice_lead_days = p_invoice_lead_days,
         late_fee_type = p_late_fee_type, late_fee_value = p_late_fee_value,
         late_fee_after_days = p_late_fee_after_days, inactivity_alert_days = p_inactivity_alert_days,
         late_fee_percent_base = coalesce(p_late_fee_percent_base, late_fee_percent_base)
   where gym_id = p_gym_id;

  -- La base mueve plata de los socios: el registro guarda cuál quedó y cuál había.
  perform private.audit('gym.settings', p_gym_id, 'gym', p_gym_id, null,
                        jsonb_build_object('late_fee_percent_base', coalesce(p_late_fee_percent_base, v_old_base),
                                           'late_fee_percent_base_before', v_old_base));
end $$;

-- Copia de 20261209110003: el porcentaje se aplica sobre la cuota o sobre el saldo, según gym_settings.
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
                              else round(case s.late_fee_percent_base when 'balance' then b.balance else b.amount end
                                                   * s.late_fee_value / 100, 2) end,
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
                              else round(case s.late_fee_percent_base when 'balance' then b.balance else b.amount end
                                                   * s.late_fee_value / 100, 2) end) > 0
    and not exists (
      select 1 from public.memberships ms
       where ms.id = b.membership_id
         and ms.cancel_effective_date is not null and b.period_start >= ms.cancel_effective_date)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  perform private.job_finish(v_run, v_n, 0);
end $$;

call private.apply_grants();
