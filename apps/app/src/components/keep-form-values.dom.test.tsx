// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Auditoría 4 (#4): React 19 resetea un <form action> cuando la acción termina, también con error. Acá la Server
// Action falla de verdad (mock) y se mira que la casilla o el select conserven lo que eligió la persona, y que el
// reintento mande eso mismo.
const { fail, preview, actions } = vi.hoisted(() => {
  const fail = vi.fn(async (_prev: unknown, _data: FormData): Promise<{ error?: string; ok?: boolean }> => ({
    error: 'No se pudo guardar.',
  }));
  const preview = vi.fn(async (_prev: unknown, data: FormData) => ({
    preview: [{ plan_id: 'p1', plan_name: 'Musculación', old_amount: '10000.00', new_amount: '10800.00' }],
    params: { percent: String(data.get('percent')), roundTo: String(data.get('roundTo')), validFrom: '2026-12-20' },
  }));
  const actions = (...names: string[]) => Object.fromEntries(names.map((name) => [name, fail]));
  return { fail, preview, actions };
});

vi.mock('@/server/actions/invites', () => actions('requestJoinAction', 'resolveJoinRequestAction'));
vi.mock('@/server/actions/gym-public', () =>
  actions(
    'requestJoinByHandleAction',
    'setHandleAction',
    'updatePublicProfileAction',
    'uploadLogoAction',
    'removeLogoAction',
  ),
);
vi.mock('@/server/actions/auto-rules', () => actions('saveAutoRuleAction'));
vi.mock('@/server/actions/plans', () => ({
  ...actions(
    'createPlanAction',
    'scheduleIncreaseAction',
    'planRowAction',
    'movePlanMembersAction',
    'editPlanAction',
    'setPlanPriceAction',
  ),
  previewIncreaseAction: preview,
}));
vi.mock('@/server/actions/profile', () =>
  actions(
    'changePhoneAction',
    'savePreferencesAction',
    'savePushSubscriptionAction',
    'updateNameAction',
    'completeOnboarding',
  ),
);
vi.mock('@/server/actions/gyms', () =>
  actions('createBranchAction', 'updateBranchAction', 'updateGymAction', 'updateGymSettingsAction'),
);
vi.mock('@/server/actions/owner-report', () => actions('saveReportFrequencyAction', 'saveReportSubscriptionAction'));
vi.mock('@/server/actions/chains', () =>
  actions(
    'createChainAction',
    'leaveChainAction',
    'resolveGymInviteAction',
    'setShareLevelAction',
    'addOwnGymAction',
    'cancelChainGymInviteAction',
    'closeChainAction',
    'inviteChainStaffAction',
    'inviteGymAction',
    'removeGymAction',
    'renameChainAction',
    'revokeChainStaffAction',
    'revokeChainStaffInviteAction',
    'setChainStaffAccessAction',
  ),
);
vi.mock('@/server/actions/staff', () =>
  actions('changeRoleAction', 'inviteStaffAction', 'revokeInviteAction', 'revokeStaffAction'),
);
vi.mock('@/server/actions/memberships', () =>
  actions(
    'adjustInvoiceAction',
    'assignPlanAction',
    'cancelMembershipAction',
    'clearPauseAction',
    'endFreePassAction',
    'grantFreePassAction',
    'pauseMembershipAction',
    'voidInvoiceAction',
  ),
);
vi.mock('@/server/actions/payments', () => actions('voidPaymentAction'));
vi.mock('@/server/actions/transfers', () => actions('cancelTransferAction', 'requestTransferAction'));
vi.mock('@/server/actions/auth', () => actions('signUp'));

