// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Auditoría 4 (#4): con <form action> React vacía el formulario aunque la acción devuelva error (un código TOTP mal
// tipeado devolvía casillas y selects a su valor inicial). useFormAction lo vacía solo si salió bien.
const { result, actions } = vi.hoisted(() => {
  const result = vi.fn(
    async (_prev: unknown, _data: FormData): Promise<{ error?: string; ok?: string }> => ({
      error: 'El código no es válido.',
    }),
  );
  const actions = (...names: string[]) => Object.fromEntries(names.map((name) => [name, result]));
  return { result, actions };
});

vi.mock('@/server/actions/team', () => actions('setPlatformStaffAction'));
vi.mock('@/server/actions/gyms', () => actions('gymAction'));
vi.mock('@/server/actions/roadmap', () => actions('saveOptionAction'));
vi.mock('@/server/actions/emergency', () => actions('openGrantAction', 'closeGrantAction', 'revealPhoneAction'));
vi.mock('@/server/actions/billing', () => actions('invoiceAction', 'issueInvoiceAction'));

import { PlatformStaffForm } from '@/app/(admin)/equipo/team-form';
import { GymActions } from '@/app/(admin)/gimnasios/[id]/gym-actions';
import { OptionForm } from '@/app/(admin)/votos/option-forms';
import { RevealPhone } from '@/app/(admin)/emergencia/emergency-forms';
import { InvoiceActions } from '@/app/(admin)/facturacion/billing-forms';

const GYM = '00000000-0000-0000-0000-000000000001';

beforeEach(() => result.mockClear());
afterEach(cleanup);

type User = ReturnType<typeof userEvent.setup>;

/** Envía el formulario, espera el error de la acción y devuelve lo que se mandó. */
async function submitAndFail(user: User, form: HTMLElement, button: string | RegExp) {
  await user.click(within(form).getByRole('button', { name: button }));
  await within(form).findByText('El código no es válido.');
  return result.mock.lastCall![1];
}

const formOf = (element: HTMLElement) => element.closest('form')!;
const checkbox = (name: string | RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const combobox = (name: string | RegExp) => screen.getByRole<HTMLSelectElement>('combobox', { name });

describe('Admin: las casillas y selects conservan lo elegido cuando la acción devuelve un error', () => {
  it('equipo: el rol y «Activo» quedan como se eligieron; si sale bien, el formulario se vacía', async () => {
    const user = userEvent.setup();
    render(<PlatformStaffForm />);
    const form = formOf(checkbox('Activo'));
    await user.type(screen.getByRole('textbox', { name: /UUID del usuario/ }), GYM);
    await user.selectOptions(combobox('Rol'), 'finance');
    await user.click(checkbox('Activo'));
    await user.type(screen.getByRole('textbox', { name: /Código de tu app/ }), '123456');

    const sent = await submitAndFail(user, form, 'Guardar acceso');
    expect([sent.get('role'), sent.get('active')]).toEqual(['finance', null]);
    expect(combobox('Rol').value).toBe('finance');
    expect(checkbox('Activo').checked).toBe(false);

    result.mockImplementationOnce(async () => ({ ok: 'Guardado.' }));
    await user.click(screen.getByRole('button', { name: 'Guardar acceso' }));
    await screen.findByRole('status');
    expect(combobox('Rol').value).toBe('support');
    expect(checkbox('Activo').checked).toBe(true);
  });

  it('gimnasio: el grupo beta y el estado elegidos no vuelven a los guardados', async () => {
    const user = userEvent.setup();
    render(
      <GymActions
        gymId={GYM}
        role="superadmin"
        plans={[{ code: 'max', name: 'Max' }]}
        planCode="max"
        status="active"
        trialing={false}
        earlyAccess={false}
        courtesyUntil={null}
        today="2026-12-13"
      />,
    );

    const beta = formOf(checkbox(/acceso anticipado/));
    await user.click(checkbox(/acceso anticipado/));
    await user.type(within(beta).getByRole('textbox', { name: 'Motivo' }), 'Lo pidió el dueño');
    await user.type(within(beta).getByRole('textbox', { name: 'Código de tu app' }), '123456');
    expect((await submitAndFail(user, beta, 'Guardar grupo beta')).get('beta')).toBe('on');
    expect(checkbox(/acceso anticipado/).checked).toBe(true);

    const estado = formOf(combobox('Estado'));
    await user.selectOptions(combobox('Estado'), 'suspended');
    await user.type(within(estado).getByRole('textbox', { name: 'Motivo' }), 'Falta de pago');
    await user.type(within(estado).getByRole('textbox', { name: 'Código de tu app' }), '654321');
    expect((await submitAndFail(user, estado, 'Cambiar estado')).get('estado')).toBe('suspended');
    expect(combobox('Estado').value).toBe('suspended');
  });

  it('votos: la opción desactivada sigue desactivada', async () => {
    const user = userEvent.setup();
    render(<OptionForm option={{ option_id: 'o1', title: 'Rutinas', description: null, active: true }} />);
    const form = formOf(checkbox(/Activa/));
    await user.click(checkbox(/Activa/));
    await user.type(screen.getByRole('textbox', { name: 'Motivo' }), 'Ya está hecha');

    expect((await submitAndFail(user, form, 'Guardar opción')).get('active')).toBeNull();
    expect(checkbox(/Activa/).checked).toBe(false);
  });

  it('emergencia: el acceso elegido para ver el teléfono no vuelve al primero', async () => {
    const user = userEvent.setup();
    render(
      <RevealPhone
        grants={[
          { id: 'g1', gym_name: 'Gym Norte', reason: 'Soporte de cobros' },
          { id: 'g2', gym_name: 'Gym Sur', reason: 'Revisar una ficha' },
        ]}
      />,
    );
    const form = formOf(combobox(/Acceso vigente/));
    await user.selectOptions(combobox(/Acceso vigente/), 'g2');
    await user.type(screen.getByRole('textbox', { name: /Email del usuario/ }), 'socio@example.com');

    expect((await submitAndFail(user, form, 'Ver teléfono')).get('grantId')).toBe('g2');
    expect(combobox(/Acceso vigente/).value).toBe('g2');
  });

  it('facturación: el cobro conserva el medio y el monto, y el reintento manda lo elegido con la misma clave', async () => {
    const user = userEvent.setup();
    render(<InvoiceActions invoiceId={GYM} status="pending" hasPayments={false} />);
    const form = formOf(combobox('Medio de pago'));
    await user.selectOptions(combobox('Medio de pago'), 'cash');
    await user.type(screen.getByRole('textbox', { name: 'Monto cobrado' }), '50000');

    const first = await submitAndFail(user, form, 'Cobrar');
    expect(combobox('Medio de pago').value).toBe('cash');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Monto cobrado' }).value).toBe('50000');

    result.mockImplementationOnce(async () => ({ ok: 'Cobro registrado.' }));
    await user.click(within(form).getByRole('button', { name: 'Cobrar' }));
    await within(form).findByText('Cobro registrado.');
    const retry = result.mock.lastCall![1];
    expect([retry.get('medio'), retry.get('monto')]).toEqual(['cash', '50000']);
    // Misma clave: el reintento tras un error no se cuenta como otro cobro.
    expect(retry.get('clave')).toBe(first.get('clave'));
    expect(combobox('Medio de pago').value).toBe('transfer');
    expect((form.elements.namedItem('clave') as HTMLInputElement).value).not.toBe(first.get('clave'));
  });
});
