-- T63 · Carnet del socio: todo lo que muestra, en una sola RPC y solo para el propio socio.
create or replace function public.get_my_member_card(p_gym_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_member public.gym_members%rowtype;
  v_today  date;
begin
  if v_uid is null then perform private.fail('UNAUTHENTICATED'); end if;
  select * into v_member from public.gym_members m
   where m.gym_id = p_gym_id and m.user_id = v_uid and m.status = 'active';
  -- Pedir el carnet de un gimnasio donde no sos socio es lo mismo que pedir el de otro.
  if not found then perform private.fail('FORBIDDEN'); end if;
  v_today := private.gym_today(p_gym_id);

  return (
    select jsonb_build_object(
      'gym_name', g.name,
      'slug', g.slug,
      'logo_path', g.logo_path,
      'member_number', v_member.member_number,
      'display_name', coalesce((select p.display_name from public.profiles p where p.user_id = v_uid), v_member.display_name),
      'avatar_path', (select p.avatar_path from public.profiles p where p.user_id = v_uid),
      'member_since', private.member_since(v_member.id),
      'today', v_today,
      'access_status', private.member_access_status(v_member.id),
      'plan_name', (
        select gp.name from public.memberships ms join public.gym_plans gp on gp.id = ms.plan_id
         where ms.gym_member_id = v_member.id and ms.status = 'active'
         order by ms.start_date desc limit 1),
      'next_due_date', (
        select min(b.due_date) from public.invoice_balances b
         where b.gym_member_id = v_member.id and b.status in ('open', 'partial'))
    )
    from public.gyms g where g.id = p_gym_id
  );
end $$;

call private.apply_grants();