import { RequestJoinForm } from '@/app/j/[token]/request-form';
import { JoinFromSearch } from '@/app/(athlete)/buscar/join-form';
import { RuleForm } from '@/app/(business)/panel/[slug]/avisos-automaticos/rule-form';
import { CreatePlanForm, IncreaseForm } from '@/app/(business)/panel/[slug]/planes/plan-forms';
import { PreferencesForm } from '@/app/(athlete)/perfil/settings-forms';
import { BranchForm, SettingsForm } from '@/app/(business)/panel/[slug]/configuracion/forms';
import { PublicProfileForm } from '@/app/(business)/panel/[slug]/configuracion/public-profile-forms';
import { FrequencyForm, SubscriptionForm } from '@/app/(business)/panel/[slug]/reportes/informe/report-forms';
import { GymInviteForm, LeaveChainForm, ShareLevelForm } from '@/app/(business)/panel/[slug]/cadena/gym-chain-forms';
import { InviteStaffForm, StaffRow } from '@/app/(business)/panel/[slug]/equipo/staff-forms';
import { PlanRowActions } from '@/app/(business)/panel/[slug]/planes/plan-row-actions';
import { EditPlanForm } from '@/app/(business)/panel/[slug]/planes/[planId]/edit-forms';
import {
  AssignPlanForm,
  InvoiceActions,
  MembershipActions,
} from '@/app/(business)/panel/[slug]/socios/[id]/membership-forms';
import { TransferMember } from '@/app/(business)/panel/[slug]/socios/[id]/transfer-member';
import { JoinRequestRow } from '@/app/(business)/panel/[slug]/solicitudes/request-forms';
import { SignUpForm } from '@/app/(public)/signup/signup-form';
import { AddOwnGymForm, ChainStaffRow, CloseChainForm, InviteChainStaffForm } from '@/app/cadena/[id]/chain-forms';
import { OnboardingForm } from '@/app/onboarding/onboarding-form';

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
const radio = (name: string | RegExp) => screen.getByRole<HTMLInputElement>('radio', { name });
const textbox = (name: string | RegExp) => screen.getByRole<HTMLInputElement>('textbox', { name });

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
    render(
      <IncreaseForm gymId={GYM} slug="gym-norte" plans={[{ id: 'p1', name: 'Musculación' }]} today="2026-12-13" />,
    );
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

