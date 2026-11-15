-- Un plan se puede asignar desde hasta 3 meses atrás (antes, 31 días): el socio que pagó el 2 y se carga el 15, o
-- un gimnasio que recién empieza a usar GymBrOS y carga a su gente. Pedido del dueño del 15/11/2026.
-- Vale también para la importación, que da de alta con create_membership.

-- 1. Copia de 20261130000001 con el límite nuevo.
create or replace function public.create_membership(p_gym_id uuid, p_gym_member_id uuid, p_plan_id uuid, p_start_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_plan    public.gym_plans%rowtype;
  v_today   date;
  v_max     integer;
  v_id      uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_writable(p_gym_id);

  v_today := private.gym_today(p_gym_id);
  if p_start_date is null or p_start_date < (v_today - interval '3 months')::date or p_start_date > v_today + 365 then
    perform private.fail('INVALID_INPUT', 'start_date');
  end if;
  if not exists (select 1 from public.gym_members where id = p_gym_member_id and gym_id = p_gym_id and status = 'active') then
    perform private.fail('NOT_FOUND', 'gym_member');
  end if;
  select * into v_plan from public.gym_plans where id = p_plan_id and gym_id = p_gym_id and active;
  if not found then perform private.fail('NOT_FOUND', 'plan'); end if;
  if not exists (select 1 from public.gym_plan_prices where plan_id = p_plan_id and valid_from <= p_start_date) then
    perform private.fail('NO_PRICE');
  end if;

  -- Límite del plan: se serializa por gimnasio para que dos altas simultáneas no lo superen
  perform 1 from public.gyms where id = p_gym_id for update;
  select sp.max_active_members into v_max
  from public.gym_saas_subscriptions s join public.saas_plans sp on sp.code = private.gym_plan_code(s.gym_id)
  where s.gym_id = p_gym_id;
  if v_max is not null
     and not exists (select 1 from public.memberships where gym_member_id = p_gym_member_id and status = 'active')
     and private.gym_active_member_count(p_gym_id) >= v_max then
    perform private.fail('PLAN_LIMIT_REACHED');
  end if;

  begin
    insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date, created_by)
    values (p_gym_id, p_gym_member_id, p_plan_id, p_start_date,
            private.membership_anchor(p_start_date, v_plan.billing_anchor, v_plan.fixed_day),
            (select auth.uid()))
    returning id into v_id;
  exception when unique_violation then
    perform private.fail('ALREADY_EXISTS', 'membership');
  end;

  perform private.emit_invoices_for_membership(v_id);
  perform private.audit('membership.create', p_gym_id, 'membership', v_id);
  return v_id;
end $$;

-- 2. Planes que ya existen: su primer precio rige desde que se creó el plan (o 31 días antes), así que un alta de
-- 2 meses atrás fallaría con NO_PRICE. Un precio no se edita (gym_plan_prices_no_update): se suma una copia del
-- primero, con el mismo monto, que rige desde 3 meses atrás. Las cuotas ya emitidas y las altas existentes no cambian:
-- toman el precio vigente a su fecha, que sigue siendo el original.
insert into public.gym_plan_prices (gym_id, plan_id, amount, currency, valid_from)
select f.gym_id, f.plan_id, f.amount, f.currency, (private.gym_today(f.gym_id) - interval '3 months')::date
  from (select distinct on (p.plan_id) p.gym_id, p.plan_id, p.amount, p.currency, p.valid_from
          from public.gym_plan_prices p
         order by p.plan_id, p.valid_from) f
 where f.valid_from > (private.gym_today(f.gym_id) - interval '3 months')::date;

call private.apply_grants();
