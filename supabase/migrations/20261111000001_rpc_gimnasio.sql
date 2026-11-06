-- T14 · Configuración del gimnasio: datos, cómo pagan los socios, cuotas/recargos y sucursales.
-- Patrón de RPC de 0007: security definer + search_path='' + assert_gym_role primero + auditoría.

create or replace function public.update_gym(p_gym_id uuid, p_name text, p_payment_instructions text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_name is null or char_length(btrim(p_name)) not between 2 and 120 then
    perform private.fail('INVALID_INPUT', 'name');
  end if;
  if p_payment_instructions is not null and char_length(p_payment_instructions) > 500 then
    perform private.fail('INVALID_INPUT', 'payment_instructions');
  end if;

  update public.gyms
     set name = btrim(p_name),
         payment_instructions = nullif(btrim(coalesce(p_payment_instructions, '')), '')
   where id = p_gym_id;

  perform private.audit('gym.update', p_gym_id, 'gym', p_gym_id);
end $$;

-- Los rangos son los mismos `check` de la tabla gym_settings.
create or replace function public.update_gym_settings(
  p_gym_id uuid, p_grace_days integer, p_due_soon_days integer, p_invoice_lead_days integer,
  p_late_fee_type text, p_late_fee_value numeric, p_late_fee_after_days integer, p_inactivity_alert_days integer
) returns void language plpgsql security definer set search_path = '' as $$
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

  update public.gym_settings
     set grace_days = p_grace_days, due_soon_days = p_due_soon_days, invoice_lead_days = p_invoice_lead_days,
         late_fee_type = p_late_fee_type, late_fee_value = p_late_fee_value,
         late_fee_after_days = p_late_fee_after_days, inactivity_alert_days = p_inactivity_alert_days
   where gym_id = p_gym_id;

  perform private.audit('gym.settings', p_gym_id, 'gym', p_gym_id);
end $$;

create or replace function public.create_branch(p_gym_id uuid, p_name text, p_address text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_active integer;
  v_limit  integer;
  v_id     uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    perform private.fail('INVALID_INPUT', 'name');
  end if;
  if p_address is not null and char_length(p_address) > 200 then
    perform private.fail('INVALID_INPUT', 'address');
  end if;

  select count(*) into v_active from public.gym_branches b where b.gym_id = p_gym_id and b.active;

  -- La primera sucursal entra siempre; la segunda es una función del plan.
  if v_active >= 1 and not private.gym_has_feature(p_gym_id, 'multi_branch') then
    perform private.fail('FEATURE_NOT_IN_PLAN');
  end if;

  select coalesce(p.max_branches, 2147483647) into v_limit
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = s.plan_code
   where s.gym_id = p_gym_id;
  if v_active + 1 > coalesce(v_limit, 1) then
    perform private.fail('BRANCH_LIMIT_REACHED');
  end if;

  insert into public.gym_branches (gym_id, name, address)
  values (p_gym_id, btrim(p_name), nullif(btrim(coalesce(p_address, '')), ''))
  returning id into v_id;

  perform private.audit('gym.branch_create', p_gym_id, 'gym_branch', v_id);
  return v_id;
end $$;

create or replace function public.update_branch(
  p_branch_id uuid, p_name text, p_address text, p_active boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_gym_id uuid;
begin
  select b.gym_id into v_gym_id from public.gym_branches b where b.id = p_branch_id;
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.assert_gym_role(v_gym_id, array['owner']);
  perform private.assert_gym_writable(v_gym_id);

  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    perform private.fail('INVALID_INPUT', 'name');
  end if;
  if p_address is not null and char_length(p_address) > 200 then
    perform private.fail('INVALID_INPUT', 'address');
  end if;
  if p_active is null then perform private.fail('INVALID_INPUT', 'active'); end if;
  if not p_active and (
    select count(*) from public.gym_branches b where b.gym_id = v_gym_id and b.active and b.id <> p_branch_id
  ) = 0 then
    perform private.fail('INVALID_INPUT', 'last_branch');
  end if;

  update public.gym_branches
     set name = btrim(p_name), address = nullif(btrim(coalesce(p_address, '')), ''), active = p_active
   where id = p_branch_id;

  perform private.audit('gym.branch_update', v_gym_id, 'gym_branch', p_branch_id,
                        null, jsonb_build_object('active', p_active));
end $$;

call private.apply_grants();
