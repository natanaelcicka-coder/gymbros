-- P0 · Base de funciones por plan: un catálogo de funciones en la base, assert_feature para frenar
-- y my_gym_plan para que la app pregunte "¿puede?" y "¿cuánto le queda?". No cambia qué tiene cada plan.
-- Bajar de plan no borra nada: solo se frena crear cosas nuevas con la función.

-- 1. Catálogo: reemplaza las listas escritas a mano (Admin y admin_set_plan_feature).
create table public.saas_features (
  code        text primary key check (code ~ '^[a-z_]+$'),
  label       text not null check (char_length(label) between 3 and 60),  -- en español: Admin, cartel y landing
  sort_order  integer not null default 0
);
alter table public.saas_features enable row level security;
create policy saas_features_select on public.saas_features for select to authenticated using (true);

insert into public.saas_features (code, label, sort_order) values
  ('member_import', 'Importar socios desde una planilla', 10),
  ('scheduled_price_increases', 'Aumentos de precios programados', 20),
  ('medical_clearance', 'Apto físico', 30),
  ('csv_export', 'Exportar a CSV', 40),
  ('custom_branding', 'Carnet sin la marca GymBrOS', 50),
  ('multi_branch', 'Sedes adicionales', 60);

-- 2. Los códigos que no frenaban nada (members, reports, weekly_summary, …) se van; después, la FK.
delete from public.saas_plan_features where feature not in (select code from public.saas_features);
alter table public.saas_plan_features
  add constraint saas_plan_features_feature_fk foreign key (feature) references public.saas_features (code)
  on update cascade;

-- 3. Frena una acción si el plan del gimnasio no incluye la función.
create or replace function private.assert_feature(p_gym_id uuid, p_feature text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.gym_has_feature(p_gym_id, p_feature) then
    perform private.fail('FEATURE_NOT_IN_PLAN');
  end if;
end $$;

-- 4. Lo único que pregunta la UI: funciones del plan y uso contra los límites. max null = sin tope.
create or replace function public.my_gym_plan(p_gym_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_plan public.saas_plans%rowtype;
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception', 'trainer']);

  select p.* into v_plan
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = s.plan_code
   where s.gym_id = p_gym_id;

  return jsonb_build_object(
    'plan_code', v_plan.code,
    'plan_name', v_plan.name,
    'features', coalesce((
      select jsonb_object_agg(f.code, jsonb_build_object(
               'enabled', private.gym_has_feature(p_gym_id, f.code),
               'label', f.label,
               'min_plan', (select p.name from public.saas_plans p
                              join public.saas_plan_features pf on pf.plan_code = p.code
                             where pf.feature = f.code and pf.enabled and p.active
                             order by p.sort_order limit 1)))
        from public.saas_features f), '{}'::jsonb),
    'limits', jsonb_build_object(
      'members', jsonb_build_object('used', private.gym_active_member_count(p_gym_id),
                                    'max', v_plan.max_active_members),
      -- Mismo conteo que invite_staff: staff activo + invitaciones vigentes.
      'staff', jsonb_build_object(
        'used', (select count(*) from public.gym_staff s where s.gym_id = p_gym_id and s.status = 'active')
              + (select count(*) from public.gym_staff_invites i
                  where i.gym_id = p_gym_id and i.accepted_at is null and i.revoked_at is null
                    and i.expires_at > now()),
        'max', v_plan.max_staff),
      'branches', jsonb_build_object(
        'used', (select count(*) from public.gym_branches b where b.gym_id = p_gym_id and b.active),
        'max', v_plan.max_branches)));
end $$;

-- 5. Admin → Planes. Copia de 20261111000019: solo cambia la lista escrita a mano por el catálogo.
create or replace function public.admin_set_plan_feature(
  p_plan_code text, p_feature text, p_enabled boolean, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;
  if p_feature is null or not exists (select 1 from public.saas_features where code = p_feature) then
    perform private.fail('INVALID_INPUT', 'feature');
  end if;
  if p_enabled is null then perform private.fail('INVALID_INPUT', 'enabled'); end if;
  if not exists (select 1 from public.saas_plans where code = p_plan_code) then
    perform private.fail('NOT_FOUND', 'plan');
  end if;

  insert into public.saas_plan_features (plan_code, feature, enabled)
  values (p_plan_code, p_feature, p_enabled)
  on conflict (plan_code, feature) do update set enabled = excluded.enabled;

  perform private.audit('admin.saas_feature', null, 'saas_plan', null, btrim(p_reason),
                        jsonb_build_object('plan', p_plan_code, 'feature', p_feature, 'enabled', p_enabled), 'platform');
end $$;

call private.apply_grants();
