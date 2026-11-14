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
  randomUUID,
  service,
  signInApp,
  totpCode,
  userClient,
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

test('Admin: confirma un cambio con la llave en vez del código y sigue con la sesión de dos pasos', async ({
  page,
}) => {
  // Dos códigos seguidos (entrar y agregar la llave), cada uno nuevo puede tardar 30 s.
  test.setTimeout(180_000);
  const staff = await createSuperadmin({ profile: false });
  await virtualAuthenticator(page);
  await page.context().setExtraHTTPHeaders({ 'cf-access-jwt-assertion': await accessToken() });
  await page.goto(`${ADMIN}/login`);
  await page.locator('input[name=email]').fill(staff.email);
  await page.locator('input[name=password]').fill(staff.password);
  await page.locator('input[name=password]').press('Enter');
  await page.waitForURL(`${ADMIN}/mfa`);
  await page.locator('input[name=code]').fill(await totpCode(staff.secret!));
  await page.locator('input[name=code]').press('Enter');
  await page.waitForURL((url) => url.pathname !== '/mfa' && url.pathname !== '/login');

  await page.goto(`${ADMIN}/configuracion`);
  const addForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Agregar llave de acceso' }) });
  await addForm.locator('input[name=codigo]').fill(await totpCode(staff.secret!));
  await addForm.getByRole('button', { name: 'Agregar llave de acceso' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Llave de acceso agregada.' })).toBeVisible();

  // Cambiar la contraseña sin escribir el código: la llave firma y el formulario sale solo.
  const passwordForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Cambiar contraseña' }) });
  const confirmWithPasskey = passwordForm.getByRole('button', { name: 'O confirmá con tu llave de acceso' });
  await expectAccessible(page, 'admin: confirmar con llave de acceso');
  const password = `Nueva-${randomUUID()}`.slice(0, 30);
  await passwordForm.locator('input[name=password]').fill(password);
  await passwordForm.locator('input[name=confirm]').fill(password);
  await confirmWithPasskey.click();
  await expect(passwordForm.getByRole('status').filter({ hasText: 'Contraseña cambiada.' })).toBeVisible();
  await expect(passwordForm.locator('input[name=codigo]')).toBeEnabled();

  // La llave confirmó sin pisar la sesión: sigue en aal2, la Admin no vuelve a pedir el código.
  await page.goto(`${ADMIN}/gimnasios`);
  await expect(page).toHaveURL(`${ADMIN}/gimnasios`);
  await expect(page.getByRole('navigation', { name: 'Secciones' })).not.toHaveCount(0);

  // La contraseña nueva es la que vale.
  const fresh = userClient();
  const { error } = await fresh.auth.signInWithPassword({ email: staff.email, password });
  expect(error).toBeNull();
});

test('Admin: un superadmin sin perfil en la App agrega la llave en Configuración con su código, entra con ella y recién pasa con el código', async ({
  page,
}) => {
  // Usa tres códigos seguidos (entrar, agregar la llave, volver a entrar) y cada uno nuevo puede tardar 30 s.
  test.setTimeout(240_000);
  // El caso real del dueño: entra solo por la Admin y su cuenta no tiene perfil en la App.
  const staff = await createSuperadmin({ profile: false });
  const enterCode = async () => {
    await page.waitForURL(`${ADMIN}/mfa`);
    await page.locator('input[name=code]').fill(await totpCode(staff.secret!));
    await page.locator('input[name=code]').press('Enter');
    await page.waitForURL((url) => url.pathname !== '/mfa' && url.pathname !== '/login');
  };
  await virtualAuthenticator(page);
  await page.context().setExtraHTTPHeaders({ 'cf-access-jwt-assertion': await accessToken() });
  await page.goto(`${ADMIN}/login`);
  await page.locator('input[name=email]').fill(staff.email);
  await page.locator('input[name=password]').fill(staff.password);
  await page.locator('input[name=password]').press('Enter');
  await enterCode();

  await page.goto(`${ADMIN}/configuracion`);
  await expect(page.getByText('Todavía no tenés llaves de acceso.')).toBeVisible();
  await expectAccessible(page, 'admin: configuración sin llaves');
  // Agregar una llave pide un código nuevo aunque la sesión ya sea aal2. El formulario de la contraseña tiene su propio código.
  const addForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Agregar llave de acceso' }) });
  await addForm.locator('input[name=codigo]').fill(await totpCode(staff.secret!));
  await addForm.getByRole('button', { name: 'Agregar llave de acceso' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Llave de acceso agregada.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quitar llave Llave de acceso' })).toBeVisible();
  await expectAccessible(page, 'admin: configuración con una llave');

  // El aviso lo encola la base (trigger sobre auth.webauthn_credentials) también para una cuenta sin perfil.
  // Sin perfil no puede abrir /avisos de la App: lo que le llega es el email.
  const notices = await service()
    .from('notifications')
    .select('id')
    .eq('user_id', staff.userId)
    .eq('template', 'passkey_added.v1');
  expect(notices.data, notices.error?.message).toHaveLength(1);
  const deliveries = await service()
    .from('notification_deliveries')
    .select('channel')
    .eq('user_id', staff.userId)
    .eq('template', 'passkey_added.v1');
  expect(deliveries.data?.map((row) => row.channel).sort(), deliveries.error?.message).toEqual(['email', 'push']);

  await page.getByRole('button', { name: 'Salir' }).click();
  await page.waitForURL(`${ADMIN}/login`);
  await expect(passkeyButton(page)).toBeVisible();
  await expectAccessible(page, 'admin: login con llave de acceso');
  await passkeyButton(page).click();

  // La llave deja la sesión en aal1: el proxy manda de /gimnasios al pedido del código.
  await enterCode();
  await page.goto(`${ADMIN}/gimnasios`);
  await expect(page.getByRole('navigation', { name: 'Secciones' })).not.toHaveCount(0);

  // Quitarla no pide código; confirma con un diálogo del navegador.
  await page.goto(`${ADMIN}/configuracion`);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Quitar llave Llave de acceso' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Llave de acceso quitada.' })).toBeVisible();
  await expect(page.getByText('Todavía no tenés llaves de acceso.')).toBeVisible();
});
