-- Auditoría 4 (25/11), menor: el staff seguía viendo la foto de perfil (la de hoy, no la de cuando era socio) de
-- alguien cuya ficha ya está archivada. Misma regla que private.is_linked_member: solo cuentan las fichas activas.
-- La ficha archivada muestra las iniciales; al reactivarla vuelve la foto.

-- ¿Quien pide puede ver la foto de ese usuario? Él mismo, o el staff de un gimnasio donde es socio.
create or replace function private.can_view_avatar(p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user_id = (select auth.uid())
      or exists (
        select 1 from public.gym_members m
         where m.user_id = p_user_id
           and m.status = 'active'
           and private.has_gym_role(m.gym_id, array['owner', 'reception', 'trainer'])
      );
$$;

call private.apply_grants();
