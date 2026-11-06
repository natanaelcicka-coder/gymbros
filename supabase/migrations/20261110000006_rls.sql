-- =============================================================================
-- GymBrOS v1 · 0006 · Políticas RLS (SOLO LECTURA)
-- No hay políticas de insert/update/delete: el rol authenticated ni siquiera
-- tiene esos privilegios (ver private.apply_grants). Toda escritura es RPC.
-- Tablas SIN política a propósito (solo RPC / service / admin_*):
--   audit_logs, rate_limits, job_runs, checkin_tokens, notification_deliveries,
--   platform_staff, admin_access_grants, gym_status_events, support_notes
-- =============================================================================

-- Identidad ------------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated
using (
  user_id = (select auth.uid())
  or exists (                              -- el dueño ve el nombre de su staff
    select 1 from public.gym_staff s
    where s.user_id = profiles.user_id
      and private.has_gym_role(s.gym_id, array['owner'])
  )
);

create policy user_contacts_select_own on public.user_contacts for select to authenticated
using (user_id = (select auth.uid()));

-- Gimnasios ------------------------------------------------------------------
create policy organizations_select on public.organizations for select to authenticated
using (exists (
  select 1 from public.gyms g
  where g.organization_id = organizations.id and private.is_gym_staff(g.id)
));

create policy gyms_select on public.gyms for select to authenticated
using (private.is_gym_staff(id) or private.is_linked_member(id));

create policy gym_settings_select on public.gym_settings for select to authenticated
using (private.is_gym_staff(gym_id));

create policy gym_branches_select on public.gym_branches for select to authenticated
using (private.is_gym_staff(gym_id) or private.is_linked_member(gym_id));

create policy gym_staff_select on public.gym_staff for select to authenticated
using (user_id = (select auth.uid()) or private.has_gym_role(gym_id, array['owner']));

create policy gym_staff_invites_select on public.gym_staff_invites for select to authenticated
using (private.has_gym_role(gym_id, array['owner']));

-- Socios ---------------------------------------------------------------------
create policy gym_members_select on public.gym_members for select to authenticated
using (private.is_gym_staff(gym_id) or user_id = (select auth.uid()));

create policy gym_member_invites_select on public.gym_member_invites for select to authenticated
using (private.has_gym_role(gym_id, array['owner', 'reception']));

create policy gym_join_links_select on public.gym_join_links for select to authenticated
using (private.has_gym_role(gym_id, array['owner', 'reception']));

create policy gym_join_requests_select on public.gym_join_requests for select to authenticated
using (private.has_gym_role(gym_id, array['owner', 'reception']) or user_id = (select auth.uid()));

-- Planes ---------------------------------------------------------------------
create policy gym_plans_select on public.gym_plans for select to authenticated
using (private.is_gym_staff(gym_id) or private.is_linked_member(gym_id));

create policy gym_plan_prices_select on public.gym_plan_prices for select to authenticated
using (private.is_gym_staff(gym_id) or private.is_linked_member(gym_id));

-- Membresías, cuotas y pagos: dueño y recepción del gimnasio, o el propio socio
create policy memberships_select on public.memberships for select to authenticated
using (private.has_gym_role(gym_id, array['owner', 'reception']) or private.owns_gym_member(gym_member_id));

create policy invoices_select on public.invoices for select to authenticated
using (private.has_gym_role(gym_id, array['owner', 'reception']) or private.owns_gym_member(gym_member_id));

create policy invoice_adjustments_select on public.invoice_adjustments for select to authenticated
using (
  private.has_gym_role(gym_id, array['owner', 'reception'])
  or exists (select 1 from public.invoices i
             where i.id = invoice_adjustments.invoice_id and private.owns_gym_member(i.gym_member_id))
);

create policy payments_select on public.payments for select to authenticated
using (private.has_gym_role(gym_id, array['owner', 'reception']) or private.owns_gym_member(gym_member_id));

create policy payment_voids_select on public.payment_voids for select to authenticated
using (
  private.has_gym_role(gym_id, array['owner', 'reception'])
  or exists (select 1 from public.payments p
             where p.id = payment_voids.payment_id and private.owns_gym_member(p.gym_member_id))
);

create policy payment_allocations_select on public.payment_allocations for select to authenticated
using (
  private.has_gym_role(gym_id, array['owner', 'reception'])
  or exists (select 1 from public.payments p
             where p.id = payment_allocations.payment_id and private.owns_gym_member(p.gym_member_id))
);

-- Check-in y apto -------------------------------------------------------------
create policy checkins_select on public.checkins for select to authenticated
using (private.is_gym_staff(gym_id) or private.owns_gym_member(gym_member_id));

-- Salud: solo el dueño (vencimiento) y el propio socio. Recepción usa la RPC
-- que devuelve "vigente sí/no".
create policy medical_clearances_select on public.medical_clearances for select to authenticated
using (private.has_gym_role(gym_id, array['owner']) or private.owns_gym_member(gym_member_id));

-- Avisos ---------------------------------------------------------------------
create policy notifications_select_own on public.notifications for select to authenticated
using (user_id = (select auth.uid()));

create policy push_subscriptions_select_own on public.push_subscriptions for select to authenticated
using (user_id = (select auth.uid()));

create policy notification_preferences_select_own on public.notification_preferences for select to authenticated
using (user_id = (select auth.uid()));

-- SaaS: el dueño ve su plan, sus facturas y su uso ---------------------------
create policy saas_plans_select on public.saas_plans for select to authenticated using (active);
create policy saas_plan_features_select on public.saas_plan_features for select to authenticated using (true);

create policy gym_saas_subscriptions_select on public.gym_saas_subscriptions for select to authenticated
using (private.has_gym_role(gym_id, array['owner']));

create policy saas_invoices_select on public.saas_invoices for select to authenticated
using (private.has_gym_role(gym_id, array['owner']));

create policy saas_payments_select on public.saas_payments for select to authenticated
using (private.has_gym_role(gym_id, array['owner']));

create policy usage_snapshots_select on public.usage_snapshots for select to authenticated
using (private.has_gym_role(gym_id, array['owner']));

call private.apply_grants();
