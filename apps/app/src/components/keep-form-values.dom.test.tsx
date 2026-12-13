// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Auditoría 4 (#4): React 19 resetea un <form action> cuando la acción termina, también con error. Acá la Server
// Action falla de verdad (mock) y se mira que la casilla o el select conserven lo que eligió la persona, y que el
// reintento mande eso mismo.
const { fail, preview, actions } = vi.hoisted(() => {
  const fail = vi.fn(
    async (_prev: unknown, _data: FormData): Promise<{ error?: string; ok?: boolean }> => ({
      error: 'No se pudo guardar.',
    }),
  );
  const preview = vi.fn(async (_prev: unknown, data: FormData) => ({
    preview: [{ plan_id: 'p1', plan_name: 'Musculación', old_amount: '10000.00', new_amount: '10800.00' }],
    params: { percent: String(data.get('percent')), roundTo: String(data.get('roundTo')), validFrom: '2026-12-20' },
  }));
  const actions = (...names: string[]) => Object.fromEntries(names.map((name) => [name, fail]));
  return { fail, preview, actions };
});

vi.mock('@/server/actions/invites', () => actions('requestJoinAction'));
vi.mock('@/server/actions/gym-public', () =>
  actions('requestJoinByHandleAction', 'setHandleAction', 'updatePublicProfileAction', 'uploadLogoAction', 'removeLogoAction'),
);
vi.mock('@/server/actions/auto-rules', () => actions('saveAutoRuleAction'));
vi.mock('@/server/actions/plans', () => ({
  ...actions('createPlanAction', 'scheduleIncreaseAction'),
  previewIncreaseAction: preview,
}));
vi.mock('@/server/actions/profile', () =>
  actions('changePhoneAction', 'savePreferencesAction', 'savePushSubscriptionAction', 'updateNameAction'),
);
vi.mock('@/server/actions/gyms', () =>
  actions('createBranchAction', 'updateBranchAction', 'updateGymAction', 'updateGymSettingsAction'),
);
vi.mock('@/server/actions/owner-report', () => actions('saveReportFrequencyAction', 'saveReportSubscriptionAction'));

import { RequestJoinForm } from '@/app/j/[token]/request-form';
import { JoinFromSearch } from '@/app/(athlete)/buscar/join-form';
import { RuleForm } from '@/app/(business)/panel/[slug]/avisos-automaticos/rule-form';
import { CreatePlanForm, IncreaseForm } from '@/app/(business)/panel/[slug]/planes/plan-forms';
import { PreferencesForm } from '@/app/(athlete)/perfil/settings-forms';
import { BranchForm, SettingsForm } from '@/app/(business)/panel/[slug]/configuracion/forms';
import { PublicProfileForm } from '@/app/(business)/panel/[slug]/configuracion/public-profile-forms';
import { FrequencyForm, SubscriptionForm } from '@/app/(business)/panel/[slug]/reportes/informe/report-forms';

const GYM = '00000000-0000-0000-0000-000000000001';

beforeEach(() => {
  fail.mockClear();
  preview.mockClear();
});
afterEach(cleanup);

/** Envía, espera el error de la acción y devuelve lo que se mandó. */
async function submitAndFail(user: ReturnType<typeof userEvent.setup>, button: string | RegExp, calls = 1) {
  await user.click(screen.getByRole('button', { name: button }));
  await screen.findByText('No se pudo guardar.');
  expect(fail).toHaveBeenCalledTimes(calls);
  return fail.mock.lastCall![1];
}

