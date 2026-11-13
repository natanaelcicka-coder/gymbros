import { describe, expect, it } from 'vitest';
import { scrubBreadcrumb, scrubSentryEvent } from './sentry';

describe('Sentry sin datos personales', () => {
  it('del request queda solo la URL sin query, y del usuario solo el id', () => {
    const event = scrubSentryEvent({
      request: {
        url: 'https://app.gymbros.ar/panel/gym/socios?q=Juan#top',
        data: { phone: '1155556666' },
        cookies: { sb: 'token' },
        headers: { authorization: 'Bearer x' },
        query_string: 'q=Juan',
      },
      user: { id: 'u-1', email: 'a@b.com', ip_address: '1.2.3.4', username: 'Juan' },
    });
    expect(event.request).toEqual({ url: 'https://app.gymbros.ar/panel/gym/socios' });
    expect(event.user).toEqual({ id: 'u-1' });
  });

  it('borra los console.log y saca la query de las navegaciones', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'Juan 1155556666' })).toBeNull();
    expect(scrubBreadcrumb({ category: 'navigation', data: { from: '/a?x=1', to: '/b?next=/c' } })).toEqual({
      category: 'navigation',
      data: { from: '/a', to: '/b' },
    });
    const event = scrubSentryEvent({
      breadcrumbs: [{ category: 'console' }, { category: 'fetch', data: { url: '/api?y=2' } }],
    });
    expect(event.breadcrumbs).toEqual([{ category: 'fetch', data: { url: '/api' } }]);
  });

  it('tapa el token de los links de invitación, de ingreso y del QR', () => {
    const token = 'a'.repeat(64);
    expect(scrubSentryEvent({ request: { url: `https://app.gymbros.ar/i/${token}?x=1` } }).request).toEqual({
      url: 'https://app.gymbros.ar/i/:token',
    });
    for (const path of ['/c/', '/j/', '/equipo/aceptar/']) {
      expect(scrubBreadcrumb({ category: 'navigation', data: { to: `${path}${token}` } })?.data).toEqual({
        to: `${path}:token`,
      });
    }
    expect(scrubBreadcrumb({ category: 'navigation', data: { to: '/inicio' } })?.data).toEqual({ to: '/inicio' });
  });
});
