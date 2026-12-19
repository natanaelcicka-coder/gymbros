-- Casos de la revisión del 13/12. Las dos combinaciones de pausa y pase deben dejar el mismo saldo.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(19);

select gen_random_uuid() as owner_id, gen_random_uuid() as staff_id, gen_random_uuid() as athlete_id,
       gen_random_uuid() as pay_key, 'v1:k1:' || repeat('a',16) || ':YWJjZGU:' || repeat('b',22) as reason \gset
insert into auth.users(id,email,email_confirmed_at,aud,role)
  select u, u::text || '@tap.test', now(), 'authenticated', 'authenticated'
  from unnest(array[:'owner_id', :'staff_id', :'athlete_id']::uuid[]) u;
select jsonb_build_object('sub', :'owner_id','role','authenticated','aal','aal2') as owner_claims,
       jsonb_build_object('sub', :'athlete_id','role','authenticated','aal','aal1') as athlete_claims \gset
select set_config('request.jwt.claims', :'owner_claims', true);
set local role authenticated;
select public.upsert_my_profile('Titular',true,'t1','p1');
select public.update_my_display_name('Renombrado');
select is((select display_name || terms_version || privacy_version from public.profiles where user_id = :'owner_id'),
          'Renombradot1p1', 'cambiar el nombre conserva los consentimientos');
select public.create_gym('Tap cierre', 'tap-cierre-auditoria', 'Central') as gym \gset
select public.create_gym_plan(:'gym','Mensual',null,'month',1,'start_date',null,30000,current_date - 35) as plan \gset
reset role;
insert into public.gym_staff(gym_id,user_id,role) values (:'gym', :'staff_id', 'owner') returning id as staff \gset
insert into public.gym_members(gym_id,display_name,source,user_id) values (:'gym','Prueba','manual',:'athlete_id') returning id as member \gset
select id as branch from public.gym_branches where gym_id=:'gym' limit 1 \gset

set local role authenticated;
select public.create_membership(:'gym',:'member',:'plan',current_date) as ms \gset
select public.pause_membership(:'gym',:'ms',current_date,current_date+30);
select public.grant_free_pass(:'gym',:'ms',current_date,1);
select public.clear_membership_pause(:'gym',:'ms');
select is((select status from public.invoice_balances where membership_id=:'ms'),'void','el pase todavía cubre la cuota');
select public.end_free_pass(:'gym',:'ms');
select is((select status from public.invoice_balances where membership_id=:'ms'),'open','quitar ambos recupera la cuota');
select public.grant_free_pass(:'gym',:'ms',current_date,1);
select public.pause_membership(:'gym',:'ms',current_date,current_date+30);
select public.end_free_pass(:'gym',:'ms');
select public.clear_membership_pause(:'gym',:'ms');
select is((select balance from public.invoice_balances where membership_id=:'ms' and status='open'),30000::numeric,'orden inverso conserva la deuda');
select public.register_payment(:'gym',:'member',30000,'cash',now(),:'pay_key') as pay \gset
select public.void_payment(:'gym',:'pay',:'reason');
select throws_ok(format('select public.register_payment(%L,%L,30000,''cash'',now(),%L)',:'gym',:'member',:'pay_key'),
                 'P0001','ALREADY_VOIDED','reintentar el pago anulado no entrega comprobante');
select is((select count(*) from public.payments where idempotency_key=:'pay_key'),1::bigint,'tampoco duplica el pago');

select public.cancel_membership(:'gym',:'ms',current_date,:'reason');
select public.create_membership(:'gym',:'member',:'plan',current_date-1) as ms2 \gset
select public.issue_checkin_token(:'branch')->>'token' as qr \gset
select set_config('request.jwt.claims', :'athlete_claims', true);
select public.checkin_by_qr(:'qr') as scan \gset
select is(:'scan'::jsonb->>'status','yellow','durante la gracia puede pasar');
select is((:'scan'::jsonb->>'next_due_date')::date,current_date-1,'el QR informa que venció ayer');
select set_config('request.jwt.claims', :'owner_claims', true);
select public.register_payment(:'gym',:'member',30000,'cash',now(),gen_random_uuid());
select set_config('request.jwt.claims', :'athlete_claims', true);
select public.checkin_by_qr(:'qr') as repeat_scan \gset
select is(:'repeat_scan'::jsonb->>'checkin_id',:'scan'::jsonb->>'checkin_id','no duplica el ingreso');
select is(:'repeat_scan'::jsonb->>'status','green','un pago entre escaneos actualiza el estado');
reset role;
select set_config('request.jwt.claims', :'owner_claims', true);
select private.notify_member(:'gym',:'member','invoice_overdue.v1','{}'::jsonb,'tap-due');
select private.notify_user(:'staff_id',:'gym','owner_report.v1','{}'::jsonb,'tap-report',array['email']);
select id as delivery from public.notification_deliveries where dedupe_key='tap-report:email' \gset
select ok(public.svc_delivery_allowed(:'delivery'), 'el dueño actual puede recibir el informe');
update public.notification_deliveries set status='sending' where id=:'delivery';
set local role authenticated;
select public.revoke_staff(:'gym',:'staff');
select public.unlink_gym_member(:'gym',:'member',null);
reset role;
select ok(not public.svc_delivery_allowed(:'delivery'), 'el antiguo dueño no lo recibe');
select public.svc_complete_delivery(:'delivery','failed',null,'prueba');
select is((select status from public.notification_deliveries where id=:'delivery'),'skipped','el reintento no revive el informe');
select is((select count(*) from public.notification_deliveries where dedupe_key like 'tap-due:%' and status='skipped'),
          2::bigint,'al desvincular se cancelan email y push');
select ok(not has_function_privilege('authenticated','public.svc_delivery_allowed(uuid)','execute'),'solo el worker revalida entregas');

insert into public.gym_members(gym_id,display_name,source)
  select :'gym', 'Deudor ' || n, 'manual' from generate_series(1,6) n;
select public.create_membership(:'gym',id,:'plan',current_date-3) from public.gym_members where gym_id=:'gym' and id<>:'member';
select public.list_debtors(:'gym',5) as top_five \gset
select is(jsonb_array_length(:'top_five'::jsonb->'items'),5,'el panel trae cinco fichas');
select is(:'top_five'::jsonb->>'members','6','la cantidad total sigue siendo seis');
select public.register_payment(:'gym',id,6000000000,'cash',date_trunc('month',now())-interval '1 hour',gen_random_uuid())
  from public.gym_members where gym_id=:'gym' and id<>:'member' limit 2;
select is(public.previous_month_collections(:'gym')->>((date_trunc('month',current_date)-interval '1 month')::date::text),
          '12000000000.00','histórico por mes del gimnasio, sin tope individual');
select is(public.report_summary(:'gym',current_date-40,current_date)->>'collected','12000030000.00','la suma de cobros admite más de diez mil millones');
select * from finish();
rollback;
