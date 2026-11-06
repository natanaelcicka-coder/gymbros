-- T30 · Vista previa del aumento: la cuenta de plata la hace Postgres, no el navegador.
create or replace function public.preview_price_increase(
  p_gym_id uuid, p_plan_ids uuid[], p_percent numeric, p_valid_from date, p_round_to numeric default 1
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_plan uuid;
  v_old  numeric;
  v_new  numeric;
  v_out  jsonb := '[]'::jsonb;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);

  if p_plan_ids is null or array_length(p_plan_ids, 1) is null then perform private.fail('INVALID_INPUT', 'plans'); end if;
  if p_percent is null or p_percent < -50 or p_percent > 300 then perform private.fail('INVALID_INPUT', 'percent'); end if;
  if p_valid_from is null or p_valid_from <= private.gym_today(p_gym_id) then perform private.fail('INVALID_INPUT', 'valid_from'); end if;
  if coalesce(p_round_to, 1) not in (1, 10, 100, 500, 1000) then perform private.fail('INVALID_INPUT', 'round_to'); end if;

  foreach v_plan in array p_plan_ids loop
    select pr.amount into v_old from public.gym_plan_prices pr
     where pr.gym_id = p_gym_id and pr.plan_id = v_plan and pr.valid_from <= p_valid_from - 1
     order by pr.valid_from desc limit 1;
    if v_old is null then perform private.fail('NO_PRICE'); end if;

    v_new := round(v_old * (1 + p_percent / 100) / p_round_to) * p_round_to;
    v_out := v_out || jsonb_build_object(
      'plan_id', v_plan,
      'plan_name', (select p.name from public.gym_plans p where p.id = v_plan),
      'old_amount', v_old,
      'new_amount', v_new
    );
  end loop;

  return v_out;
end $$;

call private.apply_grants();
