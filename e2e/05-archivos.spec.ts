// Subidas contra el Storage real de Supabase local: el apto físico (cifrado en el bucket, descifrado
// solo para el dueño) y la foto de perfil (recortada a JPEG, sin metadatos).
import { expect, test } from '@playwright/test';
import { APP, createAccount, createOwnerWithGym, service, signInApp } from './ayuda';

test('apto físico: se guarda cifrado y el dueño lo descarga igual', async ({ page }) => {
  const owner = await createOwnerWithGym('Apto');
  await signInApp(page, owner, `/panel/${owner.slug}`);
  await page.goto(`${APP}/panel/${owner.slug}/socios/nuevo`);
  await page.getByLabel('Nombre y apellido').fill('Socia con apto');
  await page.getByLabel('Teléfono').fill('11 4444 0101');
  await page.getByRole('button', { name: 'Cargar socio' }).click();
  await page.waitForURL(/\/socios\/[0-9a-f-]{36}$/);
  const memberId = page.url().split('/').at(-1)!;

  const pdf = Buffer.from('%PDF-1.4\n% apto de prueba e2e\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
  const expires = new Date(Date.now() + 180 * 864e5).toISOString().slice(0, 10);
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Registrar apto' }) });
  await form.locator('input[name=expiresOn]').fill(expires);
  await form.locator('input[name=file]').setInputFiles({ name: 'apto.pdf', mimeType: 'application/pdf', buffer: pdf });
  await form.getByRole('button', { name: 'Registrar apto' }).click();
  await expect(page.getByText('Apto registrado.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('vigente')).toBeVisible();

  // En el bucket hay bytes cifrados (cabecera GBF1), nunca el PDF.
  const row = await service().from('medical_clearances').select('file_path').eq('gym_member_id', memberId).single();
  const stored = Buffer.from(
    await (await service().storage.from('medical').download(row.data!.file_path!)).data!.arrayBuffer(),
  );
  expect(stored.subarray(0, 4).toString()).toBe('GBF1');
  expect(stored.includes(Buffer.from('%PDF'))).toBe(false);

  // El dueño lo descarga descifrado, idéntico al original.
  const href = await page.getByRole('link', { name: 'Ver archivo' }).getAttribute('href');
  const download = await page.request.get(`${APP}${href}`);
  expect(download.status()).toBe(200);
  expect(Buffer.from(await download.body()).equals(pdf)).toBe(true);
});

test('foto de perfil: se sube recortada, en JPEG y sin metadatos', async ({ page }) => {
  const athlete = await createAccount('Con foto', { mfa: false });
  await signInApp(page, athlete, '/perfil');
  await page.goto(`${APP}/perfil`);

  // Una imagen real hecha en el navegador (no cuadrada, para que haya recorte).
  const dataUrl = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 400 });
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#c6f432';
    ctx.fillRect(0, 0, 640, 400);
    return canvas.toDataURL('image/png');
  });
  await page.locator('#avatar-file').setInputFiles({
    name: 'yo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(dataUrl.split(',')[1], 'base64'),
  });
  await page.getByRole('button', { name: 'Guardar esta foto' }).click();
  await expect(page.locator('p.text-success')).toBeVisible();

  const profile = await service().from('profiles').select('avatar_path').eq('user_id', athlete.userId).single();
  const path = profile.data!.avatar_path!;
  const jpeg = Buffer.from(await (await service().storage.from('avatars').download(path)).data!.arrayBuffer());
  expect(jpeg.subarray(0, 2).toString('hex')).toBe('ffd8');
  expect(jpeg.includes(Buffer.from('Exif'))).toBe(false);
  // Se ve en la pantalla con URL firmada.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Cambiar foto' })).toBeVisible();
});
