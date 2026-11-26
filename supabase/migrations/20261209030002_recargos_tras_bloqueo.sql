-- Cuarta auditoría (25/11) B23: al salir de solo lectura (o de una suspensión), todas las cuotas vencidas
-- durante el bloqueo recibían el recargo en la primera corrida, sin que recepción pudiera cobrarlas antes.

-- Los días de gracia del recargo no se cuentan desde antes de esta fecha. Null = sin tope.
alter table public.gym_settings add column late_fees_from date;

-- Copia de 20261126000002_emision_y_recargos_casos_borde.sql. Cada noche deja late_fees_from en "hoy" en los
-- gimnasios que no pueden cargar pagos, y la suma al greatest: la gracia vuelve a correr al destrabarse.
-- atajo: si el gimnasio se destraba entre la medianoche y esta corrida (una baja programada), queda la
-- fecha de anoche y con 0 días de gracia el recargo sale esa misma noche; mejorar si alguien lo reporta.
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
  join public.gym_settings s on s.gym_id = b.gym_id
  join writable_gyms g on g.id = b.gym_id
  where b.status in ('open', 'partial')
    and s.late_fee_type <> 'none'
    and s.late_fee_value > 0
    -- greatest ignora los null: sin late_fees_from queda la regla de antes.
    and greatest(b.due_date, (i.created_at at time zone g.timezone)::date, s.late_fees_from) + s.late_fee_after_days < g.today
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
