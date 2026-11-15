// T51 flujo 5: la Admin detrás de Cloudflare Access (falso, con firma real), lista de gimnasios y suspensión.
import { randomBytes } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  accessToken,
  ADMIN,
  createOwnerWithGym,
  createSuperadmin,
  expectAccessible,
  rpc,
  totpCode,
  unique,
  type Account,
} from './ayuda';

/** Contraseña y segundo factor en la pantalla de login de la Admin. */
async function enterAdmin(page: Page, staff: Pick<Account, 'email' | 'password' | 'secret'>) {
  await page.goto(`${ADMIN}/login`);
  await page.locator('input[name=email]').fill(staff.email);
  await page.locator('input[name=password]').fill(staff.password);
  await page.locator('input[name=password]').press('Enter');
  await page.waitForURL(`${ADMIN}/mfa`);
  await page.locator('input[name=code]').fill(await totpCode(staff.secret!));
  await page.locator('input[name=code]').press('Enter');
  await page.waitForURL((url) => url.pathname !== '/mfa' && url.pathname !== '/login');
}

/** Entra a la Admin detrás del Access falso: contraseña y segundo factor. */
async function signInAdmin(browser: Browser, staff: Account) {
  const context = await browser.newContext({ extraHTTPHeaders: { 'cf-access-jwt-assertion': await accessToken() } });
  const page = await context.newPage();
  await enterAdmin(page, staff);
  return { context, page };
}

test('sin el token de Cloudflare Access la Admin no existe', async ({ request }) => {
  expect((await request.get(`${ADMIN}/login`)).status()).toBe(404);
  const forged = await request.get(`${ADMIN}/login`, {
    headers: { 'cf-access-jwt-assertion': 'eyJhbGciOiJub25lIn0.e30.' },
  });
  expect(forged.status()).toBe(404);
});

