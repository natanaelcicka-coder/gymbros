-- Auditoría 4, A5 (20261209020001): reanudar un plan pausado devuelve las cuotas que la pausa anuló
-- o salteó. Antes, pausar y reanudar borraba una cuota (y lo puede hacer recepción).
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(16);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f4400000-0000-4000-8000-000000000001', 'dueno-reanuda@tap.test', now(), 'authenticated', 'authenticated'),
  ('f4400000-0000-4000-8000-000000000002', 'recepcion-reanuda@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f4400000-0000-4000-8000-000000000001","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Dueña', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"f4400000-0000-4000-8000-000000000001","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Reanuda', 'tap-reanuda', 'Central') as gym \gset
reset role;

select private.gym_today(:'gym') as today \gset
insert into public.gym_staff (gym_id, user_id, role) values (:'gym', 'f4400000-0000-4000-8000-000000000002', 'reception');
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Mensual', 'month', 1)
returning id as mensual \gset
insert into public.gym_plans (gym_id, name, period_unit, period_count) values (:'gym', 'Semanal', 'week', 1)
returning id as semanal \gset
insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values
  (:'gym', :'mensual', 30000, :'today'::date - 400), (:'gym', :'semanal', 10000, :'today'::date - 400);
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Alta de hoy', 'manual', 'active')
returning id as hoy \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Salteada', 'manual', 'active')
returning id as salteada \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Pausa corta', 'manual', 'active')
returning id as corta \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Pausa larga', 'manual', 'active')
returning id as larga \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Reprograma', 'manual', 'active')
returning id as repro \gset
insert into public.gym_members (gym_id, display_name, source, status) values (:'gym', 'Revive vencida', 'manual', 'active')
returning id as vencida \gset

-- Todo lo hace recepción, que no puede anular cuotas.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f4400000-0000-4000-8000-000000000002","aal":"aal2","role":"authenticated"}', true);

-- 1. Alta de hoy: sale la cuota de hoy. Pausa desde hoy y reanuda.
select public.create_membership(:'gym', :'hoy', :'mensual', :'today'::date) as ms_hoy \gset
select public.pause_membership(:'gym', :'ms_hoy', :'today'::date, :'today'::date + 20);
reset role;
select is((select void_reason from public.invoices where membership_id = :'ms_hoy'), 'Pausa del plan',
  'la pausa anula la cuota sin pagar de esas fechas');
set local role authenticated;
select lives_ok(format('select public.clear_membership_pause(%L, %L)', :'gym', :'ms_hoy'), 'recepción reanuda el plan');
reset role;
select is((select b.status from public.invoice_balances b where b.membership_id = :'ms_hoy'), 'open',
  'al reanudar, la cuota que anuló la pausa vuelve a estar abierta');
select isnt(private.member_access_status(:'hoy'), 'green', 'el socio no queda al día sin haber pagado');
select is((select paused_from from public.memberships where id = :'ms_hoy'), null, 'la pausa queda borrada');
select is((select metadata -> 'invoices_revived' from public.audit_logs
            where action = 'membership.pause_clear' and target_id = :'ms_hoy'), '1'::jsonb,
  'la auditoría dice cuántas cuotas volvieron');

-- 2. Semanal desde hace 2 días con una pausa desde mañana: la emisión saltea la cuota de dentro de 5 días.
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
values (:'gym', :'salteada', :'semanal', :'today'::date - 2, :'today'::date - 2) returning id as ms_salt \gset
set local role authenticated;
select public.pause_membership(:'gym', :'ms_salt', :'today'::date + 1, :'today'::date + 30);
reset role;
select private.emit_invoices_for_membership(:'ms_salt');
select is((select array_agg(period_index order by period_index) from public.invoices where membership_id = :'ms_salt'),
  array[0], 'en pausa, el período que empieza dentro no se emite');
set local role authenticated;
select public.clear_membership_pause(:'gym', :'ms_salt');
reset role;
select is((select array_agg(period_index order by period_index) from public.invoices
            where membership_id = :'ms_salt' and voided_at is null), array[0, 1],
  'al reanudar, el período que la emisión salteó se emite');

-- 3. Semanal desde hace 9 días (períodos en -9, -2 y +5) con una pausa que ya empezó.
--    Pausa de 3 días (menos de media semana): el período de -2 se cobra igual, si no reanudar lo regala.
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date, paused_from, paused_until)
values (:'gym', :'corta', :'semanal', :'today'::date - 9, :'today'::date - 9, :'today'::date - 3, :'today'::date + 30)
returning id as ms_corta \gset
--    Pausa de 5 días (más de media semana): el período de -2 no se cobra; el de +5 sí.
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date, paused_from, paused_until)
values (:'gym', :'larga', :'semanal', :'today'::date - 9, :'today'::date - 9, :'today'::date - 5, :'today'::date + 30)
returning id as ms_larga \gset
select private.emit_invoices_for_membership(id) from public.memberships where id in (:'ms_corta', :'ms_larga');
set local role authenticated;
select public.clear_membership_pause(:'gym', id) from public.memberships where id in (:'ms_corta', :'ms_larga');
reset role;
select is((select array_agg(period_index order by period_index) from public.invoices
            where membership_id = :'ms_corta' and voided_at is null), array[0, 1, 2],
  'reanudar antes de la mitad del período: ese período se cobra');
