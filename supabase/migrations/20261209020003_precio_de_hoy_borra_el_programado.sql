-- Auditoría 4, B25 (decisión del dueño del 26/11): cambiar el precio "desde hoy" dejaba vivo el aumento
-- programado. Con $30.000, un aumento a $33.000 programado y $35.000 puestos hoy, las cuotas salían a
-- $35.000 y después BAJABAN a $33.000. Ahora el precio de hoy borra los programados de ese plan.

-- Copia de 20261123000002: un precio desde hoy borra antes los precios futuros del plan que ninguna cuota
-- usa (la misma regla que cancel_scheduled_price) y la auditoría dice cuántos borró.
create or replace function public.set_plan_price(
  p_gym_id uuid, p_plan_id uuid, p_amount numeric, p_valid_from date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_today date := private.gym_today(p_gym_id);
  v_cancelled integer := 0;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_amount is null or p_amount <= 0 or p_amount > 9999999999.99 then perform private.fail('INVALID_INPUT', 'amount'); end if;
  if p_valid_from is null or p_valid_from < v_today then
    perform private.fail('INVALID_INPUT', 'valid_from');
  end if;
  if p_valid_from > v_today then
    perform private.assert_price_date(p_gym_id, p_valid_from);
  end if;
  if not exists (select 1 from public.gym_plans p where p.id = p_plan_id and p.gym_id = p_gym_id) then
    perform private.fail('NOT_FOUND');
  end if;

  if p_valid_from = v_today then
    delete from public.gym_plan_prices pr
     where pr.gym_id = p_gym_id and pr.plan_id = p_plan_id and pr.valid_from > v_today
       and not exists (select 1 from public.invoices i where i.gym_id = p_gym_id and i.plan_price_id = pr.id);
    get diagnostics v_cancelled = row_count;
  end if;

  insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from, created_by)
  values (p_gym_id, p_plan_id, p_amount, p_valid_from, (select auth.uid()))
  returning id into v_id;

  -- Auditoría sin montos (AGENTS.md §2.6).
  perform private.audit('plan.price_set', p_gym_id, 'gym_plan_price', v_id, null,
                        jsonb_build_object('scheduled_cancelled', v_cancelled));
  return v_id;
exception when unique_violation then
  perform private.fail('ALREADY_EXISTS', 'price');
end $$;

call private.apply_grants();
