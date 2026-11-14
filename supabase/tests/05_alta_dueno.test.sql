-- Alta del dueño: check_gym_handle (libre, ocupado, reservado, formato, alias de los últimos 90 días,
-- sugerencias libres) y los @ reservados por las rutas de la app.
begin;
set timezone = 'America/Argentina/Buenos_Aires';
select plan(18);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('d0000000-0000-4000-8000-000000000051', 'alta1@tap.test', now(), 'authenticated', 'authenticated'),
  ('d0000000-0000-4000-8000-000000000052', 'alta2@tap.test', now(), 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000051","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Ana', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000051","aal":"aal2","role":"authenticated"}', true);
select public.create_gym('Tap Alta', 'tap-alta', 'Central') as gym \gset

select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000052","aal":"aal1","role":"authenticated"}', true);
select public.upsert_my_profile('Beto', true, 't1', 'p1');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000052","aal":"aal2","role":"authenticated"}', true);
-- Un @ que es una ruta de la app no se puede tomar al crear el gimnasio.
select throws_ok($$ select public.create_gym('Tap Socios', 'socios', 'Central') $$, 'P0001', 'HANDLE_RESERVED',
                 'create_gym no acepta un @ que choca con una ruta (socios)');
select throws_ok($$ select public.create_gym('Tap Nuevo', 'nuevo', 'Central') $$, 'P0001', 'HANDLE_RESERVED',
                 'create_gym no acepta nuevo (/panel/nuevo)');
-- Ocupa la sugerencia "-gym" para ver que no se ofrece.
select public.create_gym('Tap Alta Gym', 'tap-alta-gym', 'Central');
reset role;

-- Alias: uno reciente (en cuarentena) y uno de hace más de 90 días (libre).
insert into public.gym_slug_aliases (slug, gym_id, created_at) values
  ('tap-alta-vieja', :'gym', now() - interval '10 days'),
  ('tap-alta-antigua', :'gym', now() - interval '100 days');

select ok(has_function_privilege('anon', 'public.check_gym_handle(text, text)', 'EXECUTE'),
          'anon puede ejecutar check_gym_handle');
select ok(has_function_privilege('authenticated', 'public.check_gym_handle(text, text)', 'EXECUTE'),
          'authenticated puede ejecutar check_gym_handle');
select ok(not has_function_privilege('anon', 'private.gym_handle_status(text)', 'EXECUTE'),
          'anon no ejecuta el helper privado');

-- Todo lo que sigue corre como anon, como /empezar sin sesión.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select is(public.check_gym_handle('tap-libre-xyz'),
          '{"available": true, "reason": null, "suggestions": []}'::jsonb, 'un @ libre está disponible');
select is(public.check_gym_handle(' @Tap-Libre-XYZ ')->>'available', 'true', 'se normaliza: @, espacios y mayúsculas');
select is(public.check_gym_handle('tap-alta')->>'reason', 'TAKEN', 'el @ de otro gimnasio está ocupado');
select is(public.check_gym_handle('nuevo')->>'reason', 'RESERVED', 'nuevo está reservado');
select is(public.check_gym_handle('sumar-socios')->>'reason', 'RESERVED', 'sumar-socios está reservado');
select is(public.check_gym_handle('ab')->>'reason', 'FORMAT', 'menos de 3 caracteres es formato inválido');
select is(public.check_gym_handle('tap_alta!')->>'reason', 'FORMAT', 'caracteres raros es formato inválido');
select is(public.check_gym_handle(repeat('a', 101))->'suggestions', '[]'::jsonb, 'una entrada enorme no arma sugerencias');
select is(public.check_gym_handle('tap-alta-vieja')->>'reason', 'TAKEN', 'un alias de los últimos 90 días está ocupado');
select is(public.check_gym_handle('tap-alta-antigua')->>'available', 'true', 'un alias de hace más de 90 días se libera');

select is(public.check_gym_handle('tap-alta', 'Córdoba')->'suggestions',
          '["tap-alta-cordoba", "tap-alta-2", "tap-alta-3"]'::jsonb,
          'sugiere con la ciudad y números, y saltea la que está ocupada (tap-alta-gym)');
select is((select count(*)::int
             from jsonb_array_elements_text(public.check_gym_handle('nuevo', 'Rosario')->'suggestions') s
            where (public.check_gym_handle(s)->>'available')::boolean),
          3, 'las 3 sugerencias de un @ reservado están todas libres');
select is((select count(*)::int
             from jsonb_array_elements_text(public.check_gym_handle(repeat('x', 45))->'suggestions') s
            where char_length(s) <= 40 and (public.check_gym_handle(s)->>'available')::boolean),
          3, 'las sugerencias de un @ largo se recortan a 40 y están libres');

reset role;
select * from finish();
rollback;
