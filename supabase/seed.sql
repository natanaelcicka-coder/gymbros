-- =============================================================================
-- GymBrOS v1 · seed: planes SaaS definidos el 05/11/2026 (precios en ARS/mes)
-- Va en supabase/seed.sql (local) y como migración de datos en staging/prod.
-- Equipo, sedes y exportaciones por día: los de la matriz del 13/11/2026 (igual que 20261123000002).
-- Funciones por plan: solo códigos del catálogo public.saas_features (lo carga la migración
-- 20261123000001, que corre antes del seed; la FK rechaza cualquier otro).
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
select p.code, f.feature, p.code <> 'free'
from public.saas_plans p
cross join (values ('member_import'), ('scheduled_price_increases'), ('medical_clearance'),
                   ('csv_export'), ('custom_branding'), ('multi_branch'), ('early_access'),
                   ('roadmap_votes'), ('owner_report'), ('cash_alerts'), ('revenue_projection'),
                   ('auto_rules'), ('chain')) as f(feature)
on conflict (plan_code, feature) do nothing;

-- Sedes adicionales solo en Max (13/11/2026); igual que la migración 20261121000003.
update public.saas_plan_features set enabled = (plan_code = 'max') where feature = 'multi_branch';
-- Acceso anticipado y votos solo en Max; igual que la migración 20261123000003.
update public.saas_plan_features set enabled = (plan_code = 'max') where feature in ('early_access', 'roadmap_votes');
-- Informe al dueño solo en Max; igual que la migración 20261123000004.
update public.saas_plan_features set enabled = (plan_code = 'max') where feature = 'owner_report';
-- Alertas de caja solo en Max; igual que la migración 20261123000006.
update public.saas_plan_features set enabled = (plan_code = 'max') where feature = 'cash_alerts';
-- Proyección de ingresos solo en Max; igual que la migración 20261123000008.
update public.saas_plan_features set enabled = (plan_code = 'max') where feature = 'revenue_projection';
-- Avisos automáticos solo en Max; igual que la migración 20261123000009.
update public.saas_plan_features set enabled = (plan_code = 'max') where feature = 'auto_rules';
-- Cadenas y franquicias solo en Max; igual que la migración 20261203000001.
update public.saas_plan_features set enabled = (plan_code = 'max') where feature = 'chain';
update public.saas_plans set max_branches = case when code = 'max' then null else 1 end;

-- Matriz del 13/11/2026; igual que la migración 20261123000002. El dueño cuenta en el equipo.
update public.saas_plans set max_staff = case code when 'free' then 2 when 'estandar' then 5 when 'plus' then 15 end;
update public.saas_plans set max_csv_exports_per_day = case code when 'free' then 10 when 'estandar' then 10 when 'plus' then 30 end;
