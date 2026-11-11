// La landing tiene que hidratar: con el CSP de nonce, una página prerenderizada queda sin scripts
// y el menú del celular no abre (los formularios igual andan sin JS, por eso no lo veía otra prueba).
import { expect, test } from '@playwright/test';
import { APP } from './ayuda';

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
