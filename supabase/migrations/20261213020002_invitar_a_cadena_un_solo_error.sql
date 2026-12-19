-- Decisión del dueño (13/12/2026): invitar a una cadena no revela nada del gimnasio invitado. Que no exista, que esté
-- en el plan Gratis o en otra cadena falla igual (INVITE_NOT_POSSIBLE): con tres errores distintos se podía averiguar
-- el plan y la cadena de cualquier @usuario. Lo del titular (permisos, su plan, el tope por hora) sigue específico.
-- Esos tres casos devuelven {error} en vez de lanzar: una excepción deshace el rate_limit y los intentos fallidos
-- no sumarían al tope de 30 por hora (mismo arreglo que redeem_promo_code).

-- Copia de 20261203000001_cadenas.sql: solo cambian los tres códigos del invitado.
create or replace function public.invite_gym_to_chain(p_chain_id uuid, p_slug text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_slug  text := lower(ltrim(btrim(coalesce(p_slug, '')), '@'));
  v_gym   public.gyms%rowtype;
  v_other uuid;
  v_id    uuid;
begin
  perform private.assert_chain_role(p_chain_id, array['holder', 'owner']);
  perform private.assert_chain_writable(p_chain_id);
  perform private.rate_limit('chain_invite:' || (select auth.uid()), 30, 3600);
  if v_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then perform private.fail('INVALID_INPUT', 'slug'); end if;

  select g.* into v_gym from public.gyms g where g.slug = v_slug and g.status = 'active';
  if not found then return jsonb_build_object('error', 'INVITE_NOT_POSSIBLE'); end if;
  if private.gym_plan_code(v_gym.id) = 'free' then return jsonb_build_object('error', 'INVITE_NOT_POSSIBLE'); end if;
  select cg.chain_id into v_other from public.chain_gyms cg where cg.gym_id = v_gym.id;
  if v_other = p_chain_id then perform private.fail('ALREADY_EXISTS', 'chain_gym'); end if;
  if v_other is not null then return jsonb_build_object('error', 'INVITE_NOT_POSSIBLE'); end if;

  -- Reinvitar devuelve la pendiente (no duplica).
  insert into public.chain_gym_invites (chain_id, gym_id, invited_by)
  values (p_chain_id, v_gym.id, (select auth.uid()))
  on conflict (chain_id, gym_id) where status = 'pending' do nothing
  returning id into v_id;
  if v_id is null then
    select i.id into v_id from public.chain_gym_invites i
     where i.chain_id = p_chain_id and i.gym_id = v_gym.id and i.status = 'pending';
  else
    perform private.audit('chain.gym_invite', v_gym.id, 'chain', p_chain_id);
    -- Los dueños del gimnasio invitado se enteran por un aviso (el push dice siempre "Tenés un aviso nuevo").
    perform private.notify_user(st.user_id, v_gym.id, 'chain_gym_invite.v1',
              jsonb_build_object('gym_name', v_gym.name,
                                 'chain_name', (select c.name from public.chains c where c.id = p_chain_id)),
              'chain_gym_invite:' || v_id || ':' || st.user_id, array['in_app', 'push'])
      from public.gym_staff st
     where st.gym_id = v_gym.id and st.role = 'owner' and st.status = 'active';
  end if;

  return jsonb_build_object('invite_id', v_id, 'gym_id', v_gym.id, 'gym_name', v_gym.name, 'slug', v_gym.slug);
end $$;

call private.apply_grants();
