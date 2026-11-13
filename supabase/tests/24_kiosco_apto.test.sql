-- Auditoría 2 · hallazgo 32: el kiosco solo avisa "Apto vencido" cuando hay un apto cargado y venció.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(5);

insert into auth.users (id, email, email_confirmed_at, aud, role)
values ('d0000000-0000-4000-8000-000000000241', 'kiosco-apto@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000241","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Ana', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000241","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Kiosco Apto', 'tap-kiosco-apto', 'Central') as gym \gset
reset role;

select id as branch from public.gym_branches where gym_id = :'gym' \gset
select private.gym_today(:'gym') as today \gset
-- create_gym arranca en Free (sin aptos): se pasa a un plan que los incluye.
update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id = :'gym';

insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Sin apto', 'manual', 'active')
returning id as m_none \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Vencido', 'manual', 'active')
returning id as m_old \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Vigente', 'manual', 'active')
returning id as m_ok \gset
insert into public.medical_clearances (gym_id, gym_member_id, expires_on, uploaded_by) values
  (:'gym', :'m_old', :'today'::date - 1, 'd0000000-0000-4000-8000-000000000241'),
  (:'gym', :'m_ok', :'today'::date + 30, 'd0000000-0000-4000-8000-000000000241');
insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status)
select :'gym', :'branch', m.id, 'manual', 'green'
  from (values (:'m_none'::uuid), (:'m_old'::uuid), (:'m_ok'::uuid)) m(id);

set local role authenticated;
select is((select medical_valid from public.recent_checkins(:'branch', now() - interval '5 minutes') where display_name = 'Sin apto'),
  null::boolean, 'socio sin ningún apto cargado: null (el kiosco no dice nada)');
select is((select medical_valid from public.recent_checkins(:'branch', now() - interval '5 minutes') where display_name = 'Vencido'),
  false, 'apto cargado y vencido: false');
select is((select medical_valid from public.recent_checkins(:'branch', now() - interval '5 minutes') where display_name = 'Vigente'),
  true, 'apto vigente: true');

-- El gimnasio baja a un plan sin aptos: los aptos viejos quedan, pero el kiosco ya no los informa.
reset role;
update public.gym_saas_subscriptions set plan_code = 'free' where gym_id = :'gym';
set local role authenticated;
select is((select count(*)::int from public.recent_checkins(:'branch', now() - interval '5 minutes')), 3,
  'control: sin la función se siguen viendo los tres ingresos');
select is((select count(*)::int from public.recent_checkins(:'branch', now() - interval '5 minutes') where medical_valid is not null), 0,
  'gimnasio sin la función de aptos: null para todos, también para el vencido');

select * from finish();
rollback;
