// "Mi progreso": una persona nueva elige su figura en el alta, acepta el consentimiento, carga dos mediciones,
// ajusta la forma de su figura, ve el recordatorio y el historial, borra una y deja de usar la función.
// La figura no se cambia después: ni desde Ajustes ni llamando a la RPC.
// Otra persona no ve nada de la primera,
// ni siquiera pegando su cifrado en la cuenta propia.
import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { APP, createAccount, expectAccessible, rpc, service, signInApp, unique, userClient } from './ayuda';

// Fechas de negocio en la zona del gimnasio: cerca de medianoche UTC ya es otro día.
const daysAgo = (days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(
    new Date(Date.now() - days * 864e5),
  );
const shown = (iso: string) => iso.split('-').reverse().join('/');

test('el socio carga sus medidas, ve su historial y nadie más las ve', async ({ page, browser }) => {
  const email = `${unique('progreso')}@gymbros.test`;
  const password = randomBytes(12).toString('base64url');
  const created = await service().auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;

  // Alta: sin perfil, cualquier pantalla del socio manda al onboarding, que pide la figura.
  await signInApp(page, { email, password }, '/progreso');
  await page.waitForURL(/\/onboarding/);
  await page.getByLabel('Tu nombre').fill('Martina Progreso');
  await page.getByLabel('Teléfono').fill('11 5555 0' + Math.floor(100 + Math.random() * 899));
  await page.getByRole('radio', { name: 'Femenino' }).check();
  await page.locator('input[name=adult]').check();
  await page.locator('input[name=acceptTerms]').check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.waitForURL((url) => url.pathname !== '/onboarding');

  // La figura ya está elegida: lo primero que ve es el consentimiento.
  await page.goto(`${APP}/progreso`);
  await expect(page.getByRole('heading', { name: 'Mi progreso' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Elegí tu figura' })).toHaveCount(0);
  await expect(page.getByText('ni tu gimnasio ni el equipo de GymBrOS las ven en sus paneles')).toBeVisible();
  // Sin nada guardado no hay nada que borrar.
  const withdraw = page.getByRole('button', { name: 'Dejar de usar Mi progreso y borrar mis medidas' });
  await expect(withdraw).toHaveCount(0);
  await expectAccessible(page, 'mi progreso: consentimiento');
  await page.getByRole('button', { name: 'Acepto y empiezo' }).click();

  await expect(page.getByRole('heading', { name: 'Mis medidas' })).toBeVisible();
  await expect(page.getByText('Todavía no guardaste ninguna medición')).toBeVisible();
  // La figura quedó fija en el alta: Ajustes no ofrece cambiarla, solo dejar de usar la función.
  await expect(page.getByRole('region', { name: 'Ajustes' }).getByRole('button')).toHaveText([
    'Dejar de usar Mi progreso y borrar mis medidas',
  ]);
  // Sin ninguna medición guardada no hay con qué comparar, y los números son de ejemplo: sin categoría de IMC.
  await expect(page.getByRole('button', { name: 'Superpuesto' })).toBeDisabled();
  await expect(page.getByText('Son valores de ejemplo')).toBeVisible();
  await expect(page.getByText('Valor de ejemplo')).toBeVisible();
  // Los campos son controlados: se espera a que la pantalla esté viva antes de escribir.
  await page.waitForLoadState('networkidle');

  const weight = page.getByRole('textbox', { name: 'Peso' });
  const date = page.getByLabel('Fecha de la medición');
  const note = page.getByLabel('Nota (opcional)');
  const save = page.getByRole('button', { name: 'Guardar medición' });
  const saved = page.getByRole('status').filter({ hasText: 'Medición guardada.' });
  const replaces = page.getByText('si guardás, la reemplazás');
  // Cada deslizador tiene nombre propio, con su zona: no hace falta buscar primero el grupo.
  const armMuscle = page.getByRole('slider', { name: 'Músculo de brazos', exact: true });
  // "Más partes": un control por parte, con nombre propio. Con la figura femenina también está el busto.
  const glutes = page.getByRole('slider', { name: 'Tamaño de los glúteos', exact: true });
  await expect(page.getByRole('slider', { name: 'Tamaño del busto', exact: true })).toBeVisible();
  const due = page.getByText('Toca actualizar tus medidas');
  const rows = page.locator('tbody tr');
  // El IMC en pantalla: el número que sigue a la etiqueta en el mosaico.
  const bmi = page.locator('dt', { hasText: 'IMC' }).locator('xpath=following-sibling::dd[1]');

  // Primero una vieja, de hace 45 días: 162 cm (la altura de ejemplo) y 70 kg. Queda como estado inicial.
  const before = daysAgo(45);
  await expect(date).toHaveValue(daysAgo(0));
  await date.fill(before);
  await weight.fill('70');
  await expect(bmi).toHaveText('26,7');
  await note.fill('Así arranqué');
  await save.click();
  await expect(saved).toBeInViewport();
  await expect(rows).toHaveCount(1);
  // Guardada: la nota se vacía y la fecha vuelve a hoy, para que la carga siguiente no pise la vieja.
  await expect(note).toHaveValue('');
  await expect(date).toHaveValue(daysAgo(0));
  await expect(page.getByText('Valor de ejemplo')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Superpuesto' })).toBeEnabled();
  // "Medición guardada." se va al mover un ajuste y no vuelve con "Volver a normal": ahí no se guardó nada.
  await armMuscle.press('ArrowRight');
  await expect(saved).toHaveCount(0);
  await page.getByRole('button', { name: 'Volver a normal' }).click();
  await expect(armMuscle).toHaveValue('0');
  await expect(saved).toHaveCount(0);

  // Pasó más de un mes: cartel de que toca medirse. Con el recordatorio cada 2 meses, todavía no toca.
  await expect(due).toBeVisible();
  await expect(page.getByText('Tu control era el')).toBeVisible();
  await page.getByRole('button', { name: 'Cada 2 meses' }).click();
  await expect(due).toHaveCount(0);
  await expect(page.getByText('Tu próximo control:')).toBeVisible();
  // El .ics sale con la sesión, con el intervalo elegido y sin datos de la persona.
  const ics = await page.request.get(`${APP}/progreso/recordatorio.ics`);
  expect(ics.status()).toBe(200);
  expect(ics.headers()['content-type']).toMatch(/^text\/calendar/);
  const calendar = await ics.text();
  expect(calendar).toContain('RRULE:FREQ=MONTHLY;INTERVAL=2');
  expect(calendar).not.toMatch(/Martina|arranqué|gymbros\.test/);

  // La de hoy: 64 kg. Recién guardada no avisa que "la reemplazás": no hay nada distinto que guardar.
  await weight.fill('64');
  // Y con más músculo en los brazos: el ajuste de forma se mueve con el teclado y no cambia los números.
  await expect(armMuscle).toHaveAttribute('aria-valuetext', 'Normal');
  await armMuscle.press('ArrowRight');
  await expect(armMuscle).toHaveAttribute('aria-valuetext', 'Más');
  // Y glúteos "Más": tampoco cambia los números.
  await glutes.press('ArrowRight');
  await expect(glutes).toHaveAttribute('aria-valuetext', 'Más');
  await expect(bmi).toHaveText('24,4');
  await save.click();
  await expect(rows).toHaveCount(2);
  await expect(saved).toBeVisible();
  await expect(replaces).toHaveCount(0);
  // El valor real del deslizador, no solo el texto que sale del estado: guardar no lo devuelve al medio.
  await expect(armMuscle).toHaveValue('1');
  await expect(glutes).toHaveValue('1');
  // De la más nueva a la más vieja, con la diferencia contra la anterior.
  await expect(rows.nth(0)).toContainText(shown(daysAgo(0)));
  await expect(rows.nth(0)).toContainText('64,0');
  await expect(rows.nth(0)).toContainText('-6,0');
  await expect(rows.nth(1)).toContainText(shown(before));
  await expect(rows.nth(1)).toContainText('70,0');
  await expect(rows.nth(1)).toContainText('Así arranqué');

  // La forma se guardó con la medición: al recargar sigue en "Más". Cambiarla también avisa que se reemplaza la de hoy.
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(armMuscle).toHaveAttribute('aria-valuetext', 'Más');
  await expect(glutes).toHaveAttribute('aria-valuetext', 'Más');
  await expect(replaces).toHaveCount(0);
  // "Volver a normal" pone en "Normal" también "Más partes".
  await page.getByRole('button', { name: 'Volver a normal' }).click();
  await expect(armMuscle).toHaveAttribute('aria-valuetext', 'Normal');
  await expect(glutes).toHaveAttribute('aria-valuetext', 'Normal');
  await expect(replaces).toBeVisible();
  await armMuscle.press('ArrowRight');
  await glutes.press('ArrowRight');
  await expect(replaces).toHaveCount(0);

  // Cambiar una medida mueve el IMC en el momento, sin guardar; ahí sí avisa que ya hay una medición de hoy.
  await weight.fill('80');
  await expect(bmi).toHaveText('30,5');
  await expect(rows).toHaveCount(2);
  await expect(replaces).toBeVisible();
  await expect(saved).toHaveCount(0);

  // Si el servidor rechaza la medición, ni la nota escrita ni el ajuste de forma se pierden.
  await note.fill('No me pierdas');
  await weight.fill('7');
  await weight.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'Revisá el peso' })).toBeVisible();
  await expect(note).toHaveValue('No me pierdas');
  await expect(armMuscle).toHaveValue('1');
  await expect(rows).toHaveCount(2);
  await note.fill('');
  await weight.fill('64');

  await expectAccessible(page, 'mi progreso');

  // Borrar pide confirmación; "Cancelar" devuelve el foco a "Borrar".
  const remove = page.getByRole('button', { name: `Borrar la medición del ${shown(before)}` });
  await remove.click();
  await expect(page.getByRole('button', { name: 'Sí, borrar' })).toBeFocused();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(remove).toBeFocused();
  await remove.click();
  await page.getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toContainText(shown(daysAgo(0)));
  // El botón se fue con la fila: se avisa qué pasó y el foco queda en el título del historial.
  await expect(
    page.getByRole('status').filter({ hasText: `Borramos la medición del ${shown(before)}.` }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Historial' })).toBeFocused();

  // Aislamiento: la dueña lee su fila; otra persona, con su propia sesión, no lee nada (RLS).
  const mine = userClient();
  expect((await mine.auth.signInWithPassword({ email, password })).error).toBeNull();
  expect((await mine.from('body_measurements').select('id')).data).toHaveLength(1);

  const other = await createAccount('Otra Persona', { mfa: false });
  expect((await other.client.from('body_measurements').select('id')).data).toEqual([]);
  expect((await other.client.from('body_profiles').select('user_id')).data).toEqual([]);

  // Y en su pantalla arranca de cero: elige figura, llega al consentimiento y no hay historial.
  const otherPage = await (await browser.newContext()).newPage();
  await signInApp(otherPage, other, '/progreso');
  await otherPage.goto(`${APP}/progreso`);
  await expect(otherPage.getByRole('heading', { name: 'Elegí tu figura' })).toBeVisible();
  await expect(otherPage.getByRole('heading', { name: 'Historial' })).toHaveCount(0);
  await expect(otherPage.getByText(shown(daysAgo(0)))).toHaveCount(0);
  await expectAccessible(otherPage, 'mi progreso: elegir figura');
  // Después no se puede cambiar: elegirla pide confirmación, con el teclado, y "Volver" deja el foco donde estaba.
  const male = otherPage.getByRole('button', { name: 'Masculino' });
  const confirm = otherPage.getByRole('button', { name: 'Confirmar' });
  await male.click();
  await expect(otherPage.getByText('Elegiste Masculino. Después no se puede cambiar.')).toBeVisible();
  await expect(confirm).toBeFocused();
  await expectAccessible(otherPage, 'mi progreso: confirmar figura');
  await otherPage.getByRole('button', { name: 'Volver' }).click();
  await expect(male).toBeFocused();
  await expect(otherPage.getByRole('heading', { name: 'Antes de empezar' })).toHaveCount(0);
  await male.press('Enter');
  await expect(confirm).toBeFocused();
  await confirm.press('Enter');
  await expect(otherPage.getByRole('heading', { name: 'Antes de empezar' })).toBeVisible();
  await otherPage.getByRole('button', { name: 'Acepto y empiezo' }).click();
  await expect(otherPage.getByText('Todavía no guardaste ninguna medición')).toBeVisible();

  // Ni con su propia sesión, llamando a la RPC: la otra figura da error y la pantalla sigue igual
  // (las medidas de ejemplo de la figura masculina, con el consentimiento dado).
  // En la base el sexo queda solo cifrado (14/12/2026): la columna en claro, vacía.
  const profile = (await other.client.from('body_profiles').select('sex, sex_encrypted').single()).data!;
  expect(profile.sex).toBeNull();
  expect(profile.sex_encrypted).toMatch(/^v1:/);
  expect(profile.sex_encrypted).not.toContain('male');
  const swap = await other.client.rpc('set_my_body_sex', { p_sex_encrypted: 'v1:k1:otra:figura:tag' });
  expect(swap.error?.message).toBe('ALREADY_EXISTS');
  expect((await other.client.from('body_profiles').select('sex_encrypted')).data).toEqual([
    { sex_encrypted: profile.sex_encrypted },
  ]);
  await otherPage.reload();
  await expect(otherPage.getByText('Todavía no guardaste ninguna medición')).toBeVisible();
  await expect(otherPage.getByRole('textbox', { name: 'Altura' })).toHaveValue('175');

  // Aunque consiga el cifrado de la primera (un backup filtrado) y lo cargue en su cuenta, la app no se lo muestra:
  // el cifrado lleva adentro a su dueña. Queda como registro ilegible, y lo puede borrar.
  const stolen = await service()
    .from('body_measurements')
    .select('payload_encrypted')
    .eq('user_id', created.data.user.id)
    .single();
  await rpc(other.client, 'log_my_body_measurement', { p_payload_encrypted: stolen.data!.payload_encrypted });
  await otherPage.reload();
  await expect(otherPage.getByText('No pudimos leer 1 registro.')).toBeVisible();
  await expect(otherPage.getByText('Todavía no guardaste ninguna medición')).toHaveCount(0);
  await expect(otherPage.locator('tbody tr')).toHaveCount(0);
  await expect(otherPage.getByText('64,0')).toHaveCount(0);
  await otherPage.getByRole('button', { name: `Borrar la medición del ${shown(daysAgo(0))}` }).click();
  await otherPage.getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(otherPage.getByText('Todavía no guardaste ninguna medición')).toBeVisible();
  expect((await other.client.from('body_measurements').select('id')).data).toEqual([]);

  // Cambió el texto del consentimiento (otra versión): se vuelve a pedir, y quien no quiera aceptarlo igual
  // puede borrar lo que ya tenía. Retirarlo borra todas las mediciones.
  const stale = await service()
    .from('body_profiles')
    .update({ consent_version: 99 })
    .eq('user_id', created.data.user.id);
  expect(stale.error).toBeNull();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Acepto y empiezo' })).toBeVisible();
  await expect(page.getByText('Ya tenés 1 medición guardada')).toBeVisible();
  await withdraw.click();
  await page.getByRole('button', { name: 'Sí, borrar todo' }).click();
  await expect(page.getByText('Ya tenés 1 medición guardada')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Acepto y empiezo' })).toBeVisible();
  expect((await mine.from('body_measurements').select('id')).data).toEqual([]);
});

test('en el celular, la figura sigue a la vista al cargar y el resultado de guardar se ve', async ({ browser }) => {
  const account = await createAccount('Celular Progreso', { mfa: false });

  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
  const page = await context.newPage();
  await signInApp(page, account, '/progreso');
  await page.goto(`${APP}/progreso`);
  // La figura se elige en la pantalla: la cifra el servidor, así que la prueba no la puede mandar directo a la RPC.
  await page.getByRole('button', { name: 'Masculino' }).click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByRole('heading', { name: 'Antes de empezar' })).toBeVisible();
  await rpc(account.client, 'give_my_body_consent', { p_version: 1 });
  await page.reload();
  await page.waitForLoadState('networkidle');

  // Figura masculina: "Más partes" trae glúteos, cadera y pantorrillas, sin busto.
  await expect(page.getByRole('slider', { name: 'Ancho de la cadera', exact: true })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Tamaño de las pantorrillas', exact: true })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Tamaño del busto' })).toHaveCount(0);

  // En navegadores con WebGL, el simulador trabaja sobre una copia y no deja campos para el guardado.
  if (await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))) {
    const launch = page.getByRole('button', { name: 'Simular peso y grasa' });
    await launch.tap();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('[data-status="ready"]')).toBeVisible();
    // Tras girar, el primer toque debe activar el botón sin esperar a que termine la inercia del navegador.
    const canvas = dialog.locator('canvas');
    const box = (await canvas.boundingBox())!;
    const session = await context.newCDPSession(page);
    const drag = (type: 'touchStart' | 'touchMove', offset: number) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: [{ x: box.x + box.width / 2 + offset, y: box.y + box.height / 2 }],
      });
    await drag('touchStart', -45);
    for (let x = -30; x <= 45; x += 15) await drag('touchMove', x);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await dialog.getByRole('button', { name: 'Perfil' }).tap();
    await expect(dialog.locator('[data-status="ready"]')).toHaveAttribute('data-view', 'side');
    await session.detach();
    await dialog.getByRole('slider', { name: 'Peso simulado' }).fill('110');
    await dialog.getByRole('slider', { name: 'Grasa de abdomen' }).press('ArrowRight');
    await dialog.getByRole('button', { name: 'Comparar' }).tap();
    await expect(dialog.getByText('Simulación', { exact: true })).toBeVisible();
    await expectAccessible(page, 'mi progreso: simulación en celular');
    await page.keyboard.press('Escape');
    await expect(launch).toBeFocused();
    await expect(page.getByRole('textbox', { name: 'Peso' })).toHaveValue('78');
    await expect(page.getByRole('slider', { name: 'Grasa de abdomen' })).toHaveAttribute('aria-valuetext', 'Normal');
  }

  // Con un deslizador del medio en pantalla, la figura (con el IMC encima) sigue a la vista.
  const chest = page.getByRole('textbox', { name: 'Pecho' });
  await chest.scrollIntoViewIfNeeded();
  const live = page.getByText(/^IMC \d+,\d$/);
  await expect(live).toBeInViewport();
  await page.getByRole('textbox', { name: 'Peso' }).fill('90');
  await expect(live).toContainText('IMC 29,4');

  // El resultado va pegado al botón, arriba de la barra de pestañas: no hay que bajar para verlo.
  await chest.scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Guardar medición' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Medición guardada.' })).toBeInViewport();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expectAccessible(page, 'mi progreso en el celular');

  await page.getByRole('textbox', { name: 'Peso' }).fill('20');
  await page.getByRole('textbox', { name: 'Peso' }).press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'Revisá el peso' })).toBeInViewport();
  await context.close();
});
