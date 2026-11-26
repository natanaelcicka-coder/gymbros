-- Cuarta auditoría (25/11), menor: con un plan de período diario todos los días vence una cuota y otra está
-- por vencer, y el socio recibía los dos avisos (app + mail + push cada uno) cada mañana.

-- Copia de 20261118000001_pulidos_pre_piloto.sql: solo suma el distinct on y su order by.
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
