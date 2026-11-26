-- Fechas de fin de mes (20261110000003): private.period_start y private.membership_anchor como funciones
-- puras, con fechas fijas. Cada período sale del ancla (ancla + n × período): un alta del 31 que pasa por
-- febrero no queda corrida al 28 para siempre.
begin;
select plan(11);

-- Alta el 31/01: febrero se acorta al 28 y marzo vuelve al 31.
select is(private.period_start('2027-01-31', 'month', 1, 0), '2027-01-31'::date, 'el primer período empieza en el ancla');
select is(private.period_start('2027-01-31', 'month', 1, 1), '2027-02-28'::date, 'alta el 31/01: la cuota siguiente es el 28/02');
select is(private.period_start('2027-01-31', 'month', 1, 2), '2027-03-31'::date, 'y la otra vuelve al 31/03 (no queda en el 28)');

-- 30/11 más tres meses cae en un febrero bisiesto: por plan trimestral o por la cuarta cuota de un mensual.
select is(private.period_start('2027-11-30', 'month', 3, 1), '2028-02-29'::date, '30/11 + 3 meses (trimestral) es el 29/02/2028');
select is(private.period_start('2027-11-30', 'month', 1, 3), '2028-02-29'::date, '30/11 + 3 meses (mensual) es el 29/02/2028');

-- Semanas y días no dependen del largo del mes.
select is(private.period_start('2027-01-31', 'week', 2, 1), '2027-02-14'::date, 'quincenal: 14 días justos');
select is(private.period_start('2027-12-25', 'day', 10, 1), '2028-01-04'::date, 'por días: cruza el año sin correrse');

-- Ancla con día fijo: el último día fijo que no sea posterior al alta.
select is(private.membership_anchor('2027-03-20', 'fixed_day', 10), '2027-03-10'::date, 'día fijo antes del alta: el de ese mes');
select is(private.membership_anchor('2027-03-05', 'fixed_day', 10), '2027-02-10'::date, 'día fijo después del alta: el del mes anterior');
select is(private.membership_anchor('2027-01-05', 'fixed_day', 10), '2026-12-10'::date, 'en enero retrocede a diciembre del año anterior');
select is(private.membership_anchor('2027-03-10', 'start_date', null), '2027-03-10'::date, 'sin día fijo el ancla es el alta');

select * from finish();
rollback;
