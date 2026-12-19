-- Facturas de GymBrOS con períodos que se pisan (20261213020001): se permiten con aviso. La Admin pregunta antes de
-- emitir con admin_saas_invoice_overlaps, que solo ve facturas vigentes del mismo gimnasio y es de plataforma.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(12);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f6600000-0000-4000-8000-000000000001', 'sup-uno@tap.test', now(), 'authenticated', 'authenticated'),
  ('f6600000-0000-4000-8000-000000000002', 'sup-dos@tap.test', now(), 'authenticated', 'authenticated'),
  ('f6600000-0000-4000-8000-000000000008', 'sup-finanzas@tap.test', now(), 'authenticated', 'authenticated'),
  ('f6600000-0000-4000-8000-000000000009', 'sup-soporte@tap.test', now(), 'authenticated', 'authenticated');
insert into public.platform_staff (user_id, role) values
  ('f6600000-0000-4000-8000-000000000008', 'finance'),
  ('f6600000-0000-4000-8000-000000000009', 'support');

\set o1   '{"sub":"f6600000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}'
\set o2   '{"sub":"f6600000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}'
\set fin  '{"sub":"f6600000-0000-4000-8000-000000000008","aal":"aal2","role":"authenticated"}'
\set fin1 '{"sub":"f6600000-0000-4000-8000-000000000008","aal":"aal1","role":"authenticated"}'
\set sop  '{"sub":"f6600000-0000-4000-8000-000000000009","aal":"aal2","role":"authenticated"}'

set local role authenticated;
select set_config('request.jwt.claims', :'o1', true);
select public.upsert_my_profile('Dueña Uno', true, 't1', 'p1');
select public.create_gym('Tap Sup Uno', 'tap-sup-uno', 'Central') as g1 \gset
select set_config('request.jwt.claims', :'o2', true);
select public.upsert_my_profile('Dueño Dos', true, 't1', 'p1');
select public.create_gym('Tap Sup Dos', 'tap-sup-dos', 'Central') as g2 \gset
reset role;

-- G1: diciembre vigente, enero anulado. G2: diciembre (otro gimnasio no cuenta).
insert into public.saas_invoices (gym_id, plan_code, period_start, period_end, due_date, amount, issued_by, voided_at, void_reason)
values
  (:'g1', 'estandar', '2026-12-01', '2026-12-31', '2026-12-10', 30000, 'f6600000-0000-4000-8000-000000000008', null, null),
  (:'g1', 'estandar', '2027-01-01', '2027-01-31', '2027-01-10', 30000, 'f6600000-0000-4000-8000-000000000008', now(), 'emitida por error'),
  (:'g2', 'estandar', '2026-12-01', '2026-12-31', '2026-12-10', 30000, 'f6600000-0000-4000-8000-000000000008', null, null);

set local role authenticated;
select set_config('request.jwt.claims', :'fin', true);
select is(public.admin_saas_invoice_overlaps(:'g1', '2026-12-15', '2027-01-14'),
  '[{"period_start": "2026-12-01", "period_end": "2026-12-31"}]'::jsonb,
  'un período que pisa diciembre devuelve esa factura y no la anulada de enero ni la del otro gimnasio');
select is(public.admin_saas_invoice_overlaps(:'g1', '2026-12-31', '2027-01-30') -> 0 ->> 'period_end', '2026-12-31',
  'los extremos cuentan: arrancar el último día de la otra ya la pisa');
select is(public.admin_saas_invoice_overlaps(:'g1', '2027-01-01', '2027-01-31'), '[]'::jsonb,
  'el mes siguiente no se pisa (la anulada no cuenta)');
select is(public.admin_saas_invoice_overlaps(:'g1', '2026-11-01', '2026-11-30'), '[]'::jsonb,
  'el mes anterior tampoco');
select is(jsonb_array_length(public.admin_saas_invoice_overlaps(:'g1', '2026-11-15', '2026-12-05')), 1,
  'un período que termina adentro de otra también la pisa');
select throws_ok(format('select public.admin_saas_invoice_overlaps(%L, %L, %L)', :'g1', '2026-12-10', '2026-12-01'),
  'P0001', 'INVALID_INPUT', 'el fin antes del inicio no es un período');
select throws_ok(format('select public.admin_saas_invoice_overlaps(%L, null, %L)', :'g1', '2026-12-01'),
  'P0001', 'INVALID_INPUT', 'sin fechas no hay consulta');

select throws_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L, 1000)', :'g1', '2026-12-15', '2027-01-14', '2026-12-20'),
  'P0001', 'INVOICE_OVERLAP', 'sin confirmar no se emite');
select lives_ok(format('select public.admin_issue_saas_invoice(%L, %L, %L, %L, 1000, true)', :'g1', '2026-12-15', '2027-01-14', '2026-12-20'),
  'confirmada en la Admin, la factura que se pisa se emite');

-- Solo plataforma (finanzas o superadmin) y con 2FA.
select set_config('request.jwt.claims', :'sop', true);
select throws_ok(format('select public.admin_saas_invoice_overlaps(%L, %L, %L)', :'g1', '2026-12-01', '2026-12-31'),
  'P0001', 'FORBIDDEN', 'soporte no la ve');
select set_config('request.jwt.claims', :'fin1', true);
select throws_ok(format('select public.admin_saas_invoice_overlaps(%L, %L, %L)', :'g1', '2026-12-01', '2026-12-31'),
  'P0001', 'MFA_REQUIRED', 'finanzas sin 2FA tampoco');
select set_config('request.jwt.claims', :'o1', true);
select throws_ok(format('select public.admin_saas_invoice_overlaps(%L, %L, %L)', :'g1', '2026-12-01', '2026-12-31'),
  'P0001', 'FORBIDDEN', 'ni el dueño del gimnasio');

select * from finish();
rollback;
