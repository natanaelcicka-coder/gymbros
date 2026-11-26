-- Auditoría 4, B14 (26/11/2026): se podía anular una factura de GymBrOS ya cobrada (entera o en parte). Los pagos
-- no se pueden borrar, así que quedaban colgados de una factura anulada y el período se podía emitir y cobrar de nuevo.

-- Copia de 20261111000018_rpc_admin_facturacion.sql: con pagos registrados falla con INVOICE_HAS_PAYMENTS.
create or replace function public.admin_void_saas_invoice(p_invoice_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_gym uuid;
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if not private.is_aal2() then perform private.fail('MFA_REQUIRED'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 5 and 300 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  select gym_id, voided_at into v_gym from public.saas_invoices where id = p_invoice_id for update;
  if not found then perform private.fail('NOT_FOUND'); end if;
  if exists (select 1 from public.saas_invoices where id = p_invoice_id and voided_at is not null) then
    perform private.fail('ALREADY_VOIDED');
  end if;
  -- saas_payments no se borra ni se anula: una factura anulada con pagos dejaba plata cobrada sin factura.
  if exists (select 1 from public.saas_payments where saas_invoice_id = p_invoice_id) then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  update public.saas_invoices
     set voided_at = now(), void_reason = btrim(p_reason)
   where id = p_invoice_id;

  perform private.audit('admin.saas_invoice_void', v_gym, 'saas_invoice', p_invoice_id, btrim(p_reason), '{}'::jsonb, 'platform');
end $$;

call private.apply_grants();