test('superadmin busca un gimnasio y lo suspende', async ({ browser }) => {
  const staff = await createSuperadmin();
  const target = await createOwnerWithGym('Suspendible');
  const { context, page } = await signInAdmin(browser, staff);

  // El @usuario se busca tal como se muestra, y la fila trae el dueño.
  await page.goto(`${ADMIN}/gimnasios?q=@${target.slug}`);
  await expect(page.getByRole('table').getByText(target.email)).toBeVisible();
  await expectAccessible(page, 'admin: gimnasios');
  await page.getByRole('link', { name: 'Gym Suspendible' }).click();
  await page.waitForURL(/\/gimnasios\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('list', { name: 'Personas del equipo' })).toContainText(target.email);
  await expect(page.getByRole('list', { name: 'Personas del equipo' })).toContainText('Dueño');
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

// P1-05, P1-06, P2-10 y P2-19: /planes abre, dos cobros parciales seguidos bajan el saldo las dos veces,
// la ficha muestra cuántos socios tiene el gimnasio (solo conteos), el 404 está en español y "Salir" cierra la sesión.
test('superadmin: planes, socios del gimnasio, dos cobros parciales y salir', async ({ browser }) => {
  const staff = await createSuperadmin();
  const target = await createOwnerWithGym(unique('Parcial'));
  for (const name of ['Socia Uno', 'Socio Dos'])
    await rpc(target.client, 'create_gym_member', {
      p_gym_id: target.gymId,
      p_display_name: name,
      p_phone_encrypted: 'v1:k:n:c:t',
      p_phone_hmac: randomBytes(32).toString('hex'),
      p_phone_hint: '1234',
    });
  // La factura se emite por RPC con la sesión aal2 del superadmin: lo que se prueba acá es el cobro.
  await rpc(staff.client, 'admin_issue_saas_invoice', {
    p_gym_id: target.gymId,
    p_period_start: '2026-10-01',
    p_period_end: '2026-10-31',
    p_due_date: '2026-10-10',
    p_amount: 10000,
  });
  const { context, page } = await signInAdmin(browser, staff);

  await page.goto(`${ADMIN}/planes`);
  await expect(page.getByRole('heading', { name: 'Planes SaaS' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar plan' }).first()).toBeVisible();
  await expectAccessible(page, 'admin: planes');

  await page.goto(`${ADMIN}/gimnasios/${target.gymId}`);
  await expect(page.locator('dt:text-is("Fichas activas") + dd')).toHaveText('2');
  // Los nombres de los socios no llegan a la Admin.
  await expect(page.getByText('Socia Uno')).toHaveCount(0);

  await page.goto(`${ADMIN}/facturacion`);
  const row = page.locator('tr', { has: page.locator(`a[href="/gimnasios/${target.gymId}"]`) });
  const balance = row.locator('td').nth(5);
  await expect(balance).toHaveText(/10\.000/);
  for (const [amount, left] of [
    ['4000', /6\.000/],
    ['3000', /3\.000/],
  ] as const) {
    await row.locator('input[name=monto]').fill(amount);
    await row.getByRole('button', { name: 'Cobrar' }).click();
    await expect(balance).toHaveText(left);
  }
  await expect(row.locator('td').nth(6)).toHaveText('Parcial');

  const missing = await page.goto(`${ADMIN}/no-existe`);
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'No encontramos esa página' })).toBeVisible();

  await page.goto(`${ADMIN}/gimnasios`);
  await page.getByRole('button', { name: 'Salir' }).click();
  await page.waitForURL(`${ADMIN}/login`);
  // Sin sesión la Admin ya no muestra nada.
  await page.goto(`${ADMIN}/gimnasios`);
  await expect(page.getByRole('navigation', { name: 'Secciones' })).toHaveCount(0);
  await context.close();
});

// /configuracion: quien entra solo por la Admin (sin perfil en la App) maneja su cuenta ahí. Acá, la contraseña.
test('superadmin sin perfil en la App cambia su contraseña en Configuración y entra con la nueva', async ({
  browser,
}) => {
  // Usa tres códigos seguidos (entrar, cambiar la contraseña, volver a entrar) y cada uno nuevo puede tardar 30 s.
  test.setTimeout(240_000);
  const staff = await createSuperadmin({ profile: false });
  const { context, page } = await signInAdmin(browser, staff);

  await page.goto(`${ADMIN}/configuracion`);
  await expect(page.getByRole('heading', { name: 'Configuración', exact: true })).toBeVisible();
  await expect(page.getByText(staff.email)).toBeVisible();
  await expectAccessible(page, 'admin: configuración');

  const password = randomBytes(12).toString('base64url');
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Cambiar contraseña' }) });
  await form.getByLabel('Contraseña nueva').fill(password);
  await form.getByLabel('Repetí la contraseña').fill(password);
  await form.locator('input[name=codigo]').fill(await totpCode(staff.secret!));
  await form.getByRole('button', { name: 'Cambiar contraseña' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Contraseña cambiada.' })).toBeVisible();

  await page.getByRole('button', { name: 'Salir' }).click();
  await page.waitForURL(`${ADMIN}/login`);
  await enterAdmin(page, { ...staff, password });
  await page.goto(`${ADMIN}/configuracion`);
  await expect(page.getByRole('heading', { name: 'Configuración', exact: true })).toBeVisible();

  // En el celular la pantalla no se desborda.
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await expectAccessible(page, 'admin: configuración en 375 px');
// /modelo-3d: la vista previa de "Mi progreso" con datos de ejemplo. Mover una medida cambia el IMC sin guardar nada;
// los ajustes de forma se mueven y vuelven a normal sin tocar los números.
test('superadmin prueba el modelo 3D con datos de ejemplo', async ({ browser }) => {
  const staff = await createSuperadmin();
  const { context, page } = await signInAdmin(browser, staff);

  await page.goto(`${ADMIN}/modelo-3d`);
  await expect(page.getByRole('heading', { name: 'Modelo 3D' })).toBeVisible();
  await expect(page.getByText('La Admin no lee las medidas de ningún socio')).toBeVisible();
  // Los campos son controlados: se espera a que la pantalla esté viva antes de escribir.
  await page.waitForLoadState('networkidle');

  // Figura femenina de ejemplo: 162 cm y 60 kg.
  const bmi = page.locator('dt', { hasText: 'IMC' }).locator('xpath=following-sibling::dd[1]');
  await expect(bmi).toHaveText('22,9');
  await page.getByRole('textbox', { name: 'Peso' }).fill('80');
  await expect(bmi).toHaveText('30,5');

  const fat = page.getByRole('slider', { name: 'Grasa de abdomen', exact: true });
  const normal = page.getByRole('button', { name: 'Volver a normal' });
  await expect(normal).toBeDisabled();
  await fat.press('ArrowRight');
  await expect(fat).toHaveAttribute('aria-valuetext', 'Más');
  await expect(bmi).toHaveText('30,5');
  await normal.click();
  await expect(fat).toHaveAttribute('aria-valuetext', 'Normal');
  await expect(normal).toBeDisabled();
  await fat.press('ArrowLeft');
  await expect(fat).toHaveAttribute('aria-valuetext', 'Menos');
  // "Más partes": con la figura femenina está el busto; moverlo no cambia los números.
  const bust = page.getByRole('slider', { name: 'Tamaño del busto', exact: true });
  await bust.press('ArrowRight');
  await expect(bust).toHaveAttribute('aria-valuetext', 'Más');
  await expect(bmi).toHaveText('30,5');
  await expectAccessible(page, 'admin: modelo 3D');

  await page.getByRole('button', { name: 'Volver a los valores de ejemplo' }).click();
  await expect(bmi).toHaveText('22,9');
  await expect(fat).toHaveAttribute('aria-valuetext', 'Normal');
  await expect(bust).toHaveAttribute('aria-valuetext', 'Normal');

  // Cambiar de figura también arranca de cero: la de ejemplo no lleva ajustes de forma.
  await fat.press('ArrowRight');
  await page.getByRole('button', { name: 'Masculino' }).click();
  await expect(fat).toHaveValue('0');
  await expect(normal).toBeDisabled();
  // La figura masculina no tiene busto: el control se va y quedan glúteos, cadera y pantorrillas.
  await expect(bust).toHaveCount(0);
  await expect(page.getByRole('slider', { name: 'Tamaño de los glúteos', exact: true })).toHaveValue('0');
  await context.close();
});

// /estado: semáforo y los cinco chequeos se ven aunque Sentry o la app no estén conectados; usable en 375 px.
test('superadmin ve el estado del sistema', async ({ browser }) => {
  const staff = await createSuperadmin();
  const { context, page } = await signInAdmin(browser, staff);

  // Inicio: las cuatro tarjetas de crecimiento (con gráfico, o con el aviso de que todavía no hay datos).
  await page.goto(`${ADMIN}/`);
  const growth = page.getByRole('region', { name: 'Crecimiento' });
  await expect(growth.locator('section')).toHaveCount(4);
  await expect(growth.getByRole('alert')).toHaveCount(0);
  await expectAccessible(page, 'admin: inicio con crecimiento');

  await page.goto(`${ADMIN}/estado`);
  await expect(page.getByRole('heading', { name: 'Estado', exact: true })).toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: /Todo funcionando|Hay algo para mirar|Algo no anda/ }),
  ).toBeVisible();
  const checks = page.getByRole('region', { name: 'Chequeos' }).getByRole('listitem');
  await expect(checks).toHaveCount(5);
  await expect(checks.filter({ hasText: 'Base de datos' })).toContainText('OK');
  await expectAccessible(page, 'admin: estado');
  await page.screenshot({ path: test.info().outputPath('estado-1280.png'), fullPage: true });

  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: test.info().outputPath('estado-375.png'), fullPage: true });
  await context.close();
});
