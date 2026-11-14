// Cortesía de punta a punta: el superadmin le regala el plan más completo a un gimnasio Estándar (fecha y código,
// sin motivo), el dueño lo ve y lo usa, una factura sin monto no sale sola y, al quitarla, vuelve a su plan.
import { expect, test, type Browser } from '@playwright/test';
import {
  ADMIN,
  APP,
  createAccount,
  createOwnerWithGym,
  expectAccessible,
  service,
  signInApp,
  totpCode,
  unique,
  type Account,
} from './ayuda';

// Copiados de 04-admin y 08-promos: se unifican cuando entre la rama de llaves de acceso (ahí ya viven en ayuda.ts).
const accessToken = () => fetch('http://127.0.0.1:3999/token').then((r) => r.text());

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

/** "AAAA-MM-DD" como lo muestran las pantallas: "dd/mm/aaaa". */
const shown = (day: string) => day.split('-').reverse().join('/');

test('cortesía: el superadmin la da, el dueño usa Max sin cargo y al quitarla vuelve a su plan', async ({
  browser,
}) => {
  // Hasta cuatro esperas de 30 s por un código TOTP nuevo: los dos ingresos, dar la cortesía y quitarla.
  test.setTimeout(5 * 60_000);
  const staff = await createSuperadmin();
  const owner = await createOwnerWithGym(unique('Cortesía'));
  const today = gymDay();
  const until = gymDay(10);

  const admin = await signInAdmin(browser, staff);
  // axe necesita un contexto propio, no browser.newPage().
  const ownerContext = await browser.newContext();
  const page = await ownerContext.newPage();

  const banner = page.getByRole('status').filter({ hasText: 'de cortesía hasta el' });
  // "Qué construimos" es solo de Max (08-promos): lo más barato para ver que el plan efectivo cambió.
  const maxOnly = page.getByText('Disponible en el plan Max.');
  const courtesy = admin.page
    .locator('form')
    .filter({ has: admin.page.getByRole('button', { name: 'Guardar cortesía' }) });
  const untilField = courtesy.getByLabel('Hasta (vacío = quitar la cortesía)');
  const courtesyRow = admin.page.locator('dt:text-is("Cortesía") + dd');

  try {
    // 1. Antes: el dueño está en Estándar, sin cartel y sin la función de Max.
    await signInApp(page, owner, `/panel/${owner.slug}`);
    await page.goto(`${APP}/panel/${owner.slug}/que-construimos`);
    await expect(maxOnly).toBeVisible();
    await expect(banner).toHaveCount(0);

    // 2. El superadmin la da desde la ficha: fecha y código, sin motivo.
    await admin.page.goto(`${ADMIN}/gimnasios/${owner.gymId}`);
    await expect(untilField).toBeVisible();
    await expect(courtesy.locator('textarea[name=motivo]')).toHaveCount(0);
    await expect(courtesyRow).toHaveText('—');
    await expectAccessible(admin.page, 'admin: ficha con el formulario de cortesía');
    await untilField.fill(until);
    await courtesy.locator('input[name=codigo]').fill(await totpCode(staff.secret!));
    await courtesy.getByRole('button', { name: 'Guardar cortesía' }).click();
    await expect(courtesy.getByRole('status')).toHaveText(
      `Cortesía guardada: tiene el plan Max hasta el ${shown(until)}. No se le cobra mientras dure.`,
    );
    await expect(courtesyRow).toHaveText(`Plan Max hasta el ${shown(until)} (desde el ${shown(today)})`);
    // El campo queda con la fecha vigente: si volviera vacío, guardar de nuevo la quitaría sin querer.
    await expect(untilField).toHaveValue(until);

    // 3. El dueño ve el cartel (sin link: no supera su plan propio) y ya usa lo que es solo de Max.
    await page.goto(`${APP}/panel/${owner.slug}`);
    await expect(banner).toContainText(
      `Tenés el plan Max de cortesía hasta el ${shown(until)}, sin cargo. Después seguís en tu plan Estándar.`,
    );
    await expect(banner.getByRole('link')).toHaveCount(0);
    await expectAccessible(page, 'panel con cartel de cortesía');
    // En el celular el cartel entra sin estirar la página.
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(banner).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.setViewportSize({ width: 1280, height: 720 });

    await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Qué construimos' }).click();
    await expect(page.getByText('Te quedan 3 de 3 votos este trimestre.')).toBeVisible();
    await expect(maxOnly).toHaveCount(0);

    // Plan GymBrOS: "sin cargo" en lugar del precio, y su plan propio sigue siendo Estándar.
    await page.goto(`${APP}/panel/${owner.slug}/plan-gymbros`);
    await expect(page.getByText(`sin cargo hasta el ${shown(until)}`)).toBeVisible();
    await expect(
      page.getByText(
        `Cortesía: tenés el plan Max hasta el ${shown(until)}, sin cargo. Después seguís en tu plan Estándar.`,
      ),
    ).toBeVisible();
    const estandar = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Estándar' }) });
    await expect(estandar).toContainText('Tu plan');

    // 4. Una factura sin monto para un período que toca la cortesía no se emite.
    const invoice = admin.page
      .locator('form')
      .filter({ has: admin.page.getByRole('button', { name: 'Emitir factura' }) });
    await invoice.locator('input[name=periodStart]').fill(today);
    await invoice.locator('input[name=periodEnd]').fill(until);
    await invoice.locator('input[name=dueDate]').fill(until);
    await invoice.getByRole('button', { name: 'Emitir factura' }).click();
    await expect(invoice.getByRole('alert')).toHaveText(
      'Ese período toca una cortesía y no se cobra. Si igual querés emitir la factura, escribí el monto a mano (puede ser 0).',
    );
    await expect(admin.page.getByText('Todavía no hay facturas.')).toBeVisible();

    // 5. El superadmin la quita: fecha vacía y un código nuevo.
    await untilField.fill('');
    await courtesy.locator('input[name=codigo]').fill(await totpCode(staff.secret!));
    await courtesy.getByRole('button', { name: 'Guardar cortesía' }).click();
    await expect(courtesy.getByRole('status')).toHaveText('Se quitó la cortesía. Ya está de nuevo en su plan.');
    // Se dio hoy mismo: no queda ni el registro.
    await expect(courtesyRow).toHaveText('—');

    // El dueño recarga: sin cartel, sin el "sin cargo" y otra vez sin la función de Max.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Plan de GymBrOS' })).toBeVisible();
    await expect(banner).toHaveCount(0);
    await expect(page.getByText(/sin cargo hasta el/)).toHaveCount(0);
    await page.goto(`${APP}/panel/${owner.slug}/que-construimos`);
    await expect(maxOnly).toBeVisible();
  } finally {
    await ownerContext.close();
    await admin.context.close();
    // Red por si algo falló a mitad: un gimnasio en cortesía cambia el ingreso mensual y el tablero de la Admin.
    const { error } = await service()
      .from('gym_saas_subscriptions')
      .update({ courtesy_plan_code: null, courtesy_from: null, courtesy_until: null })
      .eq('gym_id', owner.gymId);
    // soft: no tapa el error original del recorrido.
    expect.soft(error, 'dejar el gimnasio sin cortesía').toBeNull();
  }
});
