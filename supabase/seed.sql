-- =============================================================================
-- GymBrOS v1 · seed: planes SaaS definidos el 05/11/2026 (precios en ARS/mes)
-- Va en supabase/seed.sql (local) y como migración de datos en staging/prod.
-- max_staff y max_branches: null (ilimitado) hasta que el dueño de producto los defina.
-- Funciones por plan: TODAS habilitadas hasta que el dueño de producto las defina;
-- después se cambian acá (o desde la Admin) sin tocar código.
-- =============================================================================

insert into public.saas_plans (code, name, max_active_members, max_staff, max_branches, monthly_price, sort_order) values
  ('free',     'Free',     10,   null, null,      0.00, 1),
  ('estandar', 'Estándar', 100,  null, null,  50000.00, 2),
  ('plus',     'Plus',     599,  null, null, 100000.00, 3),
  ('max',      'Max',      null, null, null, 130000.00, 4)
on conflict (code) do update set
  name = excluded.name,
  max_active_members = excluded.max_active_members,
  monthly_price = excluded.monthly_price,
  sort_order = excluded.sort_order;

insert into public.saas_plan_features (plan_code, feature, enabled)
select p.code, f.feature, true
from public.saas_plans p
cross join (values
  ('members'), ('memberships'), ('payments_registry'), ('checkin_qr'), ('medical_clearance'),
  ('reports'), ('csv_export'), ('member_import'), ('weekly_summary'), ('multi_branch')
) as f(feature)
on conflict (plan_code, feature) do nothing;

-- Sedes adicionales solo en Max (13/11/2026); igual que la migración 20261121000003.
update public.saas_plan_features set enabled = (plan_code = 'max') where feature = 'multi_branch';
update public.saas_plans set max_branches = case when code = 'max' then null else 1 end;
