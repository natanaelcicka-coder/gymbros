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

// P1: lo incluido sale de los planes y "Próximamente" va sin fechas.
test('precios: Max muestra "Próximamente" y Free no incluye importar socios', async ({ page }) => {
  await page.goto(`${APP}/#precios`);
  const card = (name: string) =>
    page.locator('#precios li').filter({ has: page.getByRole('heading', { name, exact: true }) });
  await page.setViewportSize({ width: 1024, height: 768 });
  const create = page.locator('#precios').getByRole('link', { name: 'Crear mi gimnasio gratis' });
  await expect(create).toHaveCount(4);
  for (const link of await create.all()) {
    await expect(link).toHaveAttribute('href', '/empezar');
    await expect
      .poll(() =>
        link.evaluate((el) => el.getBoundingClientRect().right <= el.closest('li')!.getBoundingClientRect().right),
      )
      .toBe(true);
  }
  await expect(card('Max').getByText('Próximamente')).toBeVisible();
  await expect(card('Free')).toBeVisible();
  await expect(card('Free').getByText('Importar socios', { exact: false })).toHaveCount(0);
  await expect(card('Estándar').getByText('Importar socios desde una planilla')).toBeVisible();
});

// P2-19: una dirección que no existe responde 404 con la pantalla en español (sin sesión, el proxy manda al login).
test('una página que no existe muestra el 404 en español', async ({ page }) => {
  await signInApp(page, await createAccount('Perdida E2E', { mfa: false }));
  const response = await page.goto(`${APP}/no-existe-${Date.now()}`);
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'No encontramos esa página' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Volver al inicio' })).toBeVisible();
});
