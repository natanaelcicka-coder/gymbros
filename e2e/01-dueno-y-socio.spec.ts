// T51 flujos 1 y 2: el dueño se da de alta desde la landing, activa el MFA, crea el gimnasio, un plan
// y un socio, le asigna el plan y le cobra; después lo invita, el socio se registra, ve su cuota y
// hace el check-in por QR (dos navegadores: la tablet del kiosco y el celular del socio).
import { expect, test, type Browser, type Page } from '@playwright/test';
import { APP, expectAccessible, linkFromMail, rpc, totpCode, unique, userClient } from './ayuda';

const password = 'clave-de-prueba-123';

/** Alta por pantalla: signup → mail de Mailpit → onboarding. Devuelve en qué página quedó. */
async function signUp(page: Page, email: string, next: string, name: string) {
  await page.goto(`${APP}/signup?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: /crear/i }).click();
  await expect(page.getByRole('status')).toContainText('te mandamos un link');

  await page.goto(await linkFromMail(email, '/auth/confirm'));
  await page.waitForURL(/\/onboarding/);
  await expectAccessible(page, 'onboarding');
  await page.getByLabel('Tu nombre').fill(name);
  await page.getByLabel('Teléfono').fill('11 5555 0' + Math.floor(100 + Math.random() * 899));
  await page.locator('input[name=adult]').check();
  await page.locator('input[name=acceptTerms]').check();
  await page.getByRole('button', { name: /continuar|guardar|listo/i }).click();
  await page.waitForURL((url) => url.pathname !== '/onboarding');
}

test('dueño de punta a punta y socio con check-in por QR', async ({ browser }: { browser: Browser }) => {
  const tabletContext = await browser.newContext();
  const tablet = await tabletContext.newPage();
  const ownerEmail = `${unique('dueno')}@gymbros.test`;

  // Landing → "Soy dueño" lleva al alta con destino al gimnasio nuevo.
  await tablet.goto(APP);
  await expectAccessible(tablet, 'landing');
  await expect(tablet.locator('a[href="/signup?next=/panel/nuevo"]').first()).toBeVisible();

  await signUp(tablet, ownerEmail, '/panel/nuevo', 'Dueña E2E');

  // MFA obligatorio antes de crear el gimnasio.
  await tablet.waitForURL(/\/seguridad\/mfa\?next=%2Fpanel%2Fnuevo|\/seguridad\/mfa\?next=\/panel\/nuevo/);
  await tablet.getByRole('button', { name: 'Mostrar el código QR' }).click();
  const secret = (await tablet.locator('code.font-mono').textContent())!.trim();
  await expectAccessible(tablet, 'alta del MFA');
  await tablet.getByLabel('Código de 6 números').fill(await totpCode(secret));
  await tablet.getByRole('button', { name: 'Verificar' }).click();

  // Gimnasio.
  await tablet.waitForURL(`${APP}/panel/nuevo`);
  const slug = unique('e2e');
  await tablet.getByLabel('Nombre del gimnasio').fill('Gimnasio E2E');
  await tablet.getByLabel('Dirección en la app').fill(slug);
  await tablet.getByLabel('Primera sucursal').fill('Central');
  await tablet.getByRole('button', { name: /crear/i }).click();
  await tablet.waitForURL(`${APP}/panel/${slug}`);
  await expect(tablet.getByText('Pendiente')).toHaveCount(4);
  await expectAccessible(tablet, 'primeros pasos');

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
  await expect(tablet.getByText(/activo · desde/)).toBeVisible();
  await expect(tablet.getByRole('cell', { name: 'abierta' })).toBeVisible();
  await tablet.goto(`${APP}/panel/${slug}/cobros/registrar?socio=${memberId}`);
  await expect(tablet.getByText(/Deuda total: \$\s?30\.000/)).toBeVisible();
  await expectAccessible(tablet, 'registrar cobro');
  await tablet.getByRole('button', { name: 'Confirmar cobro' }).click();
  await expect(tablet.getByText(/Comprobante interno de Martina Gómez/)).toBeVisible();

  // Primeros pasos: plan y socio ya tildados.
  await tablet.goto(`${APP}/panel/${slug}`);
  await expect(tablet.getByText('Listo')).toHaveCount(2);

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
  await expect(phone.getByRole('listitem').filter({ hasText: 'Gimnasio E2E' })).toContainText('(pagada)');
  await expectAccessible(phone, 'cuotas del socio');
  await phone.goto(`${APP}/inicio`);
  await expect(phone.getByText('Gimnasio E2E')).toBeVisible();
  await expectAccessible(phone, 'inicio del socio');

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
  await expectAccessible(phone, 'check-in del socio');
  // La tablet muestra el ingreso (consulta cada 2 s).
  await expect(tablet.getByText('Martina Gómez')).toBeVisible({ timeout: 15_000 });
  await expect(tablet.getByText('Al día')).toBeVisible();

  await phoneContext.close();
  await tabletContext.close();
});
