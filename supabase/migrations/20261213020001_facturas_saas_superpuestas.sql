-- Decisión del dueño (13/12/2026): dos facturas de GymBrOS del mismo gimnasio con períodos que se pisan se permiten,
-- pero con aviso. La Admin pregunta antes de emitir: esta lectura devuelve las facturas vigentes (no anuladas) cuyo
-- período toca el que se quiere emitir. La confirmación la exige la acción del servidor, no la base: emitir igual
-- sigue siendo válido (un ajuste, un mes partido por cambio de plan).
-- Solo lee saas_invoices (lo que GymBrOS cobra): nada del dinero de los socios (AGENTS.md §2.7).
create or replace function public.admin_saas_invoice_overlaps(p_gym_id uuid, p_period_start date, p_period_end date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.assert_platform_role(array['superadmin', 'finance']);
  if p_gym_id is null or p_period_start is null or p_period_end is null then
    perform private.fail('INVALID_INPUT', 'dates');
  end if;
  if p_period_end <= p_period_start or (p_period_end - p_period_start) > 366 then
    perform private.fail('INVALID_INPUT', 'period');
  end if;

  -- Los dos extremos están incluidos (como la guardia de la cortesía): 1/12–31/12 y 31/12–30/1 se pisan.
  return coalesce((
    select jsonb_agg(jsonb_build_object('period_start', i.period_start, 'period_end', i.period_end)
                     order by i.period_start, i.period_end)
      from public.saas_invoices i
     where i.gym_id = p_gym_id and i.voided_at is null
       and i.period_start <= p_period_end and i.period_end >= p_period_start), '[]'::jsonb);
end $$;

call private.apply_grants();
