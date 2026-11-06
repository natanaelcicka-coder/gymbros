-- T32 · Correcciones sobre una cuota: descuento/corrección y anulación.

create or replace function public.add_invoice_adjustment(
  p_gym_id uuid, p_invoice_id uuid, p_kind text, p_amount numeric, p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_member uuid;
  v_balance numeric;
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_kind is null or p_kind not in ('discount', 'correction') then
    perform private.fail('INVALID_INPUT', 'kind');
  end if;
  if p_amount is null or p_amount = 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;
  if p_kind = 'discount' and p_amount > 0 then perform private.fail('INVALID_INPUT', 'amount'); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 300 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  select i.gym_member_id into v_member
    from public.invoices i
   where i.id = p_invoice_id and i.gym_id = p_gym_id and i.voided_at is null
   for update;
  if not found then perform private.fail('NOT_FOUND'); end if;

  select b.balance into v_balance from public.invoice_balances b
   where b.invoice_id = p_invoice_id and b.gym_id = p_gym_id;
  if v_balance + p_amount < 0 then perform private.fail('DISCOUNT_EXCEEDS_BALANCE'); end if;

  insert into public.invoice_adjustments (gym_id, invoice_id, kind, amount, reason, created_by)
  values (p_gym_id, p_invoice_id, p_kind, p_amount, btrim(p_reason), (select auth.uid()));

  perform private.apply_member_credit(p_gym_id, v_member);

  -- Auditoría sin montos (AGENTS.md §2.6).
  perform private.audit('invoice.adjust', p_gym_id, 'invoice', p_invoice_id, null,
                        jsonb_build_object('kind', p_kind));
end $$;

create or replace function public.void_invoice(p_gym_id uuid, p_invoice_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_gym_role(p_gym_id, array['owner']);
  perform private.assert_gym_writable(p_gym_id);

  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 300 then
    perform private.fail('INVALID_INPUT', 'reason');
  end if;

  if not exists (select 1 from public.invoices i
                  where i.id = p_invoice_id and i.gym_id = p_gym_id and i.voided_at is null) then
    perform private.fail('NOT_FOUND');
  end if;

  -- Con pagos imputados primero hay que anular los pagos.
  if exists (
    select 1 from public.payment_allocations pa
     where pa.invoice_id = p_invoice_id and pa.gym_id = p_gym_id
       and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)
  ) then
    perform private.fail('INVOICE_HAS_PAYMENTS');
  end if;

  update public.invoices set voided_at = now(), void_reason = btrim(p_reason) where id = p_invoice_id;
  perform private.audit('invoice.void', p_gym_id, 'invoice', p_invoice_id, btrim(p_reason));
end $$;

call private.apply_grants();
