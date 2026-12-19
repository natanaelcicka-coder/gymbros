-- Auditoría 4 (menor): admin_set_gym_status con p_status null pasaba la validación (null not in (...) no es true) y
-- terminaba en el error crudo de NOT NULL de gyms.status. Ahora es INVALID_INPUT, como cualquier estado inválido.

-- Copia de 20261209040005_reabrir_gimnasio_sin_duplicar_gratis.sql: solo suma "p_status is null or".
create or replace function public.admin_set_gym_status(p_gym_id uuid, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_from  text;
  v_owner uuid;
  v_creator uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'support']);
  if p_status is null or p_status not in ('active', 'suspended', 'closed') then perform private.fail('INVALID_INPUT', 'status'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 500 then perform private.fail('INVALID_INPUT', 'reason'); end if;

  select status, created_by into v_from, v_creator from public.gyms where id = p_gym_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if v_from = p_status then return; end if;
  -- Cerrado no ocupa el lugar Gratis de quien lo creó: al reabrirlo no puede quedar con dos en Gratis o en prueba.
  if v_from = 'closed'
     and exists (select 1 from public.gym_saas_subscriptions s
                  where s.gym_id = p_gym_id and (s.plan_code = 'free' or s.status = 'trialing') and s.status <> 'cancelled')
     and private.free_slot_taken(v_creator, p_gym_id) then
    perform private.fail('FREE_PLAN_ALREADY_USED');
  end if;

  update public.gyms set status = p_status where id = p_gym_id;
  insert into public.gym_status_events (gym_id, from_status, to_status, reason, actor_id)
  values (p_gym_id, v_from, p_status, btrim(p_reason), (select auth.uid()));
  perform private.audit('admin.gym_status', p_gym_id, 'gym', p_gym_id, btrim(p_reason),
                        jsonb_build_object('from', v_from, 'to', p_status), 'platform');

  for v_owner in select user_id from public.gym_staff where gym_id = p_gym_id and role = 'owner' and status = 'active' loop
    perform private.notify_user(v_owner, p_gym_id, 'gym_status_changed.v1',
                                jsonb_build_object('status', p_status),
                                'gym_status:' || p_gym_id || ':' || extract(epoch from now())::bigint || ':' || v_owner);
  end loop;
end $$;

call private.apply_grants();
