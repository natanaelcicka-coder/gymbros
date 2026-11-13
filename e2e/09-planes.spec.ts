// Fase 2: desde Planes el dueño borra un plan que nunca se usó y pasa los socios de un plan a otro.
import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { APP, createOwnerWithGym, expectAccessible, rpc, signInApp } from './ayuda';

test('el dueño borra un plan sin uso y pasa los socios a otro plan', async ({ page }) => {
  const owner = await createOwnerWithGym('Planes');
  const validFrom = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const newPlan = (name: string, amount: number) =>
    rpc<string>(owner.client, 'create_gym_plan', {
      p_gym_id: owner.gymId,
      p_name: name,
      p_description: null,
      p_period_unit: 'month',
      p_period_count: 1,
      p_billing_anchor: 'start_date',
      p_fixed_day: null,
      p_amount: amount,
      p_valid_from: validFrom,
    });
  await newPlan('Pase libre', 45000);
  await newPlan('Sin uso', 10000);
  for (const name of ['Ana Ruiz', 'Bruno Sosa']) {
    const member = await rpc<{ gym_member_id: string }>(owner.client, 'create_gym_member', {
      p_gym_id: owner.gymId,
      p_display_name: name,
      p_phone_encrypted: 'v1:k:n:c:t',
      p_phone_hmac: randomBytes(32).toString('hex'),
      p_phone_hint: '1234',
    });
    await rpc(owner.client, 'create_membership', {
      p_gym_id: owner.gymId,
      p_gym_member_id: member.gym_member_id,
      p_plan_id: owner.planId,
      // Hoy en la zona del gimnasio: cerca de medianoche UTC ya es otro día.
      p_start_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date()),
    });
  }

  await signInApp(page, owner, `/panel/${owner.slug}/planes`);
  await page.goto(`${APP}/panel/${owner.slug}/planes`);
  // Los planes con socios no se pueden borrar.
  await expect(page.getByRole('button', { name: 'Borrar el plan Mensual' })).toHaveCount(0);

  // Borrar pide confirmación; "Cancelar" devuelve el foco a "Borrar".
  await page.getByRole('button', { name: 'Borrar el plan Sin uso' }).click();
  await expect(page.getByText('¿Borrar «Sin uso»? No se puede deshacer.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sí, borrar' })).toBeFocused();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByRole('button', { name: 'Borrar el plan Sin uso' })).toBeFocused();
  await page.getByRole('button', { name: 'Borrar el plan Sin uso' }).click();
  await page.getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(page.getByRole('cell', { name: /Sin uso/ })).toHaveCount(0);

  // Pasar socios: el paso muestra a cuántos y a qué precio, y el resultado queda anunciado.
  await page.getByRole('button', { name: 'Pasar socios a otro plan: Mensual' }).click();
  const select = page.getByRole('combobox', { name: 'Pasar los socios de «Mensual» a' });
  await expect(select).toBeFocused();
  await select.selectOption({ label: 'Pase libre' });
  await expect(
    page.getByText(/Vas a pasar 2 socios activos de «Mensual» a «Pase libre» \(\$\s?45\.000,00 por mes\)/),
  ).toBeVisible();
  await expectAccessible(page, 'planes: pasar socios');
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Listo: pasaste 2 socios.' })).toContainText(
    'Ahora podés desactivarlo.',
  );
  // Ya no quedan socios para pasar desde Mensual.
  await expect(page.getByRole('button', { name: 'Pasar socios a otro plan: Mensual' })).toHaveCount(0);
});
