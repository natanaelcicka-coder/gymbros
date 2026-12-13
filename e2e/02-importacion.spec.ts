// T51 flujo 3: importación de socios desde CSV, con fila repetida, fila con error y un socio ya cargado.
import { expect, test } from '@playwright/test';
import { APP, createOwnerWithGym, expectAccessible, signInApp } from './ayuda';

test('importación de CSV con vista previa y decisiones por fila', async ({ page }) => {
  const owner = await createOwnerWithGym('Importa');
  await signInApp(page, owner, `/panel/${owner.slug}`);

  // Un socio que ya está cargado: la importación tiene que ofrecer vincularlo, no duplicarlo.
  await page.goto(`${APP}/panel/${owner.slug}/socios/nuevo`);
  await page.getByLabel('Nombre y apellido').fill('Martina Existente');
  await page.getByLabel('Teléfono').fill('11 4444 0001');
  await page.getByRole('button', { name: 'Cargar socio' }).click();
  await page.waitForURL(/\/socios\/[0-9a-f-]{36}$/);

  const inTenDays = new Date(Date.now() + 10 * 864e5).toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'America/Argentina/Buenos_Aires',
  });
  const csv = [
    'nombre,telefono,email,plan,pagado hasta',
    `Ana Torres,11 4000 0001,ana@ejemplo.com,Mensual,${inTenDays}`,
    'Bruno Díaz,11 4000 0002,,,',
    'Ana Torres,11 4000 0001,,,',
    ',11 4000 0003,,,',
    'Martina E.,11 4444 0001,,,',
  ].join('\n');

  await page.goto(`${APP}/panel/${owner.slug}/socios/importar`);
  await expectAccessible(page, 'importar');
  await page
    .getByLabel('Archivo CSV')
    .setInputFiles({ name: 'socios.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });

  // Las columnas se reconocen solas por el encabezado.
  await expect(page.getByLabel('Nombre (obligatorio)')).toHaveValue('nombre');
  await expect(page.getByLabel('Pagado hasta')).toHaveValue('pagado hasta');
  await page.getByRole('button', { name: 'Ver la vista previa' }).click();

  await expect(page.getByLabel('Decisión para la fila 4')).toBeDisabled(); // sin nombre
  await expect(page.getByText('repetida en filas').first()).toBeVisible();
  await expect(page.getByLabel('Decisión para la fila 5')).toHaveValue(/^link:/); // ya cargada
  await expectAccessible(page, 'vista previa de la importación');
  await page.getByLabel('Decisión para la fila 3').selectOption('skip');

  await page.getByRole('button', { name: '4. Confirmar importación' }).click();
  await expect(page.getByText('2 fichas creadas · 2 omitidas · 1 vinculadas')).toBeVisible();

  await page.getByRole('link', { name: 'Ver socios' }).click();
  for (const name of ['Ana Torres', 'Bruno Díaz', 'Martina Existente'])
    await expect(page.getByRole('link', { name: new RegExp(`^${name} #[0-9]{4,}$`) })).toBeVisible();
  await expect(page.getByRole('row', { name: /Ana Torres/ })).toContainText('Al día');
  // Ana trajo plan y "pagado hasta": quedó con membresía.
  const ana = await owner.client
    .from('gym_members')
    .select('id, memberships(status)')
    .eq('gym_id', owner.gymId)
    .eq('display_name', 'Ana Torres')
    .single();
  expect(ana.data?.memberships).toEqual([{ status: 'active' }]);
});
