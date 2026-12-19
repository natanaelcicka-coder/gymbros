import { test, expect } from '@playwright/test';
import { APP, createAccount, createOwnerWithGym, expectAccessible, rpc, signInApp } from './ayuda';

for (const width of [375, 1280]) {
  test(`Biblioteca de ejercicios · ${width === 375 ? 'socio' : 'panel Free'} · ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 910 });
    const owner = await createOwnerWithGym('Equipo Ejercicios', { plan: 'free' });
    if (width === 375) {
      const member = await createAccount('Socia Ejercicios', { mfa: false });
      await rpc(member.client, 'request_join_by_handle', { p_slug: owner.slug, p_share_phone: false });
      const { data } = await owner.client.from('gym_join_requests').select('id').eq('gym_id', owner.gymId).single();
      await rpc(owner.client, 'resolve_join_request', {
        p_gym_id: owner.gymId,
        p_request_id: data!.id,
        p_action: 'approve',
      });
      await signInApp(page, member, '/inicio');
    } else {
      await signInApp(page, owner, '/panel/' + owner.slug);
    }
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.name));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.type());
    });
    const external: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('previews.movekit.com')) external.push('preview');
    });
    await page.getByRole('link', { name: 'Ejercicios', exact: true }).press('Enter');
    await expect(page).toHaveURL(APP + (width === 375 ? '' : '/panel/' + owner.slug) + '/ejercicios');
    await expect(page.getByText('697 ejercicios', { exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectAccessible(page, 'biblioteca de ejercicios');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const search = page.getByRole('textbox', { name: 'Buscar ejercicios' });
    await search.fill('bench press');
    const bench = page.getByRole('button', { name: /Press de banca con barra/i }).first();
    await bench.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    // El Chromium sin códecs propietarios también tiene que ofrecer las posturas y el mapa.
    if (await page.evaluate(() => !!document.createElement('video').canPlayType('video/mp4; codecs="avc1.64001e"'))) {
      await expect(dialog.locator('video')).toHaveCount(1);
      await dialog.locator('video').evaluate((v) => v.play());
      await expect.poll(() => dialog.locator('video').evaluate((v) => v.currentTime)).toBeGreaterThan(0);
      await dialog.locator('video').dispatchEvent('error');
    }
    await expect(dialog.getByText(/No se pudo cargar la demostración/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Posturas' }).press('Enter');
    await dialog.getByRole('button', { name: 'Final' }).press('Enter');
    await expect(dialog.getByRole('img', { name: /Final/ })).toBeVisible();
    await expectAccessible(page, 'ficha de ejercicio');
    await dialog.getByRole('button', { name: 'Músculos' }).click();
    await page.keyboard.press('Escape');
    await expect(bench).toBeFocused();
    await search.fill('');
    await page.getByRole('button', { name: 'Filtros', exact: true }).click();
    await dialog.getByRole('button', { name: 'Pecho', exact: true }).click();
    await dialog.getByRole('button', { name: 'Barra', exact: true }).click();
    await dialog.getByRole('button', { name: /Ver \d+ ejercicios/ }).click();
    await expect(bench).toBeVisible();
    await page.getByRole('button', { name: 'Limpiar todo' }).click();
    await search.fill('#589');
    await page.getByRole('button', { name: /Mapa muscular/ }).click();
    await expect(dialog.getByText('Principales')).toBeVisible();
    await expect(dialog.locator('video')).toHaveCount(0);
    await expectAccessible(page, 'mapa muscular sin video');
    await page.keyboard.press('Escape');
    await search.fill('');
    const language = page.getByRole('combobox', { name: 'Idioma de las fichas' });
    await language.selectOption('ar');
    await expect(page.locator('main button span[lang=ar][dir=auto]').first()).toBeVisible();
    await language.selectOption('fr');
    await expect(page.locator('main button span[lang=fr]').first()).toBeVisible();
    await search.fill('no-hay-tal-ejercicio');
    await page.getByRole('button', { name: 'Ver todos' }).click();
    await page.getByRole('button', { name: /Ver más ejercicios/ }).click();
    await expect(page.locator('main li button[aria-haspopup=dialog]')).toHaveCount(48);
    await language.selectOption('es');
    await page.context().addCookies([{ name: 'gb-theme', value: 'dark', url: APP }]);
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.waitForLoadState('networkidle');
    await expectAccessible(page, 'biblioteca oscura');
    if (width === 1280) {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(APP + '/panel/' + owner.slug + '/mas');
      await page.getByRole('link', { name: 'Ejercicios', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Ejercicios' })).toBeVisible();
    }
    expect(external).toEqual([]);
    expect(errors).toEqual([]);
  });
}
