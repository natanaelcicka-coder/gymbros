// P3-P6 en Max: alertas de caja, informe al dueño, proyección en Reportes y avisos automáticos;
// el socio apaga los avisos para motivarlo desde su perfil.
import { expect, test } from '@playwright/test';
import { APP, createAccount, createOwnerWithGym, expectAccessible, service, signInApp, unique } from './ayuda';

test('Max: alertas, informe, proyección y avisos automáticos', async ({ page }) => {
  const owner = await createOwnerWithGym(unique('Max'), { plan: 'max' });
  await signInApp(page, owner, `/panel/${owner.slug}`);
  const nav = page.getByRole('navigation', { name: 'Secciones' });
  await expect(nav.getByRole('link', { name: 'Alertas' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Avisos automáticos' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Qué construimos' })).toBeVisible();

  // Alertas de caja: sin movimientos no hay nada; los umbrales se guardan.
  await nav.getByRole('link', { name: 'Alertas' }).click();
  await expect(page.getByRole('heading', { name: 'Alertas de caja' })).toBeVisible();
  await expect(page.getByText('No hay nada para revisar.')).toBeVisible();
  await page.getByLabel('Descuentos de más del (%)').fill('40');
  await page.getByRole('button', { name: 'Guardar umbrales' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Guardado.' })).toBeVisible();
  await expectAccessible(page, 'alertas de caja');
  await page.reload();
  await expect(page.getByLabel('Descuentos de más del (%)')).toHaveValue('40');

  // Reportes: proyección sin historia y acceso al informe.
  await page.goto(`${APP}/panel/${owner.slug}/reportes`);
  await expect(page.getByText('Proyección del mes')).toBeVisible();
  await expect(page.getByText(/Todavía no hay suficiente historia para estimar/)).toBeVisible();
  await expectAccessible(page, 'reportes en Max');
  await page.getByRole('link', { name: 'Configurar el informe' }).click();
  await expect(page.getByRole('heading', { name: 'Informe al dueño' })).toBeVisible();
  await expect(page.getByLabel('Frecuencia')).toHaveValue('weekly');
  await page.getByLabel('Frecuencia').selectOption('monthly');
  await page.getByRole('button', { name: 'Guardar frecuencia' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Guardado.' })).toBeVisible();
  await expectAccessible(page, 'informe al dueño');
  await page.reload();
  await expect(page.getByLabel('Frecuencia')).toHaveValue('monthly');

  // Avisos automáticos: arrancan apagados; el dueño prende "Socio que no viene".
  await page.goto(`${APP}/panel/${owner.slug}/avisos-automaticos`);
  const inactive = page.locator('form').filter({ has: page.locator('input[name=rule][value=inactive]') });
  await expect(inactive.getByLabel('Activada')).not.toBeChecked();
  await inactive.getByLabel('Activada').check();
  await inactive.getByLabel('Avisar a los').fill('21');
  await expect(inactive.getByText('Hace 21 días que no te vemos', { exact: false })).toBeVisible();
  // Un mensaje con un monto lo rechaza el servidor: la casilla recién tildada no puede volver a destildarse.
  const message = await inactive.getByLabel('Mensaje').inputValue();
  await inactive.getByLabel('Mensaje').fill('Volvé y pagá $5000 menos');
  await inactive.getByRole('button', { name: 'Guardar' }).click();
  await expect(inactive.getByRole('alert')).toBeVisible();
  await expect(inactive.getByLabel('Activada')).toBeChecked();
  await inactive.getByLabel('Mensaje').fill(message);
  await inactive.getByRole('button', { name: 'Guardar' }).click();
  await expect(inactive.getByRole('status')).toHaveText('Guardado.');
  await expectAccessible(page, 'avisos automáticos');
  await page.reload();
  await expect(inactive.getByLabel('Activada')).toBeChecked();
  await expect(inactive.getByLabel('Avisar a los')).toHaveValue('21');
});

test('el socio apaga los avisos para motivarlo; el de la cuota sigue', async ({ page }) => {
  const member = await createAccount('Socia Motivación', { mfa: false });
  await signInApp(page, member, '/perfil');
  await page.goto(`${APP}/perfil`);
  const motivation = page.getByLabel(/Avisos para motivarte a venir/);
  await expect(motivation).toBeChecked();
  await expect(page.getByText('Los recordatorios de tus cuotas te llegan siempre.')).toBeVisible();
  await motivation.uncheck();
  await page.getByRole('button', { name: 'Guardar preferencias' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Guardado.' })).toBeVisible();
  await expectAccessible(page, 'perfil con avisos');
  await page.reload();
  await expect(page.getByLabel(/Avisos para motivarte a venir/)).not.toBeChecked();

  const { data, error } = await service()
    .from('notification_preferences')
    .select('motivation_enabled')
    .eq('user_id', member.userId)
    .single();
  if (error) throw error;
  expect(data.motivation_enabled).toBe(false);
});
