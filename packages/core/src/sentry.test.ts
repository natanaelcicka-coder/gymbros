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

  it('tapa el token en la ruta que guarda el servidor y en la invitación a una cadena', () => {
    const token = 'b'.repeat(64);
    const event = scrubSentryEvent({
      contexts: { nextjs: { request_path: `/i/${token}?x=1`, router_path: '/i/[token]' } },
    });
    expect(event.contexts).toEqual({ nextjs: { request_path: '/i/:token', router_path: '/i/[token]' } });
    expect(scrubBreadcrumb({ category: 'navigation', data: { to: `/cadena/aceptar/${token}` } })?.data).toEqual({
      to: '/cadena/aceptar/:token',
    });
  });

  it('en los clics no quedan los textos de los atributos (alt con nombres)', () => {
    const crumb = scrubBreadcrumb({
      category: 'ui.click',
      message: 'div.card > img.avatar[alt="Foto de "Juan" [Pérez]"] > span[title="Carnet de Juan en Gym"]',
    });
    expect(crumb?.message).toBe('div.card > img.avatar');
    expect(scrubBreadcrumb({ category: 'ui.click', message: 'button#guardar.btn' })?.message).toBe(
      'button#guardar.btn',
    );
  });
});
