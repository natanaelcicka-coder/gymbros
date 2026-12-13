create or replace function private.emit_invoices_for_membership(p_membership_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  m        public.memberships%rowtype;
  pl       public.gym_plans%rowtype;
  v_lead   integer;
  v_today  date;
  v_start  date;
  v_end    date;
  v_price  public.gym_plan_prices%rowtype;
  v_emitted integer := 0;
  v_loops  integer := 0;
  v_initial integer;
begin
  select * into m from public.memberships where id = p_membership_id for update;
  if not found or m.status <> 'active' then
    return 0;
  end if;
  v_initial := m.periods_emitted;
  select * into pl from public.gym_plans where id = m.plan_id;
  select s.invoice_lead_days into v_lead from public.gym_settings s where s.gym_id = m.gym_id;
  v_today := private.gym_today(m.gym_id);

  loop
    v_loops := v_loops + 1;
    exit when v_loops > 36;                                   -- tope de seguridad
    v_start := private.period_start(m.anchor_date, pl.period_unit, pl.period_count, m.periods_emitted);
    exit when v_start > v_today + v_lead;
    -- Anticipación acotada al largo del período menos un día: nunca hay más de una cuota futura.
    exit when m.periods_emitted > 0
          and private.period_start(m.anchor_date, pl.period_unit, pl.period_count, m.periods_emitted - 1) >= v_today;
    exit when m.cancel_effective_date is not null and v_start >= m.cancel_effective_date;
    v_end := private.period_start(m.anchor_date, pl.period_unit, pl.period_count, m.periods_emitted + 1);

    -- Períodos que empiezan dentro de una pausa o de un pase libre no se cobran
    if not (m.paused_from is not null and v_start >= m.paused_from and v_start < m.paused_until)
       and not (m.free_from is not null and v_start >= m.free_from and v_start < m.free_until) then
      select * into v_price from public.gym_plan_prices
      where plan_id = m.plan_id and valid_from <= greatest(v_start, m.start_date)
      order by valid_from desc limit 1;
      if not found then
        perform private.fail('NO_PRICE', m.plan_id::text);
      end if;

      insert into public.invoices (gym_id, gym_member_id, membership_id, period_index, period_start,
                                   period_end, due_date, amount, currency, plan_price_id)
      values (m.gym_id, m.gym_member_id, m.id, m.periods_emitted, v_start,
              v_end, greatest(v_start, m.start_date), v_price.amount, v_price.currency, v_price.id)
      on conflict (membership_id, period_index) do nothing;
      if found then v_emitted := v_emitted + 1; end if;
    end if;

    m.periods_emitted := m.periods_emitted + 1;
  end loop;

  -- Sin avance no se escribe: no mueve updated_at ni genera una versión nueva de la fila.
  if m.periods_emitted <> v_initial then
    update public.memberships set periods_emitted = m.periods_emitted where id = m.id;
  end if;
  if v_emitted > 0 then
    perform private.apply_member_credit(m.gym_id, m.gym_member_id);
  end if;
  return v_emitted;
end $$;

call private.apply_grants();
