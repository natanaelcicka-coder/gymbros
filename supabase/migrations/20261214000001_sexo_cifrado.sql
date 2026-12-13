-- Decisión del dueño (13/12/2026): el sexo que carga la persona en "Mi progreso" también se cifra por campo
-- (@gymbros/crypto, propósito 'body_sex'), como el teléfono y las medidas. El servidor de Next cifra
-- '<user_id>:<female|male>' antes de llamar a la RPC y lo descifra al leer; la base solo ve el cifrado.
-- Las cuentas (IMC, grasa, músculo) ya se hacen en TypeScript con el valor descifrado: acá no se calcula nada.
--
-- Transición: la columna en claro `sex` queda (ahora nullable) para las filas viejas. `pnpm rotate-keys` las cifra
-- (idempotente) y la pone en null; la app lee las dos mientras tanto. Cuando no quede ninguna con `sex`, otra
-- migración borra la columna.
--
-- Despliegue: esta migración y la app que manda p_sex_encrypted salen juntas (aplicar la migración y publicar la app
-- enseguida). PostgREST busca la RPC por el nombre del parámetro: entre una y otra, el alta y "Elegí tu figura"
-- fallan con PGRST202. No se deja la versión vieja en paralelo porque volvería a guardar el sexo en claro.

alter table public.body_profiles
  add column sex_encrypted text check (sex_encrypted like 'v1:%'),
  alter column sex drop not null,
  add constraint body_profiles_sex_present check (sex is not null or sex_encrypted is not null);

-- Cambia el parámetro: la RPC ya no recibe el sexo en claro. Se borra la versión vieja para que nadie lo guarde así.
drop function public.set_my_body_sex(text);

-- La figura se asigna una sola vez (decisión del 14/11/2026). La base no puede comparar dos cifrados (cada uno
-- lleva su nonce): si ya hay figura, ALREADY_EXISTS siempre, y el servidor descifra la guardada para decidir si
-- era la misma (un reintento del alta, no es error) u otra.
create function public.set_my_body_sex(p_sex_encrypted text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  -- Un cifrado de '<uuid>:female' mide ~110 caracteres; el tope deja margen para un id de clave largo.
  if p_sex_encrypted is null or char_length(p_sex_encrypted) > 200
     or p_sex_encrypted !~ '^v1:[a-z0-9]{1,16}:[A-Za-z0-9_-]+:[A-Za-z0-9_-]*:[A-Za-z0-9_-]+$' then
    perform private.fail('INVALID_INPUT', 'sex');
  end if;

  insert into public.body_profiles (user_id, sex_encrypted) values (v_uid, p_sex_encrypted)
  on conflict (user_id) do nothing;
  if not found then perform private.fail('ALREADY_EXISTS', 'body_sex'); end if;
end $$;

call private.apply_grants();
