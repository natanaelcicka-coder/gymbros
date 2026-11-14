-- Aviso de llave de acceso (20261127000001): agregar una llave en auth.webauthn_credentials encola el aviso
-- (app + email + push) solo para su dueño, sin datos en el payload, y un fallo al encolar no impide el alta.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(11);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000261', 'llave-ana@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000262', 'llave-otro@tap.test', now(), 'authenticated', 'authenticated');

\set uA d0000000-0000-4000-8000-000000000261
\set uB d0000000-0000-4000-8000-000000000262
\set ana  '{"sub":"d0000000-0000-4000-8000-000000000261","aal":"aal1","role":"authenticated"}'
\set otro '{"sub":"d0000000-0000-4000-8000-000000000262","aal":"aal1","role":"authenticated"}'

-- 1. Sin el trigger la medida no existe (Auth viejo, o la migración corrió antes de que Auth creara la tabla).
select has_trigger('auth', 'webauthn_credentials', 'webauthn_credentials_notify_added',
  'la tabla de llaves tiene el trigger del aviso');

-- 2. Agregar una llave avisa a su dueño por los tres canales, y a nadie más.
insert into auth.webauthn_credentials (user_id, credential_id, public_key, friendly_name)
values (:'uA', '\x7461702d6c6c6176652d31', '\x01', 'iPhone de Ana') returning id as cred \gset

select is((select count(*)::int from public.notifications where user_id = :'uA' and template = 'passkey_added.v1'), 1,
  'aviso en la app para quien agregó la llave');
select is((select array_agg(channel order by channel) from public.notification_deliveries
            where user_id = :'uA' and template = 'passkey_added.v1'),
  array['email', 'push'], 'y un envío por email y otro por push');
select is((select count(*)::int from public.notifications where user_id = :'uB')
        + (select count(*)::int from public.notification_deliveries where user_id = :'uB'), 0,
  'nada para otro usuario');
select is((select payload from public.notifications where dedupe_key = 'passkey_added:' || :'cred'), '{}'::jsonb,
  'el payload va vacío: sin el nombre de la llave');

-- 3. Cada uno lee solo su aviso.
set local role authenticated;
select set_config('request.jwt.claims', :'ana', true);
select is((select count(*)::int from public.notifications where template = 'passkey_added.v1'), 1,
  'la dueña de la llave lee su aviso');
select set_config('request.jwt.claims', :'otro', true);
select is((select count(*)::int from public.notifications where template = 'passkey_added.v1'), 0,
  'otro usuario no lo ve');
reset role;

-- 4. Cada llave nueva avisa (el dedupe es por llave, no por usuario).
insert into auth.webauthn_credentials (user_id, credential_id, public_key)
values (:'uA', '\x7461702d6c6c6176652d32', '\x02');
select is((select count(*)::int from public.notifications where user_id = :'uA' and template = 'passkey_added.v1'), 2,
  'una segunda llave vuelve a avisar');

-- 5. Si el aviso no se puede encolar, la llave se registra igual (Auth no se cae por la cola de avisos).
alter table public.notifications add constraint tap_passkey_fail check (template <> 'passkey_added.v1') not valid;
select lives_ok(format($$ insert into auth.webauthn_credentials (user_id, credential_id, public_key)
                          values (%L, '\x7461702d6c6c6176652d33', '\x03') $$, :'uB'),
  'un aviso que falla no impide registrar la llave');
alter table public.notifications drop constraint tap_passkey_fail;
select is((select count(*)::int from auth.webauthn_credentials where user_id = :'uB'), 1, 'la llave quedó');
select is((select count(*)::int from public.notification_deliveries where user_id = :'uB'), 0,
  'y no quedó un aviso a medias');

select * from finish();
rollback;
