import { describe, expect, it } from 'vitest';
import { describeNotice, type NoticeRow } from './notices';
import { whatsappUrl } from './whatsapp';

const row = (template: string, payload: Record<string, unknown>, gym_id: string | null = 'g1'): NoticeRow => ({
  id: '00000000-0000-4000-8000-000000000001',
  gym_id,
  template,
  payload,
  read_at: null,
  created_at: '2026-11-13T11:51:00Z',
});
const slugOf = (id: string | null) => (id === 'g1' ? 'grafica-cervus' : null);

describe('avisos', () => {
  it('el pedido de ingreso dice quién y lleva a Solicitudes del gimnasio del aviso', () => {
    const notice = describeNotice(
      row('gym_join_request.v1', { gym_name: 'Grafica Cervus', member_name: 'Lucía' }),
      slugOf,
    );
    expect(notice.detail).toBe('Lucía pidió sumarse a Grafica Cervus. Aceptalo o rechazalo desde Solicitudes.');
    expect(notice.href).toBe('/panel/grafica-cervus/solicitudes');
  });

  it('la insignia nueva dice cuál y lleva a las insignias de Inicio', () => {
    const notice = describeNotice(row('badge_earned.v1', { badge: 'early', level: 5, gym_name: 'Iron' }), slugOf);
    expect(notice.detail).toBe('En Iron: Madrugador: 5 entrenamientos antes de las 8.');
    expect(notice.href).toBe('/inicio#insignias');
    expect(describeNotice(row('badge_earned.v1', { badge: 'x' }), slugOf).detail).toBe('Nueva insignia.');
  });

  it('sin gimnasio conocido no inventa la ruta', () => {
    const notice = describeNotice(row('gym_join_request.v1', {}, 'otro'), slugOf);
    expect(notice.href).toBeNull();
    expect(notice.detail).toMatch(/^Alguien pidió sumarse\./);
  });

  it('un slug raro en el aviso no arma una ruta', () => {
    expect(describeNotice(row('cash_alert.v1', { slug: '../x' }, null), slugOf).href).toBeNull();
    expect(describeNotice(row('cash_alert.v1', { slug: 'mi-gym' }, null), slugOf).href).toBe('/panel/mi-gym/alertas');
  });

  it('las fechas y la plata del aviso se muestran en formato argentino', () => {
    const due = describeNotice(row('invoice_overdue.v1', { gym_name: 'Box', due_date: '2026-11-10' }), slugOf);
    expect(due.detail).toContain('venció el 10/11/2026');
    const price = describeNotice(row('price_increase.v1', { plan_name: 'Mensual', amount: '55000.00' }), slugOf);
    expect(price.detail).toMatch(/Tu plan Mensual pasa a \$\s?55\.000,00 desde la próxima cuota\./);
  });

  it('la invitación solo lleva a una ruta /i/ válida', () => {
    expect(describeNotice(row('member_invite.v1', { path: '/i/abc_123' }), slugOf).href).toBe('/i/abc_123');
    expect(describeNotice(row('member_invite.v1', { path: 'https://x.com' }), slugOf).href).toBeNull();
  });

  it('el aviso de llave de acceso lleva al perfil', () => {
    expect(describeNotice(row('passkey_added.v1', {}), slugOf)).toMatchObject({ href: '/perfil', kind: 'alert' });
  });

  it('el pase a otro gimnasio de la cadena lleva al inicio, donde se acepta', () => {
    const notice = describeNotice(
      row('member_transfer.v1', { from_gym_name: 'Iron Sur', to_gym_name: 'Iron Centro' }),
      slugOf,
    );
    expect(notice).toMatchObject({ title: 'Iron Sur quiere pasarte a Iron Centro', href: '/inicio' });
  });

  it('la invitación a una cadena lleva a Cadena, en el panel del gimnasio invitado', () => {
    const notice = describeNotice(row('chain_gym_invite.v1', { chain_name: 'Iron Fit', gym_name: 'Norte' }), slugOf);
    expect(notice).toMatchObject({ title: 'Te invitaron a la cadena Iron Fit' });
    expect(notice.href).toBe('/panel/grafica-cervus/cadena');
  });

  it('una plantilla desconocida no rompe', () => {
    expect(describeNotice(row('nuevo.v9', {}), slugOf)).toMatchObject({ title: 'Aviso', href: null });
  });
});

describe('WhatsApp', () => {
  it('suma el 9 de los celulares argentinos', () => {
    expect(whatsappUrl('+541168019224')).toBe('https://wa.me/5491168019224');
    expect(whatsappUrl('+54 9 11 6801-9224')).toBe('https://wa.me/5491168019224');
  });
  it('deja como está un número de otro país y rechaza basura', () => {
    expect(whatsappUrl('+59899123456')).toBe('https://wa.me/59899123456');
    expect(whatsappUrl('123')).toBeNull();
  });
});