const checkbox = (name: string | RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const combobox = (name: string | RegExp) => screen.getByRole<HTMLSelectElement>('combobox', { name });

describe('las casillas y selects conservan lo elegido cuando la acción devuelve un error', () => {
  it('pedir ingreso por link: «Compartir mi teléfono» destildada sigue destildada y el reintento no lo comparte', async () => {
    const user = userEvent.setup();
    render(<RequestJoinForm token="tok" />);
    await user.click(checkbox(/Compartir mi teléfono/));

    expect((await submitAndFail(user, 'Pedir ingreso')).get('sharePhone')).toBeNull();
    expect(checkbox(/Compartir mi teléfono/).checked).toBe(false);
    expect((await submitAndFail(user, 'Pedir ingreso', 2)).get('sharePhone')).toBeNull();
  });

  it('pedir ingreso desde el buscador: la casilla del teléfono no se vuelve a tildar', async () => {
    const user = userEvent.setup();
    render(<JoinFromSearch slug="gym-norte" gymName="Gym Norte" />);
    await user.click(checkbox(/Compartir mi teléfono/));

    expect((await submitAndFail(user, 'Pedir unirme')).get('sharePhone')).toBeNull();
    expect(checkbox(/Compartir mi teléfono/).checked).toBe(false);
  });

  it('aviso automático: «Activada» apagada sigue apagada', async () => {
    const user = userEvent.setup();
    render(
      <RuleForm
        gymId={GYM}
        rule="inactive"
        enabled
        days={7}
        message="Hola {nombre}, hace {dias} días que no venís."
        before="Avisar a los"
        after="días sin venir"
      />,
    );
    await user.click(checkbox('Activada'));

    expect((await submitAndFail(user, 'Guardar')).get('enabled')).toBeNull();
    expect(checkbox('Activada').checked).toBe(false);
  });

  it('crear plan: el período y el vencimiento elegidos no vuelven a los sugeridos', async () => {
    const user = userEvent.setup();
    render(<CreatePlanForm gymId={GYM} slug="gym-norte" />);
    await user.type(screen.getByRole('textbox', { name: 'Nombre del plan' }), 'Pase libre');
    await user.selectOptions(combobox('Período'), 'week');
    await user.selectOptions(combobox('Vencimiento'), 'fixed_day');
    await user.type(screen.getByRole('textbox', { name: 'Precio' }), '15000');

    const sent = await submitAndFail(user, 'Crear plan');
    expect([sent.get('periodUnit'), sent.get('anchor')]).toEqual(['week', 'fixed_day']);
    expect(combobox('Período').value).toBe('week');
    expect(combobox('Vencimiento').value).toBe('fixed_day');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Nombre del plan' }).value).toBe('Pase libre');

    // Si se creó, sí se vacía: un segundo clic no crea el mismo plan.
    fail.mockImplementationOnce(async () => ({ ok: true }));
    await user.click(screen.getByRole('button', { name: 'Crear plan' }));
    await screen.findByText('Plan creado.');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Nombre del plan' }).value).toBe('');
    expect(combobox('Período').value).toBe('month');
  });

  it('aumento de precios: la vista previa conserva los planes tildados y «Avisar a los socios» destildada no avisa', async () => {
    const user = userEvent.setup();
    render(<IncreaseForm gymId={GYM} slug="gym-norte" plans={[{ id: 'p1', name: 'Musculación' }]} today="2026-12-13" />);
    await user.click(checkbox('Musculación'));
    await user.selectOptions(combobox('Redondear a'), '500');
    await user.type(screen.getByLabelText('Desde'), '2026-12-20');
    await user.click(screen.getByRole('button', { name: 'Ver la vista previa' }));
    await screen.findByRole('checkbox', { name: /Avisar a los socios/ });
    expect(checkbox('Musculación').checked).toBe(true);
    expect(combobox('Redondear a').value).toBe('500');

    await user.click(checkbox(/Avisar a los socios/));
    expect((await submitAndFail(user, 'Confirmar el aumento')).get('notify')).toBeNull();
    expect(checkbox(/Avisar a los socios/).checked).toBe(false);
  });

  it('perfil: las preferencias de aviso quedan como las dejó la persona', async () => {
    const user = userEvent.setup();
    render(<PreferencesForm emailEnabled pushEnabled={false} motivationEnabled />);
    await user.click(checkbox('Avisos por email'));
    await user.click(checkbox('Avisos en el celular'));

    const sent = await submitAndFail(user, 'Guardar preferencias');
    expect([sent.get('emailEnabled'), sent.get('pushEnabled')]).toEqual([null, 'on']);
    expect(checkbox('Avisos por email').checked).toBe(false);
    expect(checkbox('Avisos en el celular').checked).toBe(true);
  });

  it('configuración: el tipo de recargo elegido no vuelve al guardado', async () => {
    const user = userEvent.setup();
    render(
      <SettingsForm
        gymId={GYM}
        slug="gym-norte"
        settings={{
          grace_days: 5,
          due_soon_days: 3,
          invoice_lead_days: 5,
          late_fee_type: 'none',
          late_fee_value: '0',
          late_fee_percent_base: 'invoice',
          late_fee_after_days: 10,
          inactivity_alert_days: 14,
        }}
      />,
    );
    await user.selectOptions(combobox('Tipo'), 'percent');
    const onBalance = screen.getByRole('radio', { name: 'Lo que el socio todavía debe' }) as HTMLInputElement;
    await user.click(onBalance);

    const sent = await submitAndFail(user, 'Guardar');
    expect([sent.get('lateFeeType'), sent.get('lateFeePercentBase')]).toEqual(['percent', 'balance']);
    expect(combobox('Tipo').value).toBe('percent');
    expect(onBalance.checked).toBe(true);
  });

  it('configuración: la sede desactivada sigue desactivada', async () => {
    const user = userEvent.setup();
    render(<BranchForm branch={{ id: 'b1', name: 'Centro', address: null, active: true }} slug="gym-norte" />);
    await user.click(checkbox('Activa'));

    expect((await submitAndFail(user, 'Guardar sede')).get('active')).toBeNull();
    expect(checkbox('Activa').checked).toBe(false);
  });

  it('configuración: las casillas del buscador quedan como las dejó el dueño', async () => {
    const user = userEvent.setup();
    render(<PublicProfileForm gymId={GYM} slug="gym-norte" city="Palermo" listed joinFromSearch={false} />);
    await user.click(checkbox(/Aparecer en el buscador/));
    await user.click(checkbox(/Recibir pedidos de ingreso/));

    const sent = await submitAndFail(user, 'Guardar');
    expect([sent.get('listed'), sent.get('joinFromSearch')]).toEqual([null, 'on']);
    expect(checkbox(/Aparecer en el buscador/).checked).toBe(false);
    expect(checkbox(/Recibir pedidos de ingreso/).checked).toBe(true);
  });

  it('informe: la frecuencia elegida no vuelve a la guardada', async () => {
    const user = userEvent.setup();
    render(<FrequencyForm gymId={GYM} frequency="weekly" />);
    await user.selectOptions(combobox('Frecuencia'), 'off');

    expect((await submitAndFail(user, 'Guardar frecuencia')).get('frequency')).toBe('off');
    expect(combobox('Frecuencia').value).toBe('off');
  });

  it('informe: «Recibirlo en mi email» destildada sigue destildada', async () => {
    const user = userEvent.setup();
    render(<SubscriptionForm gymId={GYM} enabled />);
    await user.click(checkbox('Recibirlo en mi email'));

    expect((await submitAndFail(user, 'Guardar')).get('enabled')).toBeNull();
    expect(checkbox('Recibirlo en mi email').checked).toBe(false);
  });
});
