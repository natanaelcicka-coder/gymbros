-- T34 · Bandeja de avisos del socio: marcar como leídos.
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_n   integer;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;

  update public.notifications n
     set read_at = now()
   where n.user_id = v_uid and n.read_at is null
     and (p_ids is null or n.id = any (p_ids));
  get diagnostics v_n = row_count;
  return v_n;
end $$;

call private.apply_grants();
