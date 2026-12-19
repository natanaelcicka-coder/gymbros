-- Auditoría 4 (menor): archive_gym_member no validaba el largo del motivo. Con más de 500 caracteres fallaba
-- recién al auditar, con el error crudo del check de audit_logs en vez de INVALID_INPUT. La app corta en 300.

-- Copia de 20261122000001: suma la validación del motivo (el tope de audit_logs.reason).
create or replace function public.archive_gym_member(p_gym_id uuid, p_member_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner', 'reception']);
  perform private.assert_gym_not_suspended(p_gym_id);
  if char_length(btrim(coalesce(p_reason, ''))) > 500 then perform private.fail('INVALID_INPUT', 'reason'); end if;

  if exists (select 1 from public.memberships ms
              where ms.gym_id = p_gym_id and ms.gym_member_id = p_member_id and ms.status = 'active') then
    perform private.fail('HAS_ACTIVE_MEMBERSHIP');
  end if;

  update public.gym_members set status = 'archived'
   where id = p_member_id and gym_id = p_gym_id and status = 'active';
  if not found then perform private.fail('NOT_FOUND'); end if;

  perform private.audit('member.archive', p_gym_id, 'gym_member', p_member_id, nullif(btrim(coalesce(p_reason, '')), ''));
end $$;

call private.apply_grants();
