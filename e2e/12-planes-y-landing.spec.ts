// La cadena Planes → Storage → landing de punta a punta: lo que el superadmin guarda en Admin > Planes
// se tiene que ver en la sección de precios de la landing sin tocar nada más.
import { expect, test, type Browser } from '@playwright/test';
import { ADMIN, APP, createAccount, rpc, service, totpCode, type Account } from './ayuda';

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

// Una función que Estándar y Plus traen de fábrica: sacársela a Plus es "perder algo del plan anterior".
const FEATURE = { code: 'medical_clearance', label: 'Apto físico' };
const PUBLISHED = 'La landing lo muestra en hasta un minuto.';

test('el editor de la landing no pierde los íconos al publicar y lleva a ver la landing', async ({ browser }) => {
  const staff = await createSuperadmin();
  const admin = await signInAdmin(browser, staff);
  try {
    await admin.page.goto(`${ADMIN}/landing`);
    const meta = admin.page.locator('details').filter({ has: admin.page.locator('#meta') });
    await meta.locator('summary').click();
    const title = meta.locator('input').first();
    const savedTitle = await title.inputValue();
    await title.fill('');
    await meta.locator('summary').click();
    await admin.page.getByRole('button', { name: 'Publicar', exact: true }).click();
    await expect(title).toBeFocused();
    await title.fill(savedTitle);
    const features = admin.page.locator('summary').filter({ hasText: 'Funciones' });
    await features.click();
    const icons = admin.page.getByLabel('Ícono');
    const before = await icons.evaluateAll((els) => els.map((el) => (el as HTMLSelectElement).value));
    expect(new Set(before).size, 'la landing trae íconos distintos').toBeGreaterThan(1);
    const second = icons.nth(1);
    const original = before[1]!;
    const publish = async () => {
      await admin.page.getByRole('button', { name: 'Publicar' }).click();
      await expect(admin.page.getByRole('status').filter({ hasText: PUBLISHED })).toBeVisible();
    };

    await second.selectOption(original === 'clock' ? 'star' : 'clock');
    await expect(admin.page.getByText('Cambios sin publicar')).toBeVisible();
    await features.click();
    await expect(second).toBeHidden();
    await features.click();
    await expect(second).not.toHaveValue(original);
    const edited = await icons.evaluateAll((els) => els.map((el) => (el as HTMLSelectElement).value));
    await publish();
    // Antes, React reseteaba el form al terminar y todos los <select> quedaban en "Billetera".
    expect(await icons.evaluateAll((els) => els.map((el) => (el as HTMLSelectElement).value))).toEqual(edited);

    const link = admin.page.getByRole('link', { name: 'Ver publicada (se abre en otra pestaña)' });
    await expect(link).toHaveAttribute('href', `${APP}/`);
    await expect(link).toHaveAttribute('target', '_blank');

    await second.selectOption(original);
    await publish();
  } finally {
    await admin.context.close();
  }
});

