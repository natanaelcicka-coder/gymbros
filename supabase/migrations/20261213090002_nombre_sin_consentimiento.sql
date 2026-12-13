-- Cambiar el nombre nunca crea un perfil ni registra declaraciones nuevas.
create function public.update_my_display_name(p_display_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 80 then
    perform private.fail('INVALID_INPUT', 'display_name');
  end if;
  update public.profiles set display_name = btrim(p_display_name) where user_id = v_uid;
  if not found then perform private.fail('NOT_FOUND'); end if;
  perform private.audit('profile.rename', null, 'user', v_uid);
end $$;

call private.apply_grants();
