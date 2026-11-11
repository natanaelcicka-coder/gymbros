// P1-02: una cuenta con TOTP verificado recupera la contraseña. El link deja la sesión en aal1 y Auth
// pide aal2 para cambiarla: se pasa por /seguridad/mfa?next=/auth/reset y recién ahí se guarda.
import { expect, test } from '@playwright/test';
import { APP, createAccount, linkFromMail, signInApp, totpCode, unique, userClient } from './ayuda';

test('recuperar la contraseña con el segundo factor activo', async ({ page, browser }) => {
  const account = await createAccount('Recupera E2E');
  const newPassword = unique('clave-nueva');

  await page.goto(`${APP}/forgot-password`);
  await page.getByLabel('Email').fill(account.email);
  await page.getByRole('button', { name: 'Mandame el link' }).click();
  await expect(page.getByRole('status')).toBeVisible();

  await page.goto(await linkFromMail(account.email, '/auth/confirm'));
  await page.waitForURL((url) => url.pathname === '/seguridad/mfa' && url.searchParams.get('next') === '/auth/reset');
  await page.getByLabel('Código de 6 números').fill(await totpCode(account.secret!));
  await page.getByRole('button', { name: 'Verificar' }).click();

  await page.waitForURL(`${APP}/auth/reset`);
  await page.getByLabel('Contraseña nueva').fill(newPassword);
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/auth/') && url.pathname !== '/seguridad/mfa');

  // La vieja ya no sirve y con la nueva se entra por la pantalla, en un navegador limpio.
  const old = await userClient().auth.signInWithPassword({ email: account.email, password: account.password });
  expect(old.error).not.toBeNull();
  const context = await browser.newContext();
  const fresh = await context.newPage();
  await signInApp(fresh, { ...account, password: newPassword });
  expect(new URL(fresh.url()).pathname).not.toBe('/login');
  await context.close();
});
