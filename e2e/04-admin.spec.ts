// T51 flujo 5: la Admin detrás de Cloudflare Access (falso, con firma real), lista de gimnasios y suspensión.
import { expect, test } from '@playwright/test';
import { ADMIN, createAccount, createOwnerWithGym, expectAccessible, rpc, service, totpCode } from './ayuda';

const accessToken = () => fetch('http://127.0.0.1:3999/token').then((r) => r.text());

test('sin el token de Cloudflare Access la Admin no existe', async ({ request }) => {
  expect((await request.get(`${ADMIN}/login`)).status()).toBe(404);
  const forged = await request.get(`${ADMIN}/login`, {
    headers: { 'cf-access-jwt-assertion': 'eyJhbGciOiJub25lIn0.e30.' },
  });
  expect(forged.status()).toBe(404);
});

test('superadmin busca un gimnasio y lo suspende', async ({ browser }) => {
  const staff = await createAccount('Admin E2E');
  const { error } = await service().from('platform_staff').insert({ user_id: staff.userId, role: 'superadmin' });
  if (error) throw error;
  const target = await createOwnerWithGym('Suspendible');

  const context = await browser.newContext({ extraHTTPHeaders: { 'cf-access-jwt-assertion': await accessToken() } });
  const page = await context.newPage();

  await page.goto(`${ADMIN}/login`);
  await page.locator('input[name=email]').fill(staff.email);
  await page.locator('input[name=password]').fill(staff.password);
  await page.locator('input[name=password]').press('Enter');
  await page.waitForURL(`${ADMIN}/mfa`);
  await page.locator('input[name=code]').fill(await totpCode(staff.secret!));
  await page.locator('input[name=code]').press('Enter');
  await page.waitForURL((url) => url.pathname !== '/mfa' && url.pathname !== '/login');

  await page.goto(`${ADMIN}/gimnasios?q=${target.slug}`);
  await expectAccessible(page, 'admin: gimnasios');
  await page.getByRole('link', { name: 'Gym Suspendible' }).click();
  await page.waitForURL(/\/gimnasios\/[0-9a-f-]{36}$/);
  await expectAccessible(page, 'admin: ficha del gimnasio');

  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Cambiar estado' }) });
  await form.locator('select[name=estado]').selectOption('suspended');
  await form.locator('textarea[name=motivo]').fill('Prueba E2E de suspensión');
  await form.locator('input[name=codigo]').fill(await totpCode(staff.secret!));
  await form.getByRole('button', { name: 'Cambiar estado' }).click();
  await expect(form.locator('.text-success')).toBeVisible();

  // El gimnasio quedó de solo lectura para su dueño.
  const access = await rpc<{ writable: boolean }>(target.client, 'my_gym_access', { p_gym_id: target.gymId });
  expect(access.writable).toBe(false);
  await context.close();
});
