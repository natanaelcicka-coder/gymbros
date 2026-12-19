// Fase 2: la Admin crea un código, el dueño lo usa al crear el gimnasio y ve el aviso de prueba,
// elige su plan desde Plan GymBrOS, y un gimnasio pasado del límite queda en solo lectura.
import { randomBytes } from 'node:crypto';
import { expect, test, type Browser } from '@playwright/test';
import {
  ADMIN,
  APP,
  createAccount,
  createOwnerWithGym,
  expectAccessible,
  rpc,
  service,
  signInApp,
  totpCode,
  unique,
  type Account,
} from './ayuda';

const accessToken = () => fetch('http://127.0.0.1:3999/token').then((r) => r.text());

// Igual que en 04-admin: el superadmin no tiene pantalla de alta.
async function createSuperadmin() {
  const staff = await createAccount('Admin E2E');
  const { error } = await service().from('platform_staff').insert({ user_id: staff.userId, role: 'superadmin' });
  if (error) throw error;
  return staff;
}

async function signInAdmin(browser: Browser, staff: Account) {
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
  return { context, page };
}

/** Hoy en la zona del gimnasio, "AAAA-MM-DD", corrido `days` días. */
function gymDay(days = 0) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(
    new Date(Date.now() + days * 864e5),
  );
}

/** Gimnasio Free con 11 socios activos (uno más que el límite) y el exceso marcado desde `since`. */
async function gymOverLimit(name: string, since: string) {
  const owner = await createOwnerWithGym(name, { plan: 'free' });
  // El plan Free no deja pasar de 10: se cargan con Estándar y después se vuelve a Free con la secret key.
  await rpc(owner.client, 'choose_saas_plan', { p_gym_id: owner.gymId, p_plan_code: 'estandar' });
  for (let i = 1; i <= 11; i++) {
    const member = await rpc<{ gym_member_id: string }>(owner.client, 'create_gym_member', {
      p_gym_id: owner.gymId,
      p_display_name: `Socio ${i}`,
      p_phone_encrypted: 'v1:k:n:c:t',
      p_phone_hmac: randomBytes(32).toString('hex'),
      p_phone_hint: '1234',
    });
    await rpc(owner.client, 'create_membership', {
      p_gym_id: owner.gymId,
      p_gym_member_id: member.gym_member_id,
      p_plan_id: owner.planId,
      p_start_date: gymDay(),
    });
  }
  const { error } = await service()
    .from('gym_saas_subscriptions')
    .update({ plan_code: 'free', over_limit_since: since })
    .eq('gym_id', owner.gymId);
  if (error) throw error;
  return owner;
}

