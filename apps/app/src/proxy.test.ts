import { describe, expect, it } from 'vitest';
import { isPublic, siteRedirect } from './proxy';

describe('siteRedirect', () => {
  const site = 'https://www.gymbros.ar';
  const app = 'https://app.gymbros.ar';
  const go = (url: string, s = site, a = app) => siteRedirect(new URL(url), s, a)?.toString() ?? null;

  it('en www sirve la portada, lo legal y el túnel de Sentry', () => {
    for (const path of ['/', '/legal/terminos', '/legal/privacidad', '/monitoring']) {
      expect(go(`${site}${path}`), path).toBeNull();
    }
  });

  it('en www manda todo lo demás a la app, con la query', () => {
    expect(go(`${site}/login`)).toBe(`${app}/login`);
    expect(go(`${site}/signup?next=/panel/nuevo`)).toBe(`${app}/signup?next=/panel/nuevo`);
    expect(go(`${site}/panel`)).toBe(`${app}/panel`);
    expect(go(`${site}/legal`)).toBe(`${app}/legal`);
  });

  it('una doble barra no saca del dominio de la app (redirect abierto)', () => {
    expect(go(`${site}//sitio-falso.com/login?x=1`)).toBe(`${app}//sitio-falso.com/login?x=1`);
  });

  it('en la app la raíz va al login y el resto no se toca', () => {
    expect(go(`${app}/`)).toBe(`${app}/login`);
    expect(go(`${app}/inicio`)).toBeNull();
    expect(go(`${app}/legal/terminos`)).toBeNull();
  });

  it('sin la variable, o con el mismo dominio, no redirige nada', () => {
    expect(go(`${site}/login`, '')).toBeNull();
    expect(go('http://localhost:3000/login', '', 'http://localhost:3000')).toBeNull();
    expect(go(`${app}/`, app, app)).toBeNull();
  });

  it('otro dominio (por ejemplo una preview de Vercel) no se toca', () => {
    expect(go('https://gymbros-app-git-x.vercel.app/')).toBeNull();
  });
});

describe('isPublic', () => {
  it('deja pasar sin sesión al worker interno (se autentica con CRON_SECRET)', () => {
    expect(isPublic('/api/internal/deliveries')).toBe(true);
  });

  it('deja ver sin sesión el alta del dueño y las bienvenidas del QR y de la invitación', () => {
    for (const path of ['/empezar', '/j/abc', '/i/abc']) expect(isPublic(path), path).toBe(true);
  });

  it('no abre ninguna otra ruta', () => {
    for (const path of [
      '/api',
      '/api/internal',
      '/api/internalx/deliveries',
      '/api/otra',
      '/panel',
      '/inicio',
      '/inbox',
      '/jx',
    ]) {
      expect(isPublic(path), path).toBe(false);
    }
  });
});
