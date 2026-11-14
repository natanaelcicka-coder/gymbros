import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const list = vi.fn();
const listFactors = vi.fn();
const getClaims = vi.fn();
const children = ({ children }: { children?: unknown }) => children;
vi.mock('@/server/guard', () => ({
  requirePlatformStaff: async () => ({
    platformRole: 'superadmin',
    supabase: { auth: { getClaims, mfa: { listFactors }, passkey: { list } } },
  }),
}));
// Sin config de vitest el alias @/ no resuelve: se apunta a los módulos reales.
vi.mock('@/lib/errors', () => import('../../../lib/errors'));
vi.mock('@/components/admin-nav-items', () => import('../../../components/admin-nav-items'));
vi.mock('@/components/admin-ui', () => ({
  Notice: children,
  StatusPill: children,
  // La descripción también se arma: ahí va lo que la sección promete.
  Panel: (p: { title: string; description?: string; children?: unknown }) => [
    `[${p.title}]`,
    p.description,
    p.children,
  ],
  PageHeader: ({ title }: { title: string }) => `<${title}>`,
}));
vi.mock('@/components/theme-select', () => ({ ThemeSelect: ({ current }: { current: string }) => `TEMA:${current}` }));
vi.mock('@/server/theme', () => ({ getTheme: async () => 'dark' }));
vi.mock('@gymbros/ui', () => ({ Button: 'button' }));
vi.mock('./passkeys', () => ({ Passkeys: () => 'LISTA' }));
vi.mock('./account-forms', () => ({
  PasswordForm: ({ email }: { email?: string }) => `CLAVE:${email}`,
  SignOutEverywhere: () => 'TODAS',
}));

const { default: SettingsPage } = await import('./page');
const render = async () => renderToStaticMarkup(await SettingsPage());

beforeEach(() => {
  vi.clearAllMocks();
  getClaims.mockResolvedValue({ data: { claims: { email: 'duenio@gymbros.test' } }, error: null });
  listFactors.mockResolvedValue({
    data: { totp: [{ id: 'f1', status: 'verified', created_at: '2026-11-02T15:00:00Z' }] },
    error: null,
  });
  list.mockResolvedValue({ data: [], error: null });
});

describe('/configuracion', () => {
  it('muestra las seis secciones en orden, con el email de la sesión, el rol en español y el tema', async () => {
    const html = await render();
    const sections = ['Cuenta', 'Apariencia', 'Segundo factor', 'Llaves de acceso', 'Contraseña', 'Sesiones'];
    const positions = sections.map((title) => html.indexOf(`[${title}]`));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(positions).not.toContain(-1);
    expect(html).toContain('&lt;Configuración&gt;');
    expect(html).toContain('duenio@gymbros.test');
    expect(html).toContain('Superadmin');
    expect(html).toContain('TEMA:dark');
    expect(html).toContain('CLAVE:duenio@gymbros.test');
    expect(html).toContain('TODAS');
    expect(html).toContain('LISTA');
  });

  it('segundo factor: activo, con la fecha de alta, y sin botón para quitarlo ni cambiarlo', async () => {
    const html = await render();
    const section = html.slice(html.indexOf('[Segundo factor]'), html.indexOf('[Llaves de acceso]'));
    expect(section).toContain('Activo');
    expect(section).toContain('Lo activaste el 02/11/2026.');
    expect(section).toContain('cada vez que entrás y en las acciones delicadas');
    expect(section).not.toMatch(/<button|<form|<a /);
  });

  it('sesiones: no promete un corte inmediato en los otros dispositivos', async () => {
    const html = await render();
    const section = html.slice(html.indexOf('[Sesiones]'));
    expect(section).toContain('En los otros dispositivos puede tardar hasta una hora en cortarse.');
  });

  it('si no se pudo leer el factor o el email, la pantalla igual se arma', async () => {
    listFactors.mockResolvedValue({ data: null, error: { message: 'crudo' } });
    getClaims.mockResolvedValue({ data: null, error: { message: 'crudo' } });
    const html = await render();
    expect(html).toContain('Activo');
    expect(html).toContain('No pudimos leer tu email.');
    expect(html).not.toMatch(/Lo activaste|crudo/);
  });

  it('con las llaves apagadas en el proyecto dice que no están disponibles, no "probá de nuevo"', async () => {
    list.mockResolvedValue({ data: null, error: { code: 'passkey_disabled', message: 'crudo' } });
    const html = await render();
    expect(html).toContain('Las llaves de acceso todavía no están disponibles.');
    expect(html).not.toMatch(/Probá de nuevo|crudo|LISTA/);
  });

  it('un error desconocido al leer las llaves muestra el texto genérico y nunca el mensaje crudo', async () => {
    list.mockResolvedValue({ data: null, error: { code: 'unexpected_failure', message: 'crudo' } });
    const html = await render();
    expect(html).toContain('No pudimos leer tus llaves de acceso. Probá de nuevo.');
    expect(html).not.toMatch(/crudo|LISTA/);
  });
});