test('código de la Admin → gimnasio en prueba → elige plan', async ({ browser }) => {
  const staff = await createSuperadmin();
  const code = unique('E2E').toUpperCase();
  const admin = await signInAdmin(browser, staff);

  await admin.page.goto(`${ADMIN}/promociones`);
  await expect(admin.page.getByRole('heading', { name: 'Promociones' })).toBeVisible();
  await expectAccessible(admin.page, 'admin: promociones');
  await admin.page.getByLabel('Código', { exact: true }).fill(code);
  await admin.page.locator('select[name=planCode]').selectOption('max');
  // 5 días: el aviso de prueba aparece cuando faltan 7 o menos.
  await admin.page.locator('input[name=freeDays]').fill('5');
  await admin.page.locator('input[name=maxRedemptions]').fill('3');
  await admin.page.getByRole('button', { name: 'Crear código' }).click();
  await expect(admin.page.getByText(`Código ${code} creado.`)).toBeVisible();
  const row = admin.page.locator('tr', { hasText: code });
  await expect(row).toContainText('5 días gratis del plan Max');
  await expect(row).toContainText('0 de 3');
  await expect(row).toContainText('Activo');

  // Repetido: el error no borra lo cargado (React vacía el formulario al terminar la acción).
  await admin.page.getByLabel('Código', { exact: true }).fill(code);
  await admin.page.locator('select[name=kind]').selectOption('percent_off');
  await admin.page.locator('input[name=percentOff]').fill('15');
  await admin.page.locator('input[name=discountMonths]').fill('2');
  await admin.page.getByRole('button', { name: 'Crear código' }).click();
  await expect(admin.page.getByText('Ya existe un código con ese nombre.')).toBeVisible();
  await expect(admin.page.getByLabel('Código', { exact: true })).toHaveValue(code);
  await expect(admin.page.locator('select[name=kind]')).toHaveValue('percent_off');
  await expect(admin.page.locator('input[name=percentOff]')).toHaveValue('15');

  // El dueño llega con el código en el link y crea el gimnasio.
  const owner = await createAccount('Dueña Promo');
  // axe necesita un contexto propio, no browser.newPage().
  const ownerContext = await browser.newContext();
  const page = await ownerContext.newPage();
  await signInApp(page, owner, `/panel/nuevo?codigo=${code}`);
  await page.waitForURL(/\/panel\/nuevo/);
  await expect(page.getByLabel(/Código de promoción/)).toHaveValue(code);
  await expectAccessible(page, 'crear gimnasio con código');
  const slug = unique('promo');
  // Nombre único: /altas lista también los gimnasios de corridas anteriores.
  const gymName = unique('Gimnasio Promo');
  await page.getByLabel('Nombre del gimnasio').fill(gymName);
  await page.getByLabel('Dirección en la app').fill(slug);
  await page.getByLabel('Primera sucursal').fill('Central');
  await page.getByRole('button', { name: 'Crear gimnasio' }).click();
  await page.waitForURL(`${APP}/panel/${slug}`);
  await expect(page.getByRole('status').filter({ hasText: 'Tu prueba del plan Max termina el' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Elegí tu plan' })).toBeVisible();
  await expectAccessible(page, 'panel con aviso de prueba');

  // Elige Estándar desde Plan GymBrOS: efecto inmediato y el aviso se va.
  await page.getByRole('link', { name: 'Elegí tu plan' }).click();
  await page.waitForURL(`${APP}/panel/${slug}/plan-gymbros`);
  await expect(page.getByText(/Prueba hasta el/)).toBeVisible();
  await expectAccessible(page, 'plan gymbros en prueba');
  const estandar = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Estándar' }) });
  await estandar.getByRole('button', { name: 'Elegir este plan' }).click();
  await expect(estandar).toContainText(/¿Pasás al plan Estándar por \$\s?50\.000.*por mes\? El equipo de GymBrOS/);
  await estandar.getByRole('button', { name: 'Sí, cambiar' }).click();
  // El formulario desaparece con el cambio: el foco va al aviso, no se pierde en la página.
  await expect(page.getByRole('status').filter({ hasText: 'Listo: ya estás en el plan Estándar.' })).toBeFocused();
  await expect(estandar).toContainText('Tu plan');
  await expect(page.getByRole('status').filter({ hasText: 'Tu prueba del plan' })).toHaveCount(0);

  // El mismo código no se usa dos veces en el mismo gimnasio.
  await page.getByLabel('Código', { exact: true }).fill(code);
  await page.getByRole('button', { name: 'Usar el código' }).click();
  await expect(page.locator('#promo-code-error')).toHaveText('Ya usaste ese código en este gimnasio.');
  await expect(page.getByLabel('Código', { exact: true })).toHaveValue(code);
  await expectAccessible(page, 'plan gymbros elegido');

  // En la Admin el código figura usado por ese gimnasio.
  await admin.page.reload();
  await expect(admin.page.locator('tr', { hasText: code })).toContainText('1 de 3');
  await admin.page.getByRole('link', { name: code }).click();
  await admin.page.waitForURL(/\/promociones\/[0-9a-f-]{36}$/);
  await expect(admin.page.getByRole('link', { name: gymName })).toBeVisible();
  await expectAccessible(admin.page, 'admin: detalle del código');

  await admin.page.goto(`${ADMIN}/altas`);
  await expect(admin.page.getByRole('link', { name: gymName })).toBeVisible();
  await expectAccessible(admin.page, 'admin: altas');
  await ownerContext.close();
  await admin.context.close();
});

test('pasado del límite: aviso de 7 días y después solo lectura', async ({ page }) => {
  const grace = await gymOverLimit(unique('Aviso'), gymDay());
  await signInApp(page, grace, `/panel/${grace.slug}`);
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: /Tenés 11 socios activos y el plan .+ permite 10\. Elegí un plan antes del/ }),
  ).toBeVisible();
  await expectAccessible(page, 'panel con aviso de exceso');

  const readOnly = await gymOverLimit(unique('Lectura'), gymDay(-7));
  await page.context().clearCookies();
  await signInApp(page, readOnly, `/panel/${readOnly.slug}`);
  await expect(page.getByRole('status').filter({ hasText: 'Tu panel está en solo lectura' })).toBeVisible();
  await expectAccessible(page, 'panel en solo lectura');

  // Cargar socios queda bloqueado, pero puede elegir un plan que le alcance.
  await page.goto(`${APP}/panel/${readOnly.slug}/socios`);
  await expect(page.getByText(/solo lectura/).first()).toBeVisible();
  await page.goto(`${APP}/panel/${readOnly.slug}/plan-gymbros`);
  const free = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Free' }) });
  await expect(free).toContainText('Tu plan');
  await expectAccessible(page, 'plan gymbros en solo lectura');
  const estandar = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Estándar' }) });
  // Cancelar devuelve el foco al botón que abrió la confirmación.
  await estandar.getByRole('button', { name: 'Elegir este plan' }).click();
  await expect(estandar.getByRole('button', { name: 'Sí, cambiar' })).toBeFocused();
  await estandar.getByRole('button', { name: 'Cancelar' }).click();
  await expect(estandar.getByRole('button', { name: 'Elegir este plan' })).toBeFocused();
  await estandar.getByRole('button', { name: 'Elegir este plan' }).click();
  await estandar.getByRole('button', { name: 'Sí, cambiar' }).click();
  await expect(page.getByText('Listo: ya estás en el plan Estándar.')).toBeVisible();
  const access = await rpc<{ writable: boolean }>(readOnly.client, 'my_gym_access', { p_gym_id: readOnly.gymId });
  expect(access.writable).toBe(true);
});

