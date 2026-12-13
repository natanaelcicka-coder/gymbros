-- La ficha trae todas las cuotas abiertas o parciales (20261208000009, auditoría del 16/11 #13): antes mandaba
-- solo las 24 últimas, con las anuladas adentro, y la pantalla contaba menos deuda de la que había.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(8);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f3900000-0000-4000-8000-000000000001', 'dueno-ficha@tap.test', now(), 'authenticated', 'authenticated'),
  ('f3900000-0000-4000-8000-000000000002', 'otro-ficha@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f3900000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f3900000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Ficha', 'tap-ficha-cuotas', 'Central') as gym \gset
select set_config('request.jwt.claims', '{"sub":"f3900000-0000-4000-8000-000000000002","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Otro', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f3900000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Ficha Otro', 'tap-ficha-otro', 'Central') as gym_b \gset
reset role;

select private.gym_today(:'gym') as today \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Diario', 'day', 1)
returning id as diario \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values (:'gym', :'diario', 1150, :'today'::date - 400);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Paga por día', 'manual', 'active')
returning id as socio \gset

-- Plan diario dado de alta hace 40 días: quedan más de 24 cuotas sin pagar.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f3900000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_membership(:'gym', :'socio', :'diario', :'today'::date - 40) as ms \gset
reset role;

select array_agg(b.invoice_id order by b.invoice_id) as abiertas, count(*) as n_abiertas
  from public.invoice_balances b
 where b.gym_member_id = :'socio' and b.status in ('open', 'partial') \gset
select cmp_ok(:n_abiertas::int, '>', 25, 'el alta de hace 40 días deja más de 25 cuotas abiertas');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f3900000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select is(
  (select array_agg((e ->> 'invoice_id')::uuid order by (e ->> 'invoice_id')::uuid)
     from jsonb_array_elements(public.get_gym_member(:'gym', :'socio') -> 'invoices') e
    where e ->> 'status' in ('open', 'partial')),
  :'abiertas'::uuid[],
  'la ficha trae todas las cuotas abiertas, no solo 24');
select ok(
  (select bool_and(x.prev >= x.due) from (
     select (t.e ->> 'due_date')::date as due, lag((t.e ->> 'due_date')::date) over (order by t.n) as prev
       from jsonb_array_elements(public.get_gym_member(:'gym', :'socio') -> 'invoices') with ordinality as t(e, n)
   ) x where x.prev is not null),
  'la ficha las manda de la más nueva a la más vieja');

-- Se anulan las 25 más nuevas: antes llenaban el tope de 24 y la ficha decía «0 por pagar».
select public.void_invoice(:'gym', i.id, 'v1:k1:AAAAAAAAAAAAAAAA:bW90aXZv:AAAAAAAAAAAAAAAAAAAAAA')
  from (select id from public.invoices where membership_id = :'ms' order by due_date desc limit 25) i;
reset role;

select array_agg(b.invoice_id order by b.invoice_id) as abiertas_viejas, count(*) as n_abiertas_viejas
  from public.invoice_balances b
 where b.gym_member_id = :'socio' and b.status in ('open', 'partial') \gset
select is(:n_abiertas_viejas::int, :n_abiertas::int - 25, 'quedan abiertas las cuotas más viejas');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f3900000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select is(
  (select array_agg((e ->> 'invoice_id')::uuid order by (e ->> 'invoice_id')::uuid)
     from jsonb_array_elements(public.get_gym_member(:'gym', :'socio') -> 'invoices') e
    where e ->> 'status' in ('open', 'partial')),
  :'abiertas_viejas'::uuid[],
  'con las últimas anuladas, la ficha sigue trayendo las abiertas viejas');
select is(
  (select count(*)::int
     from jsonb_array_elements(public.get_gym_member(:'gym', :'socio') -> 'invoices') e
    where e ->> 'status' not in ('open', 'partial')),
  24,
  'pagadas y anuladas siguen con el tope de 24');

-- Otro gimnasio no ve la ficha, ni con su propio id.
select set_config('request.jwt.claims', '{"sub":"f3900000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}', true);
select throws_ok(format('select public.get_gym_member(%L, %L)', :'gym', :'socio'), 'P0001', 'FORBIDDEN',
  'el dueño de otro gimnasio no abre la ficha');
select throws_ok(format('select public.get_gym_member(%L, %L)', :'gym_b', :'socio'), 'P0001', 'NOT_FOUND',
  'con el id de su gimnasio tampoco: la ficha es de otro');

select * from finish();
rollback;
