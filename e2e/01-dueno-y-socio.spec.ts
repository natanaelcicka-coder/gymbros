// T51 flujos 1 y 2: el dueño se da de alta desde la landing, crea el gimnasio sin MFA (14 días de gracia),
// ve el aviso y activa el MFA desde ahí, crea un plan y un socio, le asigna el plan y le cobra; después lo invita, el socio se registra, ve su cuota y
// hace el check-in por QR (dos navegadores: la tablet del kiosco y el celular del socio).
import { randomBytes } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  APP,
  createOwnerWithGym,
  expectAccessible,
  linkFromMail,
  rpc,
  signInApp,
  totpCode,
  unique,
  userClient,
} from './ayuda';

const password = 'clave-de-prueba-123';

/** Alta por pantalla: signup → mail de Mailpit → onboarding. Devuelve en qué página quedó. */
async function signUp(page: Page, email: string, next: string, name: string) {
  await page.goto(`${APP}/signup?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  // exact: el botón "Mostrar contraseña" también contiene la palabra.
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.locator('input[name=acceptTerms]').check();
  await page.getByRole('button', { name: /crear/i }).click();
  await expect(page.getByRole('status')).toContainText('te mandamos un link');

  await page.goto(await linkFromMail(email, '/auth/confirm'));
  await page.waitForURL(/\/onboarding/);
  await expectAccessible(page, 'onboarding');
  await page.getByLabel('Tu nombre').fill(name);
  await page.getByLabel('Teléfono').fill('11 5555 0' + Math.floor(100 + Math.random() * 899));
  await page.locator('input[name=adult]').check();
  // Los términos ya se aceptaron al crear la cuenta: el onboarding no vuelve a pedirlos.
  await expect(page.locator('input[name=acceptTerms]')).toHaveCount(0);
  await page.getByRole('button', { name: /continuar|guardar|listo/i }).click();
  await page.waitForURL((url) => url.pathname !== '/onboarding');
}

test('dueño de punta a punta y socio con check-in por QR', async ({ browser }: { browser: Browser }) => {
  const tabletContext = await browser.newContext();
  const tablet = await tabletContext.newPage();
  const ownerEmail = `${unique('dueno')}@gymbros.test`;

  // Landing → "Soy dueño" lleva a /empezar (primero el gimnasio, después la cuenta).
  await tablet.goto(APP);
  await expectAccessible(tablet, 'landing');
  await expect(tablet.locator('a[href="/empezar"]').first()).toBeVisible();

  await signUp(tablet, ownerEmail, '/panel/nuevo', 'Dueña E2E');

  // Gimnasio: sin pasar por el MFA, que es obligatorio recién a los 14 días.
  await tablet.waitForURL(`${APP}/panel/nuevo`);
  const slug = unique('e2e');
  await tablet.getByLabel('Nombre del gimnasio').fill('Gimnasio E2E');
  await tablet.getByLabel('Dirección en la app').fill(slug);
  await tablet.getByLabel('Primera sucursal').fill('Central');
  await tablet.getByRole('button', { name: /crear/i }).click();
  await tablet.waitForURL(`${APP}/panel/${slug}`);
  // La tarjeta lista solo los pasos pendientes; getByRole ignora la copia oculta del otro tamaño de pantalla.
  const steps = tablet.getByRole('region', { name: 'Primeros pasos' });
  await expect(steps.getByText('0 de 5 listos')).toBeVisible();
  await expect(steps.getByRole('listitem')).toHaveCount(5);
  await expectAccessible(tablet, 'primeros pasos');

  // El aviso recomienda activarlo y dice desde cuándo es obligatorio; el link vuelve a esta página.
  const mfaBanner = tablet.getByRole('status').filter({ hasText: 'Nos tomamos muy en serio la seguridad' });
  await expect(mfaBanner).toContainText(/Es obligatorio desde el \d{2}\/\d{2}\./);
  await mfaBanner.getByRole('link', { name: 'Activar ahora' }).click();
  await tablet.waitForURL(
    (url) => url.pathname === '/seguridad/mfa' && url.searchParams.get('next') === `/panel/${slug}`,
  );
  await tablet.getByRole('button', { name: 'Mostrar el código QR' }).click();
  const secret = (await tablet.locator('code.font-mono').textContent())!.trim();
  await expectAccessible(tablet, 'alta del MFA');
  await tablet.getByLabel('Código de 6 números').fill(await totpCode(secret));
  await tablet.getByRole('button', { name: 'Verificar' }).click();
  await tablet.waitForURL(`${APP}/panel/${slug}`);
  await expect(tablet.getByText('Nos tomamos muy en serio la seguridad')).toHaveCount(0);

  // Plan.
  await tablet.goto(`${APP}/panel/${slug}/planes`);
  await tablet.getByLabel('Nombre del plan').fill('Pase libre');
  await tablet.getByLabel('Precio').fill('30000');
  await tablet.getByRole('button', { name: 'Crear plan' }).click();
  await expect(tablet.getByText('Plan creado.')).toBeVisible();
  await expectAccessible(tablet, 'planes');

  // Socio.
  await tablet.goto(`${APP}/panel/${slug}/socios/nuevo`);
  await tablet.getByLabel('Nombre y apellido').fill('Martina Gómez');
  await tablet.getByLabel('Teléfono').fill('11 4444 0001');
  await tablet.getByRole('button', { name: 'Cargar socio' }).click();
  await tablet.waitForURL(new RegExp(`/panel/${slug}/socios/[0-9a-f-]{36}$`));
  const memberUrl = tablet.url();
  const memberId = memberUrl.split('/').at(-1)!;
  await expectAccessible(tablet, 'ficha del socio');

  // Membresía (emite la cuota) y cobro con el monto sugerido.
  await tablet.getByRole('button', { name: 'Asignar plan' }).click();
  await expect(tablet.getByText(/activo · desde/i)).toBeVisible();
  await expect(tablet.getByRole('list', { name: 'Cuotas' }).getByText('abierta', { exact: true })).toBeVisible();
  await tablet.goto(`${APP}/panel/${slug}/cobros/registrar?socio=${memberId}`);
  await expect(tablet.getByText(/Saldo pendiente: \$\s?30\.000/)).toBeVisible();
  await expectAccessible(tablet, 'registrar cobro');
  // Un error no resetea el formulario: monto, medio y fecha quedan como los dejó la recepción.
  const suggestedDate = await tablet.getByLabel('Fecha').inputValue();
  const otherDate = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
  await tablet.getByLabel('Monto').fill('$5000');
  await tablet.getByLabel('Transferencia').check();
  await tablet.getByLabel('Fecha').fill(otherDate);
  await tablet.getByRole('button', { name: 'Confirmar cobro' }).click();
  await expect(tablet.getByRole('alert').filter({ hasText: 'Revisá el monto.' })).toBeVisible();
  await expect(tablet.getByLabel('Monto')).toHaveValue('$5000');
  await expect(tablet.getByLabel('Transferencia')).toBeChecked();
  await expect(tablet.getByLabel('Fecha')).toHaveValue(otherDate);
  await tablet.getByLabel('Monto').fill('30.000');
  await expect(tablet.getByRole('button', { name: /Confirmar cobro .*30\.000,00/ })).toBeVisible();
  await tablet.getByLabel('Fecha').fill(suggestedDate);
  await tablet.getByRole('button', { name: 'Confirmar cobro' }).click();
  await expect(tablet.getByText(/Comprobante interno de Martina Gómez/)).toBeVisible();

  await expect(tablet.getByRole('status').filter({ hasText: 'Cobro registrado' })).toContainText(
    /30\.000.*Transferencia · /,
  );

  // Hermanos con el mismo teléfono: el aviso de duplicado no borra lo cargado y «Crear igual» abre la ficha nueva.
  await tablet.goto(`${APP}/panel/${slug}/socios/nuevo`);
  await tablet.getByLabel('Nombre y apellido').fill('Lucía Gómez');
  await tablet.getByLabel('Teléfono').fill('11 4444 0001');
  await tablet.getByRole('button', { name: 'Cargar socio' }).click();
  await expect(tablet.getByText('Ya hay una ficha con ese contacto:')).toBeVisible();
  await expect(tablet.getByLabel('Nombre y apellido')).toHaveValue('Lucía Gómez');
  await expect(tablet.getByLabel('Teléfono')).toHaveValue('11 4444 0001');
  // Enter usa el primer botón: tiene que volver a avisar, no crear la ficha salteando el aviso.
  await Promise.all([
    tablet.waitForResponse((res) => res.request().method() === 'POST'),
    tablet.getByLabel('Nombre y apellido').press('Enter'),
  ]);
  await expect(tablet).toHaveURL(/\/socios\/nuevo$/);
  await expect(tablet.getByText('Ya hay una ficha con ese contacto:')).toBeVisible();
  await tablet.getByRole('button', { name: 'Crear igual' }).click();
  await tablet.waitForURL((url) => /\/socios\/[0-9a-f-]{36}$/.test(url.pathname) && url.href !== memberUrl);
  await expect(tablet.getByRole('heading', { level: 1, name: 'Lucía Gómez' })).toBeVisible();

  // Primeros pasos: plan y socio ya tildados.
  await tablet.goto(`${APP}/panel/${slug}`);
  await expect(steps.getByText('2 de 5 listos')).toBeVisible();
  const summary = tablet.getByRole('list', { name: 'Números del mes' });
  await expect(summary.getByRole('listitem')).toHaveCount(4);
  await expect(summary).toContainText('Incluye lo vencido');
  await expect(tablet.getByRole('link', { name: 'Ver reportes' })).toHaveAttribute(
    'href',
    '/panel/' + slug + '/reportes',
  );
  await expect(steps.getByRole('listitem')).toHaveCount(0);
  await steps.locator('summary').click();
  await expect(steps.getByRole('listitem')).toHaveCount(3);

  // Invitación personal.
  await tablet.goto(memberUrl);
  await tablet.getByRole('button', { name: 'Invitar a la app' }).click();
  const invitePath = (await tablet.locator('code.font-mono').filter({ hasText: '/i/' }).textContent())!.trim();
  const inviteUrl = invitePath.startsWith('http') ? invitePath : `${APP}${invitePath}`;

  // El socio se registra desde la invitación y queda vinculado.
  const phoneContext = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true });
  const phone = await phoneContext.newPage();
  const memberEmail = `${unique('socio')}@gymbros.test`;
  await signUp(phone, memberEmail, new URL(inviteUrl).pathname, 'Martina Gómez');
  if (!new URL(phone.url()).pathname.startsWith('/i/')) await phone.goto(inviteUrl);
  await expectAccessible(phone, 'invitación');
  await phone.getByRole('button', { name: 'Aceptar' }).click();
  await phone.waitForURL((url) => !url.pathname.startsWith('/i/'));

  // Ve su cuota, pagada.
  await phone.goto(`${APP}/cuotas`);
  await expect(phone.getByRole('region', { name: 'Gimnasio E2E' }).getByRole('listitem')).toContainText('Pagada');
  await expectAccessible(phone, 'cuotas del socio');
  // Portal: el gimnasio activo siempre a la vista y las tres acciones.
  await phone.goto(`${APP}/inicio`);
  await expect(phone.getByRole('banner')).toContainText('Gimnasio E2E');
  await expect(phone.getByRole('link', { name: /Mostrar carnet/ })).toBeVisible();
  await expect(phone.getByRole('link', { name: 'Mis cuotas' })).toBeVisible();
  await expect(phone.getByRole('link', { name: /Cómo renovar/ })).toBeVisible();
  await expect(phone.getByRole('region', { name: 'Tu cuota' })).toContainText('No tenés cuotas pendientes.');
  await expectAccessible(phone, 'inicio del socio');
  await phone.getByRole('link', { name: /Mostrar carnet/ }).click();
  await expect(phone).toHaveURL(/\/carnet$/);
  await expect(phone.getByRole('banner')).toContainText('Gimnasio E2E');
  await expect(phone.getByRole('article', { name: /Carnet de Martina Gómez en Gimnasio E2E/ })).toBeVisible();
  await expectAccessible(phone, 'carnet del socio');

  // Check-in: la tablet muestra el QR; el socio abre el link que trae ese QR.
  await tablet.goto(`${APP}/panel/${slug}/checkin`);
  await expect(tablet.getByAltText('Código QR para el check-in')).toBeVisible();
  // El QR es una imagen: el token se pide igual que el kiosco (issue_checkin_token) con la sesión del dueño.
  const ownerApi = userClient();
  await ownerApi.auth.signInWithPassword({ email: ownerEmail, password });
  const factors = await ownerApi.auth.mfa.listFactors();
  await ownerApi.auth.mfa.challengeAndVerify({ factorId: factors.data!.totp[0].id, code: await totpCode(secret) });
  const branch = await ownerApi.from('gym_branches').select('id').limit(1).single();
  const issued = await rpc<{ token: string }>(ownerApi, 'issue_checkin_token', { p_branch_id: branch.data!.id });

  await phone.goto(`${APP}/c/${issued.token}`);
  await expect(phone.getByRole('heading', { name: '¡Bienvenido!' })).toBeVisible();
  await expect(phone.getByText(/Nueva insignia · 1 entrenamiento/)).toBeVisible();
  await expect(phone.getByRole('dialog')).toHaveCount(0);
  await expectAccessible(phone, 'check-in del socio');
  // La tablet muestra el ingreso (consulta cada 2 s).
  await expect(tablet.getByText('Martina Gómez')).toBeVisible({ timeout: 15_000 });
  await expect(tablet.getByText('Al día')).toBeVisible();

  await phone.getByRole('link', { name: 'Ir a mi inicio' }).click();
  const festejo = phone.getByRole('dialog', { name: '¡Entrenamientos!' });
  await expect(festejo).toContainText('1 entrenamiento');
  await expectAccessible(phone, 'festejo de insignia');
  await festejo.getByRole('button', { name: '¡Vamos!' }).click();
  await expect(festejo).toBeHidden();

  await phoneContext.close();
  await tabletContext.close();
});

// 15/11: un plan se puede asignar desde hasta 3 meses atrás (antes, 31 días): el socio que pagó el 2 y se carga el 15.
test('el dueño asigna un plan con fecha de hace 45 días', async ({ page }) => {
  const owner = await createOwnerWithGym('Atrasado');
  const member = await rpc<{ gym_member_id: string }>(owner.client, 'create_gym_member', {
    p_gym_id: owner.gymId,
    p_display_name: 'Marta Ríos',
    p_phone_encrypted: 'v1:k:n:c:t',
    p_phone_hmac: randomBytes(32).toString('hex'),
    p_phone_hint: '1234',
  });
  const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

  await signInApp(page, owner, `/panel/${owner.slug}`);
  await page.goto(`${APP}/panel/${owner.slug}/socios/${member.gym_member_id}`);
  const start = page.getByLabel('Desde');
  await expect(page.getByText('Puede ser de hasta 3 meses atrás')).toBeVisible();
  // Más de 3 meses: el navegador no deja mandarlo (y la base lo vuelve a frenar).
  await start.fill(daysAgo(100));
  expect(await start.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);

  const [y, m, d] = daysAgo(45).split('-');
  await start.fill(`${y}-${m}-${d}`);
  await page.getByRole('button', { name: 'Asignar plan' }).click();
  await expect(page.getByText(`Activo · desde ${d}/${m}/${y}`)).toBeVisible();
  await expectAccessible(page, 'ficha: plan asignado con fecha atrasada');
});

// P1-04 y P1-07: desde la ficha se pausa y se reanuda el plan, y se anula un pago (la cuota vuelve a deber).
test('el dueño pausa y reanuda el plan y anula un pago desde la ficha', async ({ page }) => {
  const owner = await createOwnerWithGym('Ajustes');
  const member = await rpc<{ gym_member_id: string }>(owner.client, 'create_gym_member', {
    p_gym_id: owner.gymId,
    p_display_name: 'Lucas Pereyra',
    // El teléfono es obligatorio; acá no se descifra nunca, alcanza con la forma.
    p_phone_encrypted: 'v1:k:n:c:t',
    p_phone_hmac: randomBytes(32).toString('hex'),
    p_phone_hint: '1234',
  });
  const memberUrl = `${APP}/panel/${owner.slug}/socios/${member.gym_member_id}`;

  await signInApp(page, owner, `/panel/${owner.slug}`);
  await page.goto(memberUrl);
  await page.getByRole('button', { name: 'Asignar plan' }).click();
  await expect(page.getByText(/activo · desde/i)).toBeVisible();
  await page.goto(`${APP}/panel/${owner.slug}/cobros/registrar?socio=${member.gym_member_id}`);
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 667 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByLabel('Efectivo').check();
    await page.getByLabel('Monto').focus();
    for (const key of ['Tab', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Tab']) {
      await page.keyboard.press(key);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const field = document.activeElement!;
            const rect = field.getBoundingClientRect();
            return field.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
          }),
        )
        .toBe(true);
    }
    await expect(page.locator('input[name=paidAt]')).toBeFocused();
  }
  await page.getByLabel('Efectivo').check();
  await page.getByRole('button', { name: 'Confirmar cobro' }).click();
  await expect(page.getByText(/Comprobante interno de Lucas Pereyra/)).toBeVisible();
  await page.goto(memberUrl);
  await expect(page.getByRole('list', { name: 'Cuotas' }).getByText('pagada', { exact: true })).toBeVisible();

  // Con la cuota del período ya paga, pausar desde hoy se frena: el socio pagaría un mes que no usa.
  // Las acciones del plan están plegadas: se abre la fila y se completa dentro de ella.
  const pause = page.locator('details', { hasText: 'Pausar el plan' });
  await pause.locator('summary').click();
  // 20 días: una pausa sobre la renovación más corta que medio período se rechaza antes (PAUSE_TOO_SHORT).
  const until = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
  await pause.getByLabel('Vuelve el', { exact: true }).fill(until);
  await pause.getByRole('button', { name: 'Pausar', exact: true }).click();
  await expect(
    page.getByText('Hay una cuota pagada dentro de esas fechas. Hacé que la pausa arranque después.'),
  ).toBeVisible();
  // Una pausa que empieza mañana no toca esa cuota: queda programada y se quita con "Reanudar".
  await pause.getByLabel('Desde', { exact: true }).fill(new Date(Date.now() + 864e5).toISOString().slice(0, 10));
  await pause.getByLabel('Vuelve el', { exact: true }).fill(until);
  await pause.getByRole('button', { name: 'Pausar', exact: true }).click();
  await expect(page.getByText(/Pausado desde el \d{2}\/\d{2}\/\d{4} · vuelve el \d{2}\/\d{2}\/\d{4}/)).toBeVisible();
  await page.getByRole('button', { name: 'Reanudar' }).click();
  await expect(page.getByText('Pausar el plan')).toBeVisible();
  await expect(page.getByText(/Pausado desde/)).toHaveCount(0);

  // Anular el pago: pide confirmación y motivo; la cuota vuelve a quedar abierta.
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByText('Anular', { exact: true }).click();
  await page.getByLabel('Motivo para anular el pago').fill('Cobro cargado por error (E2E)');
  await page.getByRole('button', { name: 'Anular pago' }).click();
  await expect(page.getByText('Anulado', { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Cuotas' }).getByText('abierta', { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Cuotas' }).getByText('pagada', { exact: true })).toHaveCount(0);
});
