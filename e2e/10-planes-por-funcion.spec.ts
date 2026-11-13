// P1 · Matriz por plan: en Free, importar, exportar, los aumentos programados y el apto físico muestran el
// cartel del plan (no un error) y el carnet del socio lleva la marca GymBrOS.
import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { APP, createAccount, createOwnerWithGym, expectAccessible, rpc, service, signInApp } from './ayuda';

test('Free: importar y exportar muestran "Disponible en el plan Estándar"', async ({ page }) => {
  const owner = await createOwnerWithGym('Gratis', { plan: 'free' });
  await signInApp(page, owner, `/panel/${owner.slug}`);

  await page.goto(`${APP}/panel/${owner.slug}/socios/importar`);
  await expect(page.getByText('Disponible en el plan Estándar.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver planes' })).toBeVisible();
  await expectAccessible(page, 'importar en Free');

  await page.goto(`${APP}/panel/${owner.slug}/reportes`);
  await expect(page.getByText('Disponible en el plan Estándar.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Exportar socios/ })).toHaveCount(0);
  await expectAccessible(page, 'reportes en Free');
});

test('Free: el carnet del socio dice "Hecho con GymBrOS"', async ({ page }) => {
  const owner = await createOwnerWithGym('Gratis Carnet', { plan: 'free' });
  const member = await createAccount('Socia Free', { mfa: false });
  const { error } = await service().from('gym_members').insert({
    gym_id: owner.gymId,
    user_id: member.userId,
    display_name: 'Socia Free',
    source: 'manual',
    status: 'active',
  });
  if (error) throw new Error(error.message);

  await signInApp(page, member, '/carnet');
  await page.goto(`${APP}/carnet`);
  await expect(page.getByText('Hecho con GymBrOS')).toBeVisible();
  await expectAccessible(page, 'carnet en Free');
});

test('Free: aumentos programados y apto físico muestran el cartel del plan', async ({ page }) => {
  const owner = await createOwnerWithGym('Gratis Apto', { plan: 'free' });
  const member = await rpc<{ gym_member_id: string }>(owner.client, 'create_gym_member', {
    p_gym_id: owner.gymId,
    p_display_name: 'Socio Apto',
    p_phone_encrypted: 'v1:k:n:c:t',
    p_phone_hmac: randomBytes(32).toString('hex'),
    p_phone_hint: '1234',
  });
  await signInApp(page, owner, `/panel/${owner.slug}`);

  await page.goto(`${APP}/panel/${owner.slug}/planes`);
  const increase = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Aumento programado' }) });
  await expect(increase.getByText('Disponible en el plan Estándar.')).toBeVisible();
  await expect(increase.getByRole('link', { name: 'Ver planes' })).toBeVisible();
  await expectAccessible(page, 'planes en Free');

  await page.goto(`${APP}/panel/${owner.slug}/socios/${member.gym_member_id}`);
  await expect(page.getByText('Disponible en el plan Estándar.')).toBeVisible();
  await expectAccessible(page, 'ficha del socio en Free');
});
