-- Editar un plan del gimnasio (pedido del dueño, 15/11/2026): nombre, descripción y duración. El precio se cambia
-- con set_plan_price (desde hoy, cualquier plan), que ya existe: los precios no se editan, se agregan con fecha.

-- Nombre y descripción siempre; la duración solo si el plan nunca tuvo socios, porque de ella salen las cuotas
-- ya emitidas y las próximas de cada socio. Con socios: plan nuevo + "Pasar socios" + desactivar el viejo.
create or replace function public.edit_gym_plan(
  p_gym_id uuid, p_plan_id uuid, p_name text, p_description text, p_period_unit text, p_period_count integer
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_plan public.gym_plans%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_plan_id is null then perform private.fail('INVALID_INPUT', 'plan'); end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then perform private.fail('INVALID_INPUT', 'name'); end if;
  if p_description is not null and char_length(p_description) > 500 then perform private.fail('INVALID_INPUT', 'description'); end if;
  if p_period_unit is null or p_period_unit not in ('month', 'week', 'day') then perform private.fail('INVALID_INPUT', 'period_unit'); end if;
  if p_period_count is null or p_period_count not between 1 and 365 then perform private.fail('INVALID_INPUT', 'period_count'); end if;

  -- El mismo lock que toma create_membership: nadie da de alta a un socio en el plan mientras se cambia la duración.
  perform 1 from public.gyms g where g.id = p_gym_id for update;
  select * into v_plan from public.gym_plans p where p.id = p_plan_id and p.gym_id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  if (p_period_unit, p_period_count) is distinct from (v_plan.period_unit, v_plan.period_count) then
    if exists (select 1 from public.memberships m where m.plan_id = p_plan_id and m.gym_id = p_gym_id) then
      perform private.fail('PLAN_PERIOD_IN_USE');
    end if;
    -- Día fijo del mes solo tiene sentido en planes por meses (check de gym_plans).
    if v_plan.billing_anchor = 'fixed_day' and p_period_unit <> 'month' then
      perform private.fail('INVALID_INPUT', 'period_unit');
    end if;
  end if;

  update public.gym_plans
     set name = btrim(p_name),
         description = nullif(btrim(coalesce(p_description, '')), ''),
         period_unit = p_period_unit,
         period_count = p_period_count
   where id = p_plan_id and gym_id = p_gym_id;

  perform private.audit('plan.update', p_gym_id, 'gym_plan', p_plan_id);
end $$;

call private.apply_grants();
