// La landing tiene que hidratar: con el CSP de nonce, una página prerenderizada queda sin scripts
// y el menú del celular no abre (los formularios igual andan sin JS, por eso no lo veía otra prueba).
import { expect, test } from '@playwright/test';
import { APP, createAccount, signInApp } from './ayuda';

test('el menú del celular de la landing abre y cierra', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(APP);
  const panel = page.locator('#menu-celular');
  await expect(panel).toBeHidden();
  await page.getByRole('button', { name: 'Abrir el menú' }).click();
  await expect(panel).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar el menú' }).click();
  await expect(panel).toBeHidden();
});

// P2-19: una dirección que no existe responde 404 con la pantalla en español (sin sesión, el proxy manda al login).
test('una página que no existe muestra el 404 en español', async ({ page }) => {
  await signInApp(page, await createAccount('Perdida E2E', { mfa: false }));
  const response = await page.goto(`${APP}/no-existe-${Date.now()}`);
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'No encontramos esa página' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Volver al inicio' })).toBeVisible();
});