describe('los formularios que quedaban pendientes también conservan lo elegido', () => {
  it('cadena, invitación de un gimnasio: el nivel elegido no vuelve al sugerido y viaja con el botón tocado', async () => {
    const user = userEvent.setup();
    render(<GymInviteForm inviteId="i1" chainName="Iron Fit" suggested="members" />);
    await user.click(radio(/Números de socios \+ cobros/));

    const sent = await submitAndFail(user, 'Aceptar');
    expect([sent.get('shareLevel'), sent.get('decision')]).toEqual(['members_money', 'accept']);
    expect(radio(/Números de socios \+ cobros/).checked).toBe(true);
    expect((await submitAndFail(user, 'Aceptar', 2)).get('shareLevel')).toBe('members_money');
  });

  it('cadena, qué le mostrás: el nivel elegido no vuelve al guardado', async () => {
    const user = userEvent.setup();
    render(<ShareLevelForm gymId={GYM} current="members_money" />);
    await user.click(radio(/^Números de socios(?! \+)/));

    expect((await submitAndFail(user, 'Guardar')).get('shareLevel')).toBe('members');
    expect(radio(/^Números de socios(?! \+)/).checked).toBe(true);
    expect((await submitAndFail(user, 'Guardar', 2)).get('shareLevel')).toBe('members');
  });

  it('cadena, salir: la confirmación tildada sigue tildada', async () => {
    const user = userEvent.setup();
    render(<LeaveChainForm gymId={GYM} chainName="Iron Fit" />);
    await user.click(checkbox(/Quiero sacar mi gimnasio/));

    expect((await submitAndFail(user, 'Salir de la cadena')).get('confirm')).toBe('on');
    expect(checkbox(/Quiero sacar mi gimnasio/).checked).toBe(true);
    expect((await submitAndFail(user, 'Salir de la cadena', 2)).get('confirm')).toBe('on');
  });

  it('equipo, invitar: el rol elegido no vuelve a Recepción; si la invitación sale, se vacía', async () => {
    const user = userEvent.setup();
    render(<InviteStaffForm gymId={GYM} slug="gym-norte" limitText={null} />);
    await user.type(textbox('Email de la persona'), 'profe@example.com');
    await user.selectOptions(combobox('Rol'), 'trainer');

    expect((await submitAndFail(user, 'Invitar')).get('role')).toBe('trainer');
    expect(combobox('Rol').value).toBe('trainer');
    expect(textbox('Email de la persona').value).toBe('profe@example.com');
    expect((await submitAndFail(user, 'Invitar', 2)).get('role')).toBe('trainer');

    // Si salió, sí se vacía: un segundo clic no invita otra vez a la misma persona.
    fail.mockImplementationOnce(async () => ({ ok: true }));
    await user.click(screen.getByRole('button', { name: 'Invitar' }));
    await screen.findByText('Invitación enviada.');
    expect(textbox('Email de la persona').value).toBe('');
    expect(combobox('Rol').value).toBe('reception');
  });

  it('equipo, cambiar el rol: el rol elegido no vuelve al actual', async () => {
    const user = userEvent.setup();
    render(<StaffRow gymId={GYM} slug="gym-norte" staffId="s1" name="Ana" role="reception" isSelf={false} />);
    await user.selectOptions(combobox('Rol'), 'owner');

    expect((await submitAndFail(user, 'Guardar')).get('role')).toBe('owner');
    expect(combobox('Rol').value).toBe('owner');
    expect((await submitAndFail(user, 'Guardar', 2)).get('role')).toBe('owner');
  });

  it('planes, pasar socios: el plan de destino elegido sigue elegido', async () => {
    const user = userEvent.setup();
    render(
      <PlanRowActions
        gymId={GYM}
        slug="gym-norte"
        plan={{ id: 'p1', name: 'Musculación', description: null, active: true }}
        inUse
        activeMembers={3}
        targets={[
          { id: 'p2', name: 'Pase libre', price: null },
          { id: 'p3', name: 'Funcional', price: null },
        ]}
      />,
    );
    await user.click(screen.getByRole('button', { name: /Pasar socios a otro plan/ }));
    await user.selectOptions(combobox(/Pasar los socios/), 'p3');

    expect((await submitAndFail(user, 'Confirmar')).get('toPlanId')).toBe('p3');
    expect(combobox(/Pasar los socios/).value).toBe('p3');
    expect((await submitAndFail(user, 'Confirmar', 2)).get('toPlanId')).toBe('p3');
  });

  it('planes, editar: el período elegido no vuelve al guardado', async () => {
    const user = userEvent.setup();
    render(
      <EditPlanForm
        gymId={GYM}
        slug="gym-norte"
        plan={{ id: 'p1', name: 'Musculación', description: '', periodUnit: 'month', periodCount: 1 }}
        inUse={false}
      />,
    );
    await user.selectOptions(combobox('Período'), 'week');

    expect((await submitAndFail(user, 'Guardar cambios')).get('periodUnit')).toBe('week');
    expect(combobox('Período').value).toBe('week');
    expect((await submitAndFail(user, 'Guardar cambios', 2)).get('periodUnit')).toBe('week');
  });

  it('ficha, asignar plan: el plan elegido no vuelve al primero; si se asignó, se vacía', async () => {
    const user = userEvent.setup();
    render(
      <AssignPlanForm
        gymId={GYM}
        slug="gym-norte"
        memberId="m1"
        plans={[
          { id: 'p1', name: 'Musculación' },
          { id: 'p2', name: 'Funcional' },
        ]}
        today="2026-12-13"
      />,
    );
    await user.selectOptions(combobox('Plan'), 'p2');

    expect((await submitAndFail(user, 'Asignar plan')).get('planId')).toBe('p2');
    expect(combobox('Plan').value).toBe('p2');
    expect((await submitAndFail(user, 'Asignar plan', 2)).get('planId')).toBe('p2');

    fail.mockImplementationOnce(async () => ({ ok: true }));
    await user.click(screen.getByRole('button', { name: 'Asignar plan' }));
    await screen.findByText('Listo.');
    expect(combobox('Plan').value).toBe('p1');
  });

  it('ficha, pase libre: la duración elegida no vuelve a 1 mes', async () => {
    const user = userEvent.setup();
    render(
      <MembershipActions
        gymId={GYM}
        slug="gym-norte"
        memberId="m1"
        membershipId="ms1"
        paused={false}
        freePass={false}
        today="2026-12-13"
      />,
    );
    await user.click(screen.getByText('Dar pase libre', { selector: 'span' }));
    await user.selectOptions(combobox('Duración'), '3');

    expect((await submitAndFail(user, 'Dar pase libre')).get('months')).toBe('3');
    expect(combobox('Duración').value).toBe('3');
    expect((await submitAndFail(user, 'Dar pase libre', 2)).get('months')).toBe('3');
  });

  it('ficha, ajustar cuota: «Corrección» no vuelve a «Descuento»; si se aplicó, se vacía', async () => {
    const user = userEvent.setup();
    render(<InvoiceActions gymId={GYM} slug="gym-norte" memberId="m1" invoiceId="inv1" />);
    await user.click(screen.getByText('Ajustar'));
    await user.selectOptions(combobox('Ajuste'), 'correction');
    await user.type(textbox('Monto'), '1000');
    await user.type(textbox('Motivo'), 'Faltó la matrícula');

    expect((await submitAndFail(user, 'Aplicar ajuste')).get('kind')).toBe('correction');
    expect(combobox('Ajuste').value).toBe('correction');
    expect((await submitAndFail(user, 'Aplicar ajuste', 2)).get('kind')).toBe('correction');

    // Aplicado, se vacía: un segundo clic no suma el mismo ajuste dos veces.
    fail.mockImplementationOnce(async () => ({ ok: true }));
    await user.click(screen.getByRole('button', { name: 'Aplicar ajuste' }));
    await screen.findByText('Listo.');
    expect(textbox('Monto').value).toBe('');
    expect(combobox('Ajuste').value).toBe('discount');
  });

  it('ficha, pasar a otro gimnasio: el destino y «El socio lo pidió» siguen elegidos', async () => {
    const user = userEvent.setup();
    render(
      <TransferMember
        gymId={GYM}
        slug="gym-norte"
        memberId="m1"
        memberName="Ana"
        linked={false}
        active
        hasActivePlan={false}
        targets={[
          { gym_id: 'g2', name: 'Iron Sur' },
          { gym_id: 'g3', name: 'Iron Oeste' },
        ]}
        pending={null}
      />,
    );
    await user.click(screen.getByText('Pasar a otro gimnasio de la cadena'));
    await user.selectOptions(combobox('Gimnasio de destino'), 'g3');
    await user.click(checkbox('El socio lo pidió'));

    const sent = await submitAndFail(user, 'Pasar ahora');
    expect([sent.get('toGymId'), sent.get('staffDeclared')]).toEqual(['g3', 'on']);
    expect(combobox('Gimnasio de destino').value).toBe('g3');
    expect(checkbox('El socio lo pidió').checked).toBe(true);
    expect((await submitAndFail(user, 'Pasar ahora', 2)).get('toGymId')).toBe('g3');
  });

  it('solicitudes: la ficha a vincular no vuelve a «Crear ficha nueva»', async () => {
    const user = userEvent.setup();
    render(
      <JoinRequestRow
        gymId={GYM}
        slug="gym-norte"
        requestId="r1"
        name="Ana"
        phoneHint={null}
        suggestions={[{ gym_member_id: 'm9', display_name: 'Ana Pérez', same_phone: false }]}
      />,
    );
    await user.selectOptions(combobox(/Vincular a una ficha/), 'm9');

    const sent = await submitAndFail(user, 'Aprobar');
    expect([sent.get('linkMemberId'), sent.get('action')]).toEqual(['m9', 'approve']);
    expect(combobox(/Vincular a una ficha/).value).toBe('m9');
    // Sin el arreglo, el reintento creaba una ficha nueva en vez de vincular la que se eligió.
    expect((await submitAndFail(user, 'Aprobar', 2)).get('linkMemberId')).toBe('m9');
  });

  it('crear cuenta: los términos aceptados siguen tildados y el email queda', async () => {
    const user = userEvent.setup();
    render(<SignUpForm next="/inicio" />);
    await user.type(textbox('Email'), 'ana@example.com');
    await user.type(screen.getByLabelText('Contraseña'), 'una-clave-larga');
    await user.click(checkbox(/Acepto los/));

    expect((await submitAndFail(user, 'Crear cuenta')).get('acceptTerms')).toBe('on');
    expect(checkbox(/Acepto los/).checked).toBe(true);
    expect(textbox('Email').value).toBe('ana@example.com');
    expect((await submitAndFail(user, 'Crear cuenta', 2)).get('acceptTerms')).toBe('on');
  });

  it('primer ingreso: «mayor de 18» y los términos siguen tildados', async () => {
    const user = userEvent.setup();
    render(<OnboardingForm next="/inicio" termsVersion="1" privacyVersion="1" termsAccepted={false} />);
    await user.type(textbox('Tu nombre'), 'Ana');
    await user.type(textbox('Teléfono'), '11 5555 5555');
    await user.click(checkbox(/Soy mayor de 18/));
    await user.click(checkbox(/Acepto los/));

    const sent = await submitAndFail(user, 'Continuar');
    expect([sent.get('adult'), sent.get('acceptTerms')]).toEqual(['on', 'on']);
    expect(checkbox(/Soy mayor de 18/).checked).toBe(true);
    expect(checkbox(/Acepto los/).checked).toBe(true);
    expect((await submitAndFail(user, 'Continuar', 2)).get('adult')).toBe('on');
  });

  it('cadena, sumar un gimnasio propio: el elegido no vuelve al primero', async () => {
    const user = userEvent.setup();
    render(
      <AddOwnGymForm
        chainId="c1"
        gyms={[
          { gym_id: 'g1', name: 'Iron Norte' },
          { gym_id: 'g2', name: 'Iron Sur' },
        ]}
      />,
    );
    await user.selectOptions(combobox('Gimnasio'), 'g2');

    expect((await submitAndFail(user, 'Sumar a la cadena')).get('gymId')).toBe('g2');
    expect(combobox('Gimnasio').value).toBe('g2');
    expect((await submitAndFail(user, 'Sumar a la cadena', 2)).get('gymId')).toBe('g2');
  });

  it('cadena, invitar a una persona: rol, «Algunos» y las sedes tildadas siguen; si sale, se vacía', async () => {
    const user = userEvent.setup();
    render(<InviteChainStaffForm chainId="c1" gyms={[{ gym_id: 'g1', name: 'Iron Norte' }]} />);
    await user.type(textbox('Email de la persona'), 'socio@example.com');
    await user.selectOptions(combobox('Rol'), 'owner');
    await user.click(radio('Algunos'));
    await user.click(checkbox('Iron Norte'));

    const sent = await submitAndFail(user, 'Invitar');
    expect([sent.get('role'), sent.get('access'), sent.get('gymIds')]).toEqual(['owner', 'some', 'g1']);
    expect(combobox('Rol').value).toBe('owner');
    expect(radio('Algunos').checked).toBe(true);
    expect(checkbox('Iron Norte').checked).toBe(true);
    expect((await submitAndFail(user, 'Invitar', 2)).get('gymIds')).toBe('g1');

    fail.mockImplementationOnce(async () => ({ ok: true }));
    await user.click(screen.getByRole('button', { name: 'Invitar' }));
    await screen.findByText(/Invitación enviada/);
    expect(textbox('Email de la persona').value).toBe('');
    expect(combobox('Rol').value).toBe('supervisor');
    expect(radio(/^Todos/).checked).toBe(true);
    expect(screen.queryByRole('checkbox', { name: 'Iron Norte' })).toBeNull();
  });

  it('cadena, acceso de una persona: el rol y las sedes elegidas no vuelven a las guardadas', async () => {
    const user = userEvent.setup();
    render(
      <ChainStaffRow
        chainId="c1"
        userId="u1"
        gyms={[
          { gym_id: 'g1', name: 'Iron Norte' },
          { gym_id: 'g2', name: 'Iron Sur' },
        ]}
        role="supervisor"
        allGyms={false}
        gymIds={['g1']}
      />,
    );
    await user.selectOptions(combobox('Rol'), 'owner');
    await user.click(checkbox('Iron Norte'));
    await user.click(checkbox('Iron Sur'));

    const sent = await submitAndFail(user, 'Guardar acceso');
    expect([sent.get('role'), sent.getAll('gymIds')]).toEqual(['owner', ['g2']]);
    expect(combobox('Rol').value).toBe('owner');
    expect([checkbox('Iron Norte').checked, checkbox('Iron Sur').checked]).toEqual([false, true]);
    expect((await submitAndFail(user, 'Guardar acceso', 2)).getAll('gymIds')).toEqual(['g2']);
  });

  it('cadena, cerrar: la confirmación tildada sigue tildada', async () => {
    const user = userEvent.setup();
    render(<CloseChainForm chainId="c1" name="Iron Fit" />);
    await user.click(checkbox(/Quiero cerrar Iron Fit/));

    expect((await submitAndFail(user, 'Cerrar la cadena')).get('confirm')).toBe('on');
    expect(checkbox(/Quiero cerrar Iron Fit/).checked).toBe(true);
    expect((await submitAndFail(user, 'Cerrar la cadena', 2)).get('confirm')).toBe('on');
  });
});
