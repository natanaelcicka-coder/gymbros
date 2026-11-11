-- Landing editable desde la Admin. El contenido y las fotos van al bucket público "landing"
-- (ver *_landing_storage.sql): la landing los lee sin sesión y sin abrir la base a anon.

-- ¿Superadmin activo con MFA? La usan las políticas de Storage del bucket.
create or replace function private.is_platform_superadmin()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_aal2() and exists (
    select 1 from public.platform_staff ps
    where ps.user_id = (select auth.uid()) and ps.active and ps.role = 'superadmin'
  );
$$;

-- Deja constancia de cada publicación (Storage no audita).
create or replace function public.admin_landing_published(p_images integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin']);
  if p_images is null or p_images not between 0 and 50 then perform private.fail('INVALID_INPUT', 'images'); end if;
  perform private.audit('admin.landing_publish', null, 'landing', null, null,
                        jsonb_build_object('images', p_images), 'platform');
end $$;

call private.apply_grants();
