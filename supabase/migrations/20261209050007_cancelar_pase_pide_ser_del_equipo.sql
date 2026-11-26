-- Auditoría 4 (menor): quien pidió un pase lo podía cancelar aunque ya no fuera del equipo del gimnasio
-- (cancel_member_transfer salteaba el control de rol, y con él el del segundo factor, para requested_by).
-- Ahora cancelar pide siempre ser dueño o recepción del gimnasio de origen, que es lo que ya era quien lo pidió.

-- Copia de 20261203000001: el control de rol deja de saltearse para quien pidió el pase.
create or replace function public.cancel_member_transfer(p_transfer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_t public.member_transfers%rowtype;
begin
  if (select auth.uid()) is null then perform private.fail('UNAUTHENTICATED'); end if;
  select t.* into v_t from public.member_transfers t where t.id = p_transfer_id and t.status = 'pending' for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  -- También quien lo pidió: si ya no es del equipo, no decide sobre los socios del gimnasio.
  perform private.assert_gym_role(v_t.from_gym_id, array['owner', 'reception']);
  update public.member_transfers set status = 'cancelled', resolved_at = now() where id = v_t.id;
  perform private.audit('member.transfer_cancel', v_t.from_gym_id, 'gym_member', v_t.from_member_id, null,
                        jsonb_build_object('transfer_id', v_t.id));
end $$;

call private.apply_grants();
