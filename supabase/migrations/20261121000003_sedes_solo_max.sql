-- Sedes adicionales solo en el plan Max (decisión del dueño, 13/11/2026).
-- Los planes existen en staging/prod: se actualizan las filas; si falta un plan, no pasa nada.
-- En local corre antes del seed (sin planes todavía); supabase/seed.sql deja lo mismo.

update public.saas_plan_features set enabled = (plan_code = 'max') where feature = 'multi_branch';
insert into public.saas_plan_features (plan_code, feature, enabled)
select p.code, 'multi_branch', true from public.saas_plans p where p.code = 'max'
on conflict (plan_code, feature) do update set enabled = true;

update public.saas_plans set max_branches = 1 where code in ('free', 'estandar', 'plus');
update public.saas_plans set max_branches = null where code = 'max';

-- Sumar una sede activa (crear o reactivar) pasa por el mismo control. Los gimnasios que ya
-- tienen varias sedes y no están en Max las conservan; solo no pueden sumar otra.
create or replace function private.assert_branch_slot(p_gym_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_active integer;
  v_limit  integer;
begin
  select count(*) into v_active from public.gym_branches b where b.gym_id = p_gym_id and b.active;

  -- La primera sede entra siempre; las siguientes son una función del plan.
  if v_active >= 1 and not private.gym_has_feature(p_gym_id, 'multi_branch') then
    perform private.fail('BRANCHES_NOT_IN_PLAN');
  end if;

  select coalesce(p.max_branches, 2147483647) into v_limit
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = s.plan_code
   where s.gym_id = p_gym_id;
  if v_active + 1 > coalesce(v_limit, 1) then
    perform private.fail('BRANCH_LIMIT_REACHED');
  end if;
end $$;

create or replace function public.create_branch(p_gym_id uuid, p_name text, p_address text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    perform private.fail('INVALID_INPUT', 'name');
  end if;
  if p_address is not null and char_length(p_address) > 200 then
    perform private.fail('INVALID_INPUT', 'address');
  end if;

  -- Serializa altas simultáneas del mismo gimnasio para que el conteo de sedes no se adelante.
  perform 1 from public.gyms g where g.id = p_gym_id for update;
  perform private.assert_branch_slot(p_gym_id);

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
  v_was_active boolean;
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

  perform 1 from public.gyms g where g.id = v_gym_id for update;
  select b.active into v_was_active from public.gym_branches b where b.id = p_branch_id;
  -- Reactivar una sede es sumar una: sin esto, un plan sin sedes las prendería de a una.
  if p_active and not v_was_active then
    perform private.assert_branch_slot(v_gym_id);
  end if;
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
