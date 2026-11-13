// T51 flujo 4: el dueño B abre URLs del gimnasio A y nunca ve datos (404 o "sin permiso").
// T53: el panel se recorre con teclado ("Saltar al contenido" y el menú).
import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { APP, createOwnerWithGym, rpc, signInApp } from './ayuda';

test('el dueño B no ve nada del gimnasio A', async ({ page }) => {
  const a = await createOwnerWithGym('Ana');
  const b = await createOwnerWithGym('Beto');
  const secretName = `Socio Secreto ${Date.now()}`;
  const member = await rpc<{ gym_member_id: string }>(a.client, 'create_gym_member', {
    p_gym_id: a.gymId,
    p_display_name: secretName,
    // El teléfono es obligatorio; acá no se descifra nunca, alcanza con la forma.
    p_phone_encrypted: 'v1:k:n:c:t',
    p_phone_hmac: randomBytes(32).toString('hex'),
    p_phone_hint: '1234',
  });
  const id = member.gym_member_id;

  await signInApp(page, b, `/panel/${b.slug}`);

  const urls = [
    `/panel/${a.slug}`,
    `/panel/${a.slug}/socios`,
    `/panel/${a.slug}/socios/${id}`,
    `/panel/${a.slug}/cobros/registrar?socio=${id}`,
    `/panel/${a.slug}/morosos`,
    `/panel/${a.slug}/reportes`,
    `/panel/${a.slug}/checkin`,
    `/panel/${a.slug}/socios/${id}/apto`,
    `/panel/${a.slug}/reportes/exportar?tipo=socios`,
    // Con su propio gimnasio en la URL pero el socio de A.
    `/panel/${b.slug}/socios/${id}`,
    `/panel/${b.slug}/cobros/registrar?socio=${id}`,
  ];
  for (const url of urls) {
    const response = await page.goto(`${APP}${url}`);
    const status = response?.status() ?? 0;
    const body = await page.content();
    expect(body, `${url} muestra datos de A`).not.toContain(secretName);
    expect(body, `${url} muestra el nombre de A`).not.toContain(`Gym Ana`);
    expect(
      status === 404 || status === 403 || /sin permiso|no existe|no encontr/i.test(body),
      `${url} → ${status}`,
    ).toBe(true);
  }
});

test('el panel se usa con teclado', async ({ page }) => {
  const owner = await createOwnerWithGym('Teclado');
  await signInApp(page, owner, `/panel/${owner.slug}`);
  await page.goto(`${APP}/panel/${owner.slug}`);

  // Primer Tab: el link para saltar el menú, que lleva el foco al contenido.
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Saltar al contenido' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#contenido$/);

  // Con Tab se llega a "Socios" en el menú y Enter navega.
  await page.goto(`${APP}/panel/${owner.slug}`);
  const socios = page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Socios', exact: true });
  for (let i = 0; i < 30 && !(await socios.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(socios).toBeFocused();
  // El foco se ve (anillo de foco).
  const ring = await socios.evaluate((el) => getComputedStyle(el).boxShadow);
  expect(ring).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/panel/${owner.slug}/socios$`));
});