select is((select array_agg(period_index order by period_index) from public.invoices
            where membership_id = :'ms_larga' and voided_at is null), array[0, 2],
  'reanudar después de la mitad: el período pausado no se cobra, el siguiente sí');

-- 4. Una pausa programada no se reprograma pisándola: la cuota que anuló quedaría fuera del rango nuevo y
--    reanudar ya no la devolvería. Semanal desde hace 2 días: la cuota de dentro de 5 días ya salió.
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
values (:'gym', :'repro', :'semanal', :'today'::date - 2, :'today'::date - 2) returning id as ms_repro \gset
select private.emit_invoices_for_membership(:'ms_repro');
set local role authenticated;
select public.pause_membership(:'gym', :'ms_repro', :'today'::date + 1, :'today'::date + 30);
select throws_ok(format('select public.pause_membership(%L, %L, %L, %L)', :'gym', :'ms_repro', :'today'::date + 20, :'today'::date + 50),
  'P0001', 'ALREADY_EXISTS', 'una pausa programada no se pisa: se reanuda primero');
reset role;
select is((select paused_from from public.memberships where id = :'ms_repro'), :'today'::date + 1,
  'la pausa rechazada deja la programada como estaba');
set local role authenticated;
select public.clear_membership_pause(:'gym', :'ms_repro');
reset role;
select is((select array_agg(period_index order by period_index) from public.invoices
            where membership_id = :'ms_repro' and voided_at is null), array[0, 1],
  'al reanudar, la cuota que anuló la pausa programada vuelve');

-- 5. Mensual desde hace 10 días: la cuota salió ese día y una pausa que arrancó ese día la anuló. Al
--    reanudar revive vencida; el recargo (fijo, a los 5 días) cuenta la gracia desde hoy, no desde hace 10.
update public.gym_settings set late_fee_type = 'fixed', late_fee_value = 1000, late_fee_after_days = 5 where gym_id = :'gym';
insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
values (:'gym', :'vencida', :'mensual', :'today'::date - 10, :'today'::date - 10) returning id as ms_venc \gset
select private.emit_invoices_for_membership(:'ms_venc');
alter table public.invoices disable trigger invoices_guard;
update public.invoices set created_at = now() - interval '10 days', voided_at = now(), void_reason = 'Pausa del plan'
 where membership_id = :'ms_venc';
alter table public.invoices enable trigger invoices_guard;
update public.memberships set paused_from = :'today'::date - 10, paused_until = :'today'::date + 20 where id = :'ms_venc';
set local role authenticated;
select public.clear_membership_pause(:'gym', :'ms_venc');
reset role;
select is((select pause_resumed_on from public.memberships where id = :'ms_venc'), :'today'::date,
  'reanudar guarda el día en que revivió la cuota');
select private.job_apply_late_fees();
select is((select count(*)::int from public.invoice_adjustments a join public.invoices i on i.id = a.invoice_id
            where i.membership_id = :'ms_venc' and a.kind = 'late_fee'), 0,
  'la cuota revivida no recibe el recargo esa misma noche');
update public.memberships set pause_resumed_on = :'today'::date - 6 where id = :'ms_venc';
select private.job_apply_late_fees();
select is((select count(*)::int from public.invoice_adjustments a join public.invoices i on i.id = a.invoice_id
            where i.membership_id = :'ms_venc' and a.kind = 'late_fee'), 1,
  'pasada la gracia desde que revivió, el recargo sale');

select * from finish();
rollback;
