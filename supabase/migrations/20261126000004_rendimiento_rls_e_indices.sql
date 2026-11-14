-- Rendimiento (auditoría 2, hallazgo 38): las políticas RLS llaman a has_gym_role / is_gym_staff por cada fila
-- que tocan. Encadenaban hasta 4 funciones sql (is_gym_staff -> has_gym_role -> staff_mfa_ok -> is_aal2 y
-- user_has_verified_mfa) y Postgres replanifica cada nivel anidado en cada fila. Acá quedan en UNA consulta
-- con la MISMA regla; staff_mfa_ok sigue siendo la que usan assert_gym_role y my_workspaces.
-- Si cambia la regla de MFA hay que cambiarla en los tres lugares: supabase/tests/25 las compara y avisa.

-- Equivale a la definición de 20261122000004 porque gym_staff tiene unique (gym_id, user_id):
-- la fila que da el rol es la misma que cuenta los 14 días de gracia.
create or replace function private.has_gym_role(p_gym_id uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  -- La misma regla que staff_mfa_ok, incrustada: la RLS evalúa esto por fila.
  select exists (
    select 1 from public.gym_staff s
    where s.gym_id = p_gym_id
      and s.user_id = (select auth.uid())
      and s.status = 'active'
      and s.role = any (p_roles)
      and (
        coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
        or (
          s.created_at + interval '14 days' > now()
          and not exists (select 1 from public.mfa_activations a where a.user_id = s.user_id)
        )
      )
  );
$$;

-- El mismo cuerpo con los tres roles, en vez de llamar a has_gym_role (un nivel menos por fila).
create or replace function private.is_gym_staff(p_gym_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  -- La misma regla que staff_mfa_ok, incrustada: la RLS evalúa esto por fila.
  select exists (
    select 1 from public.gym_staff s
    where s.gym_id = p_gym_id
      and s.user_id = (select auth.uid())
      and s.status = 'active'
      and s.role = any (array['owner', 'reception', 'trainer'])
      and (
        coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
        or (
          s.created_at + interval '14 days' > now()
          and not exists (select 1 from public.mfa_activations a where a.user_id = s.user_id)
        )
      )
  );
$$;

-- "Socio desde" (private.member_since, en cada carnet) y la ficha del socio buscan por socio sin filtrar estado:
-- el único índice por socio era parcial (status = 'active') y no servía.
create index if not exists memberships_member_start on public.memberships (gym_member_id, start_date);

-- La Auditoría de la Admin lista sin filtrar gimnasio, ordenada por fecha: sin esto ordena la tabla entera.
create index if not exists audit_logs_time on public.audit_logs (occurred_at desc);

-- Nadie busca ni ordena por lower(display_name): el índice solo costaba en cada alta, importación y cambio de nombre.
drop index if exists public.gym_members_gym_name;

call private.apply_grants();
