-- Auditoría 2 · hallazgo 32: el kiosco mostraba "Apto vencido" a todo socio sin apto, también en
-- gimnasios cuyo plan no incluye aptos. Copia de 20261110000007: solo cambia la columna medical_valid.
create or replace function public.recent_checkins(p_branch_id uuid, p_since timestamptz)
returns table (checkin_id uuid, display_name text, access_status text, medical_valid boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_gym uuid;
  v_uses_medical boolean;
begin
  select gym_id into v_gym from public.gym_branches where id = p_branch_id;
  if v_gym is null then perform private.fail('NOT_FOUND', 'branch'); end if;
  perform private.assert_gym_role(v_gym, array['owner', 'reception']);
  v_uses_medical := private.gym_has_feature(v_gym, 'medical_clearance');

  return query
  select c.id, m.display_name, c.access_status,
         -- null = no hay nada que avisar: el plan no incluye aptos o al socio nunca le cargaron uno.
         case when v_uses_medical
                   and exists (select 1 from public.medical_clearances mc where mc.gym_member_id = m.id)
              then private.medical_valid(m.id) end,
         c.created_at
  from public.checkins c join public.gym_members m on m.id = c.gym_member_id
  where c.branch_id = p_branch_id
    and c.created_at > greatest(p_since, now() - interval '10 minutes')
  order by c.created_at desc
  limit 20;
end $$;

call private.apply_grants();
