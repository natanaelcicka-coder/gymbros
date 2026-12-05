-- Seguridad (20261210000002): el sha256 sin clave del email invitado se olvida cuando la invitación al equipo
-- (gimnasio o cadena) se acepta, se revoca o vence. Mientras está vigente se conserva: hace falta para aceptarla.
begin;
select plan(7);

insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('f6000000-0000-4000-8000-000000000001', 'invita60@tap.test', now(), 'authenticated', 'authenticated');
insert into public.organizations (id, name, created_by)
  values ('f6000000-0000-4000-8000-0000000000b1', 'Org 60', 'f6000000-0000-4000-8000-000000000001');
insert into public.gyms (id, organization_id, slug, name, created_by)
  values ('f6000000-0000-4000-8000-0000000000a1', 'f6000000-0000-4000-8000-0000000000b1', 'tap-60', 'Tap 60',
          'f6000000-0000-4000-8000-000000000001');
insert into public.chains (id, name, home_gym_id, created_by)
  values ('f6000000-0000-4000-8000-0000000000c1', 'Cadena 60', 'f6000000-0000-4000-8000-0000000000a1',
          'f6000000-0000-4000-8000-000000000001');

insert into public.gym_staff_invites (id, gym_id, role, email_sha256, email_hint, token_sha256, expires_at, created_by)
select ('f6000000-0000-4000-8000-00000000010' || n)::uuid, 'f6000000-0000-4000-8000-0000000000a1', 'reception',
       private.sha256_hex('invita60@tap.test'), 'i***@tap.test', private.sha256_hex('tok60-' || n),
       now() + case when n = 3 then interval '-1 day' else interval '7 days' end, 'f6000000-0000-4000-8000-000000000001'
  from generate_series(1, 4) n;
insert into public.chain_staff_invites (id, chain_id, role, all_gyms, email_sha256, email_hint, token_sha256, expires_at, created_by)
values ('f6000000-0000-4000-8000-000000000201', 'f6000000-0000-4000-8000-0000000000c1', 'supervisor', true,
        private.sha256_hex('invita60@tap.test'), 'i***@tap.test', private.sha256_hex('tok60-cadena'),
        now() + interval '7 days', 'f6000000-0000-4000-8000-000000000001');

update public.gym_staff_invites set accepted_at = now(), accepted_by = 'f6000000-0000-4000-8000-000000000001'
 where id = 'f6000000-0000-4000-8000-000000000101';
update public.gym_staff_invites set revoked_at = now() where id = 'f6000000-0000-4000-8000-000000000102';
update public.chain_staff_invites set revoked_at = now() where id = 'f6000000-0000-4000-8000-000000000201';

select is((select email_sha256 from public.gym_staff_invites where id = 'f6000000-0000-4000-8000-000000000101'),
  private.forgotten_email_sha256('f6000000-0000-4000-8000-000000000101'), 'aceptada: el hash del email se olvida');
select is((select email_sha256 from public.gym_staff_invites where id = 'f6000000-0000-4000-8000-000000000102'),
  private.forgotten_email_sha256('f6000000-0000-4000-8000-000000000102'), 'revocada: el hash del email se olvida');
select is((select email_sha256 from public.chain_staff_invites where id = 'f6000000-0000-4000-8000-000000000201'),
  private.forgotten_email_sha256('f6000000-0000-4000-8000-000000000201'), 'cadena revocada: el hash del email se olvida');
select is((select email_sha256 from public.gym_staff_invites where id = 'f6000000-0000-4000-8000-000000000103'),
  private.sha256_hex('invita60@tap.test'), 'vencida: queda hasta la limpieza diaria');

select private.job_cleanup();
select is((select email_sha256 from public.gym_staff_invites where id = 'f6000000-0000-4000-8000-000000000103'),
  private.forgotten_email_sha256('f6000000-0000-4000-8000-000000000103'), 'vencida: la limpieza diaria la olvida');
select is((select email_sha256 from public.gym_staff_invites where id = 'f6000000-0000-4000-8000-000000000104'),
  private.sha256_hex('invita60@tap.test'), 'vigente: conserva el hash para poder aceptarla');
select ok(private.forgotten_email_sha256('f6000000-0000-4000-8000-000000000101') ~ '^[0-9a-f]{64}$',
  'el valor olvidado sigue cumpliendo el check de la columna');

select * from finish();
rollback;