// P2: un dueño Max vota 3 ideas y la votación del trimestre se cierra; Estándar no ve el ítem del menú.
test('Max vota qué construimos después y el tercer voto cierra el trimestre', async ({ page }) => {
  const staff = await createSuperadmin();
  // Las opciones son de toda la plataforma (hasta 8 activas): se apagan las de corridas anteriores.
  const { error } = await service().from('roadmap_options').update({ active: false }).eq('active', true);
  if (error) throw error;
  for (const title of ['Clases grupales', 'Reservas de turnos', 'Rutinas en la app', 'Tienda del gimnasio'])
    await rpc(staff.client, 'admin_save_roadmap_option', {
      p_id: null,
      p_title: title,
      p_description: null,
      p_active: true,
      // El motivo llega cifrado (D13): la base solo mira la forma del sobre.
      p_reason: 'v1:k1:AAAAAAAAAAAAAAAA:ZTJl:AAAAAAAAAAAAAAAAAAAAAA',
    });

  const owner = await createOwnerWithGym(unique('Votos'), { plan: 'max' });
  await signInApp(page, owner, `/panel/${owner.slug}`);
  await page.getByRole('link', { name: 'Qué construimos' }).click();
  await expect(page.getByRole('heading', { name: 'Qué construimos después' })).toBeVisible();
  await expect(page.getByText('Te quedan 3 de 3 votos este trimestre.')).toBeVisible();
  await expectAccessible(page, 'qué construimos');

  for (const [title, left] of [
    ['Clases grupales', 2],
    ['Reservas de turnos', 1],
    ['Rutinas en la app', 0],
  ] as const) {
    await page.getByRole('button', { name: `Votar: ${title}` }).click();
    await expect(page.getByText(`Te quedan ${left} de 3 votos este trimestre.`)).toBeVisible();
  }
  await expect(page.getByText('Ya usaste tus 3 votos de este trimestre. ¡Gracias!')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Votada' })).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Votar: Tienda del gimnasio' })).toBeDisabled();
  await expectAccessible(page, 'qué construimos sin votos');

  const estandar = await createOwnerWithGym(unique('SinVotos'));
  await page.context().clearCookies();
  await signInApp(page, estandar, `/panel/${estandar.slug}`);
  await expect(page.getByRole('link', { name: 'Qué construimos' })).toHaveCount(0);
  await page.goto(`${APP}/panel/${estandar.slug}/que-construimos`);
  await expect(page.getByText('Disponible en el plan Max.')).toBeVisible();
});
