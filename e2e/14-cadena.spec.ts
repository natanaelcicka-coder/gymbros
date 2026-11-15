// Cadenas de punta a punta: el dueño (Max) crea la cadena, suma otro gimnasio suyo y compara con plata; un supervisor
// ve los mismos números sin plata; una socia con la App acepta el pase a otro gimnasio de la cadena y queda allá.
import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { APP, createAccount, createOwnerWithGym, expectAccessible, rpc, service, signInApp, unique } from './ayuda';

/** Hoy en la zona del gimnasio, "AAAA-MM-DD". */
const gymToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());

// El teléfono es obligatorio para la ficha; acá no se descifra nunca, alcanza con la forma.
const phone = () => ({
  p_phone_encrypted: 'v1:k:n:c:t',
  p_phone_hmac: randomBytes(32).toString('hex'),
  p_phone_hint: '1234',
});

test('cadena: el dueño compara con plata, el supervisor sin plata y la socia acepta el pase', async ({ browser }) => {
  // Tres ingresos (uno con segundo factor) y la primera compilación de cada pantalla en `next dev`.
  test.setTimeout(4 * 60_000);
  const ownerName = unique('Cadena');
  const owner = await createOwnerWithGym(ownerName, { plan: 'max' });
  const homeGym = `Gym ${ownerName}`;

  // Segundo gimnasio del mismo dueño, en un plan pago (uno Free no puede entrar a una cadena).
  const secondName = `Sede Norte ${unique('e2e')}`;
  const secondSlug = unique('gym');
  const secondId = await rpc<string>(owner.client, 'create_gym', {
    p_name: secondName,
    p_slug: secondSlug,
    p_branch_name: 'Central',
  });
  const { error: planError } = await service()
    .from('gym_saas_subscriptions')
    .update({ plan_code: 'estandar' })
    .eq('gym_id', secondId);
  if (planError) throw new Error(`plan: ${planError.message}`);

  // Un cobro de $30.000 en el gimnasio del titular: lo que el dueño ve y el supervisor no.
  const payer = await rpc<{ gym_member_id: string }>(owner.client, 'create_gym_member', {
    p_gym_id: owner.gymId,
    p_display_name: 'Socio Que Paga',
    ...phone(),
  });
  await rpc(owner.client, 'create_membership', {
    p_gym_id: owner.gymId,
    p_gym_member_id: payer.gym_member_id,
    p_plan_id: owner.planId,
    p_start_date: gymToday(),
  });
  await rpc(owner.client, 'register_payment', {
    p_gym_id: owner.gymId,
    p_gym_member_id: payer.gym_member_id,
    p_amount: 30000,
    p_method: 'cash',
    p_paid_at: new Date().toISOString(),
    p_idempotency_key: randomUUID(),
  });

  // La socia con la App, vinculada al gimnasio del titular y sin plan activo (con plan no se la puede pasar).
  const athlete = await createAccount('Socia Pase', { mfa: false });
  const athleteMember = await rpc<{ gym_member_id: string }>(owner.client, 'create_gym_member', {
    p_gym_id: owner.gymId,
    p_display_name: 'Socia Pase',
    ...phone(),
  });
  const memberToken = await rpc<string>(owner.client, 'create_member_invite', {
    p_gym_id: owner.gymId,
    p_gym_member_id: athleteMember.gym_member_id,
  });
  await rpc(athlete.client, 'accept_member_invite', { p_token: memberToken });

  // Sin segundo factor: recién sumada a la cadena, tiene los 14 días de gracia como el staff.
  const supervisor = await createAccount('Supervisora Zona', { mfa: false });

  // axe necesita un contexto propio, no browser.newPage().
  const ownerContext = await browser.newContext();
  const supervisorContext = await browser.newContext();
  const athleteContext = await browser.newContext();
  const page = await ownerContext.newPage();

  try {
    // 1. El dueño crea la cadena desde el panel de su gimnasio Max.
    await signInApp(page, owner, `/panel/${owner.slug}`);
    // Con dos gimnasios, después del segundo factor cae en "Tus gimnasios": se entra al del titular.
    await page.goto(`${APP}/panel/${owner.slug}`);
    await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Cadena' }).click();
    await expect(page.getByRole('heading', { name: 'Crear una cadena' })).toBeVisible();
    const chainName = `Cadena ${unique('e2e')}`;
    await page.getByLabel('Nombre de la cadena').fill(chainName);
    await page.getByRole('button', { name: 'Crear la cadena' }).click();
    await page.waitForURL(/\/cadena\/[0-9a-f-]{36}$/);
    const chainId = new URL(page.url()).pathname.split('/')[2];
    await expect(page.getByRole('banner')).toContainText(chainName);
    await expect(page.getByRole('banner')).toContainText('Titular');

    // 2. Suma su segundo gimnasio: entra directo, sin invitación.
    await page.getByRole('link', { name: 'Gimnasios', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sumar uno de tus gimnasios' })).toBeVisible();
    await page.getByLabel('Gimnasio', { exact: true }).selectOption({ label: secondName });
    await page.getByRole('button', { name: 'Sumar a la cadena' }).click();
    // Era el único que le quedaba: el formulario (y su "Sumamos el gimnasio") se va con la recarga.
    await expect(page.getByText('No tenés otros gimnasios para sumar')).toBeVisible();
    const gymList = page.getByRole('list', { name: 'Gimnasios de la cadena' });
    await expect(gymList.getByRole('listitem')).toHaveCount(2);
    await expect(gymList).toContainText(secondName);
    await expectAccessible(page, 'cadena: gimnasios');

    // 3. El comparativo con plata: el cobro del gimnasio del titular se ve en la tabla y en el total.
    await page.getByRole('link', { name: 'Resumen', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Resumen' })).toBeVisible();
    const collected = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Cobrado en el período' }) });
    await expect(collected).toContainText('30.000,00');
    const table = page.getByRole('table');
    await expect(table.getByRole('row')).toHaveCount(3);
    await expect(table.getByRole('row').filter({ hasText: homeGym })).toContainText('30.000,00');
    await expect(table.getByRole('row').filter({ hasText: secondName })).toContainText('0,00');
    await expect(table.getByText('No compartido')).toHaveCount(0);
    await expectAccessible(page, 'cadena: resumen con plata');
    // En el celular no se estira la página: la tabla pasa a tarjetas.
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByRole('list', { name: 'Gimnasios de la cadena' })).toContainText('30.000,00');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.setViewportSize({ width: 1280, height: 720 });

    // 4. Invita a una supervisora (todos los gimnasios). Sin proveedor de email, el link queda en pantalla.
    await page.getByRole('link', { name: 'Equipo', exact: true }).click();
    await page.getByLabel('Email de la persona').fill(supervisor.email);
    await expect(page.getByLabel('Rol')).toHaveValue('supervisor');
    await page.getByRole('button', { name: 'Invitar', exact: true }).click();
    const invitePath = (await page.locator('code').filter({ hasText: '/cadena/aceptar/' }).textContent())!.trim();
    expect(invitePath).toMatch(/^\/cadena\/aceptar\/[0-9a-f]{64}$/);

    // 5. La supervisora acepta y ve los números sin plata.
    const supPage = await supervisorContext.newPage();
    await signInApp(supPage, supervisor, invitePath);
    await supPage.goto(`${APP}${invitePath}`);
    await supPage.getByRole('button', { name: 'Aceptar invitación' }).click();
    await supPage.waitForURL(`${APP}/cadena/${chainId}`);
    await expect(supPage.getByRole('banner')).toContainText('Supervisor');
    await expect(
      supPage.locator('section').filter({ has: supPage.getByRole('heading', { name: 'Cobrado en el período' }) }),
    ).toContainText('Tu rol de supervisor no ve cobros.');
    const supTable = supPage.getByRole('table');
    await expect(supTable.getByRole('row')).toHaveCount(3);
    // Tres columnas de plata por gimnasio, todas "No compartido"; los números de socios sí se ven.
    await expect(supTable.getByText('No compartido')).toHaveCount(6);
    await expect(supPage.getByText(/30\.000,00/)).toHaveCount(0);
    // El equipo y los ajustes son solo del titular.
    await expect(supPage.getByRole('link', { name: 'Equipo', exact: true })).toHaveCount(0);
    await expectAccessible(supPage, 'cadena: resumen del supervisor');

    // 6. El dueño le pide el pase a la socia desde su ficha: tiene la App, así que tiene que aceptar ella.
    await page.goto(`${APP}/panel/${owner.slug}/socios/${athleteMember.gym_member_id}`);
    await page.getByText('Pasar a otro gimnasio de la cadena').click();
    await page.getByLabel('Gimnasio de destino').selectOption({ label: secondName });
    await page.getByRole('button', { name: 'Pedirle que acepte' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Le llegó un aviso a Socia Pase' })).toBeVisible();

    // 7. La socia acepta desde su inicio y queda en el gimnasio nuevo.
    const phonePage = await athleteContext.newPage();
    await phonePage.setViewportSize({ width: 375, height: 812 });
    await signInApp(phonePage, athlete, '/inicio');
    await phonePage.goto(`${APP}/inicio`);
    const offer = phonePage.locator('section').filter({
      has: phonePage.getByRole('heading', { name: `${homeGym} quiere pasarte a ${secondName}` }),
    });
    await expect(offer).toBeVisible();
    expect(await phonePage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await expectAccessible(phonePage, 'inicio con el pase');
    await offer.getByRole('button', { name: 'Aceptar' }).click();
    await phonePage.waitForURL(`${APP}/g/${secondSlug}`);
    await phonePage.goto(`${APP}/inicio`);
    await expect(phonePage.getByText(`Socio de ${secondName}`)).toBeVisible();
    await expect(phonePage.getByRole('heading', { name: /quiere pasarte a/ })).toHaveCount(0);

    // En el origen la ficha quedó archivada; en el destino hay una ficha nueva con la misma cuenta.
    const { data: rows } = await service()
      .from('gym_members')
      .select('gym_id, status, source')
      .eq('user_id', athlete.userId);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ gym_id: owner.gymId, status: 'archived' }),
        expect.objectContaining({ gym_id: secondId, status: 'active', source: 'transfer' }),
      ]),
    );
  } finally {
    await athleteContext.close();
    await supervisorContext.close();
    await ownerContext.close();
  }
});
