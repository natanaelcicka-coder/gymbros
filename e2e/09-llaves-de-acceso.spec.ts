// Llaves de acceso (passkeys): reemplazan a la contraseña, nunca al segundo factor (la sesión queda en aal1).
// Corren con el autenticador virtual de Chromium y piden [auth.passkey] activo en supabase/config.toml.
import { expect, test, type Page } from '@playwright/test';
import {
  accessToken,
  ADMIN,
  APP,
  createAccount,
  createOwnerWithGym,
  createSuperadmin,
  expectAccessible,
  signInApp,
  totpCode,
  virtualAuthenticator,
} from './ayuda';

// Auth solo acepta los orígenes de [auth.webauthn] rp_origins: con los puertos corridos la ceremonia falla siempre.
test.skip(
  APP !== 'http://localhost:3000' || ADMIN !== 'http://localhost:3001',
  'Las llaves de acceso se prueban solo en los puertos 3000 y 3001 (rp_origins de supabase/config.toml).',
);

const passkeyButton = (page: Page) => page.getByRole('button', { name: 'Entrar con llave de acceso' });

/** Agrega una llave desde /perfil y espera verla listada. Sin nombre queda como "Llave de acceso". */
async function addPasskey(page: Page, name = '') {
  await page.goto(`${APP}/perfil`);
  await page.getByLabel('Nombre de la llave').fill(name);
  await page.getByRole('button', { name: 'Agregar llave de acceso' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Llave de acceso agregada.' })).toBeVisible();
  await expect(page.getByRole('button', { name: `Quitar llave ${name || 'Llave de acceso'}` })).toBeVisible();
}

async function signOut(page: Page) {
  await page.goto(`${APP}/perfil`);
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/login');
}

/** Entra desde /login con la llave del autenticador virtual y devuelve a qué ruta lo llevó la app. */
async function signInWithPasskey(page: Page) {
  await passkeyButton(page).click();
  await page.waitForURL((url) => url.pathname !== '/login');
  // Igual que en signInApp: la URL puede pasar por el destino antes de que el servidor la mande al MFA.
  await page.waitForLoadState('networkidle');
  return new URL(page.url()).pathname;
}

test('socio sin segundo factor: agrega una llave, recibe el aviso, entra con ella y al quitarla deja de servir', async ({
  page,
}) => {
  const member = await createAccount('Socia Llave', { mfa: false });
  await virtualAuthenticator(page);
  await signInApp(page, member);

  await addPasskey(page, 'Mi compu');
  await expectAccessible(page, 'perfil con una llave de acceso');

  // El aviso lo encola la base cuando Auth guarda la llave (trigger sobre auth.webauthn_credentials).
  await page.goto(`${APP}/avisos`);
  await expect(page.getByRole('main').getByText('Se agregó una llave de acceso a tu cuenta')).toBeVisible();

  await signOut(page);
  await expect(passkeyButton(page)).toBeVisible();
  await expectAccessible(page, 'login con llave de acceso');
  expect(await signInWithPasskey(page)).toBe('/inicio');

  await page.goto(`${APP}/perfil`);
  // Quitar confirma con un diálogo del navegador, que Playwright descarta si nadie lo acepta.
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Quitar llave Mi compu' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Llave de acceso quitada.' })).toBeVisible();
  await expect(page.getByText('Todavía no tenés llaves de acceso.')).toBeVisible();

  // El autenticador todavía la tiene guardada, pero Auth ya no la reconoce: no hay sesión.
  await signOut(page);
  await passkeyButton(page).click();
  await expect(page.getByRole('alert').filter({ hasText: 'llave de acceso' })).toBeVisible();
  await page.goto(`${APP}/perfil`);
  await page.waitForURL((url) => url.pathname === '/login');
});

test('con verificación en dos pasos la llave no alcanza: el panel pide el código y no deja agregar otra', async ({
  page,
}) => {
  const owner = await createOwnerWithGym('Llave MFA');
  await virtualAuthenticator(page);
  // Contraseña + código: Auth exige aal2 para agregar una llave si la cuenta tiene segundo factor.
  await signInApp(page, owner);
  await addPasskey(page);

  await signOut(page);
  expect(await signInWithPasskey(page)).toBe('/seguridad/mfa');
  // La sesión con llave es aal1: pedir el panel de frente también cae en el código.
  await page.goto(`${APP}/panel/${owner.slug}`);
  await page.waitForURL((url) => url.pathname === '/seguridad/mfa');

  await page.goto(`${APP}/perfil`);
  await page.getByRole('button', { name: 'Agregar llave de acceso' }).click();
  await expect(page.getByRole('link', { name: 'Ingresar el código' })).toBeVisible();
});

test('Admin: el superadmin entra con la llave que agregó en la App y recién pasa con el código', async ({ page }) => {
  const staff = await createSuperadmin();
  await virtualAuthenticator(page);
  // No es staff de un gimnasio: la App no le pide el código sola, y sin aal2 Auth no lo deja agregar la llave.
  await signInApp(page, staff, '/seguridad/mfa?next=/perfil');
  await addPasskey(page);

  // App y Admin comparten "localhost" y por eso las cookies: se borran para llegar a la Admin sin sesión.
  await page.context().clearCookies();
  await page.context().setExtraHTTPHeaders({ 'cf-access-jwt-assertion': await accessToken() });
  await page.goto(`${ADMIN}/login`);
  await expect(passkeyButton(page)).toBeVisible();
  await expectAccessible(page, 'admin: login con llave de acceso');
  await passkeyButton(page).click();

  // La llave deja la sesión en aal1: el proxy manda de /gimnasios al pedido del código.
  await page.waitForURL(`${ADMIN}/mfa`);
  await page.locator('input[name=code]').fill(await totpCode(staff.secret!));
  await page.locator('input[name=code]').press('Enter');
  await page.waitForURL((url) => url.pathname !== '/mfa' && url.pathname !== '/login');
  await page.goto(`${ADMIN}/gimnasios`);
  await expect(page.getByRole('navigation', { name: 'Secciones' })).not.toHaveCount(0);
});
