-- Decisión del dueño (13/12): al cerrar sesión, ese navegador deja de recibir los avisos de la cuenta.
-- El navegador se desuscribe solo; acá se borra la fila de ese endpoint, solo si es de quien cierra la sesión
-- (el mismo endpoint pudo pasar a otra cuenta en el mismo celular: esa no se toca).

create or replace function public.delete_my_push_subscription(p_endpoint text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_endpoint is null or p_endpoint not like 'https://%' or char_length(p_endpoint) > 1000 then
    perform private.fail('INVALID_INPUT', 'endpoint');
  end if;

  delete from public.push_subscriptions s where s.endpoint = p_endpoint and s.user_id = v_uid;
end $$;

-- "Cerrar sesión en todos los dispositivos": ningún dispositivo queda con sesión, así que ninguno recibe más avisos.
create or replace function public.delete_my_push_subscriptions()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  delete from public.push_subscriptions s where s.user_id = v_uid;
end $$;

call private.apply_grants();
