-- Auditoría 4 (menor): un ajuste de menos de un centavo se redondeaba a cero y salía el error crudo del
-- check de la tabla; uno enorme, "numeric field overflow"; y 100,005 se guardaba como 100,01 sin avisar.
-- Ahora el monto se valida como en register_payment: dos decimales y dentro de numeric(12,2).

-- Copia de 20261111000011: solo cambia la validación del monto.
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
  if p_amount is null or p_amount = 0 or abs(p_amount) > 9999999999.99 or p_amount <> round(p_amount, 2) then
    perform private.fail('INVALID_INPUT', 'amount');
  end if;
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

call private.apply_grants();