test('lo que se guarda en Planes se ve en los precios de la landing', async ({ browser }) => {
  // Hasta cuatro esperas de 90 s (el minuto del CDN de Storage en cada publicación).
  test.setTimeout(7 * 60_000);
  const staff = await createSuperadmin();

  // Foto de cómo estaba: los specs comparten la base y esto cambia planes de toda la plataforma.
  const free = await service()
    .from('saas_plans')
    .select('max_active_members, max_staff, max_branches, max_csv_exports_per_day, monthly_price')
    .eq('code', 'free')
    .single();
  const plusFeature = await service()
    .from('saas_plan_features')
    .select('enabled')
    .eq('plan_code', 'plus')
    .eq('feature', FEATURE.code)
    .single();
  if (free.error || plusFeature.error) throw free.error ?? plusFeature.error;
  const staffBefore = String(free.data.max_staff);
  expect(staffBefore, 'el plan Free arranca con un tope de equipo').toMatch(/^\d+$/);
  expect(plusFeature.data.enabled, `Plus arranca con ${FEATURE.label}`).toBe(true);
  const staffAfter = staffBefore === '7' ? '8' : '7';

  const admin = await signInAdmin(browser, staff);
  const visitor = await browser.newContext();
  const landing = await visitor.newPage();
  await landing.goto(APP);
  // Sin sesión ni caché del navegador que valga: se recarga hasta que la tarjeta muestre lo publicado.
  const cardText = async (plan: string) => {
    await landing.reload();
    const card = landing
      .locator('#precios li')
      .filter({ has: landing.getByRole('heading', { name: plan, exact: true }) });
    return (await card.allInnerTexts()).join('\n');
  };
  const landingShows = (plan: string) => expect.poll(() => cardText(plan), { timeout: 90_000, intervals: [2_000] });

  const planCard = (name: string) => admin.page.getByRole('region', { name, exact: true });
  const saveStaff = async (value: string) => {
    await planCard('Free').locator('input[name=maxStaff]').fill(value);
    await planCard('Free').getByRole('button', { name: 'Guardar plan' }).click();
  };
  const saveFeature = async (checked: boolean) => {
    await planCard('Plus').getByRole('checkbox', { name: FEATURE.label, exact: true }).setChecked(checked);
    await planCard('Plus').getByRole('button', { name: 'Guardar funciones' }).click();
  };

  try {
    await admin.page.goto(`${ADMIN}/planes`);
    await expect(admin.page.getByRole('heading', { name: 'Planes SaaS' })).toBeVisible();

    // 1. Un límite: el "Equipo" del plan Free, sin escribir ningún motivo.
    await expect(planCard('Free').locator('input[name=maxStaff]')).toHaveValue(staffBefore);
    await saveStaff(staffAfter);
    await expect(planCard('Free').getByRole('status')).toHaveText(
      new RegExp(`^Plan guardado: .+ por mes\\. ${PUBLISHED.replaceAll('.', '\\.')}$`),
    );
    await landingShows('Free').toContain(`Hasta ${staffAfter} usuarios del equipo`);

    // 2. Sacarle a Plus algo que Estándar tiene: la tarjeta deja de decir "Todo lo de Estándar" y lista lo suyo.
    expect(await cardText('Plus')).toContain('Todo lo de Estándar');
    await saveFeature(false);
    await expect(planCard('Plus').getByRole('status')).toHaveText(`Funciones guardadas. ${PUBLISHED}`);
    await landingShows('Plus').not.toContain('Todo lo de Estándar');
    const plus = await cardText('Plus');
    expect(plus).toContain('Carnet digital');
    expect(plus).toContain('Importar socios desde una planilla');
    expect(plus).not.toContain(FEATURE.label);
    // Max sigue teniendo todo lo de Plus, y además lo que Plus perdió.
    const max = await cardText('Max');
    expect(max).toContain('Todo lo de Plus');
    expect(max).toContain(FEATURE.label);

    // "Poner en beta" le saca la función a casi todos los gimnasios: pide confirmación y, si se cancela, no hace nada.
    const betaButton = admin.page.getByRole('button', { name: `Poner en beta: ${FEATURE.label}` });
    admin.page.once('dialog', (dialog) => dialog.dismiss());
    await betaButton.click();
    await expect(betaButton).toBeVisible();

    // 3. Todo como estaba, por la misma pantalla: así la landing publicada también vuelve.
    await saveFeature(true);
    await landingShows('Plus').toContain('Todo lo de Estándar');
    await saveStaff(staffBefore);
    await landingShows('Free').toContain(`Hasta ${staffBefore} usuarios del equipo`);
  } finally {
    // Red por si algo falló a mitad: la base vuelve a la foto (la landing se corrige con el próximo guardado en Planes).
    await rpc(staff.client, 'admin_update_saas_plan', {
      p_code: 'free',
      p_max_active_members: free.data.max_active_members,
      p_max_staff: free.data.max_staff,
      p_max_branches: free.data.max_branches,
      p_max_csv_exports_per_day: free.data.max_csv_exports_per_day,
      p_monthly_price: free.data.monthly_price,
      p_reason: 'E2E: dejar el plan como estaba',
    });
    await rpc(staff.client, 'admin_set_plan_feature', {
      p_plan_code: 'plus',
      p_feature: FEATURE.code,
      p_enabled: plusFeature.data.enabled,
      p_reason: 'E2E: dejar el plan como estaba',
    });
    await visitor.close();
    await admin.context.close();
  }
});
