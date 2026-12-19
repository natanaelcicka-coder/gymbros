-- Cuarta auditoría (25/11), menor: la deuda de una ficha archivada ya no figura en Morosos ni en Reportes,
-- pero seguía sumando recargos y mandándole recordatorios a quien se fue. Al reactivar la ficha vuelven.

-- Copia de 20261209030002_recargos_tras_bloqueo.sql: solo suma el join a gym_members (ficha activa).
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
  join public.gym_members m on m.id = b.gym_member_id and m.status = 'active'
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

-- Copia de 20261209030005_un_aviso_de_cuota_por_socio.sql: solo suma el join a gym_members (ficha activa).
create or replace function private.job_due_reminders()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run  bigint := private.job_start('due_reminders');
  r      record;
  v_n    integer := 0;
  v_err  integer := 0;
  v_last text;
begin
  for r in
    -- Un aviso por socio y por corrida, el de la cuota más vieja: con un plan por día (o dos planes)
    -- salían "vencida" y "por vencer" juntos todas las mañanas.
    select distinct on (b.gym_member_id)
           b.invoice_id, b.gym_id, b.gym_member_id, b.due_date, g.name as gym_name,
           (now() at time zone g.timezone)::date as today, s.due_soon_days
    from public.invoice_balances b
    join public.gyms g on g.id = b.gym_id and g.status = 'active'
    join public.gym_members m on m.id = b.gym_member_id and m.status = 'active'
    join public.gym_settings s on s.gym_id = b.gym_id
    where b.status in ('open', 'partial')
      -- P3-15: por rango y no por igualdad, para que un día sin job no pierda avisos; el dedupe_key
      -- de notify_member evita repetirlos. Atrasos de hasta 3 días: más viejos ya no tienen sentido.
      -- Con due_soon_days = 0 el aviso sale el mismo día del vencimiento, como antes.
      and (b.due_date between (now() at time zone g.timezone)::date + least(1, s.due_soon_days)
                          and (now() at time zone g.timezone)::date + s.due_soon_days
        or b.due_date between (now() at time zone g.timezone)::date - 3
                          and (now() at time zone g.timezone)::date - 1)
    order by b.gym_member_id, b.due_date, b.invoice_id
  loop
    begin
      if r.due_date < r.today then
        perform private.notify_member(r.gym_id, r.gym_member_id, 'invoice_overdue.v1',
          jsonb_build_object('gym_name', r.gym_name, 'due_date', r.due_date),
          'overdue:' || r.invoice_id);
      else
        perform private.notify_member(r.gym_id, r.gym_member_id, 'invoice_due_soon.v1',
          jsonb_build_object('gym_name', r.gym_name, 'due_date', r.due_date),
          'due_soon:' || r.invoice_id);
      end if;
      v_n := v_n + 1;
    exception when others then
      v_err := v_err + 1;
      v_last := sqlerrm;
    end;
  end loop;
  perform private.job_finish(v_run, v_n, v_err, v_last);
end $$;

call private.apply_grants();
