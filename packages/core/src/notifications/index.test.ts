import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderEmail, TEMPLATE_NAMES } from './index';

// Si una migración encola un aviso con una plantilla que no existe, el worker falla
// en silencio y el socio no recibe nada: este test lo agarra antes.
const MIGRATIONS = fileURLToPath(new URL('../../../../supabase/migrations', import.meta.url));

describe('plantillas de avisos', () => {
  it('toda plantilla usada en SQL existe y se renderiza', () => {
    const used = new Set<string>();
    for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql'))) {
      const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
      for (const match of sql.matchAll(/'([a-z_]+\.v[0-9]+)'/g)) used.add(match[1]!);
    }

    expect(used.size).toBeGreaterThan(0);
    expect([...used].filter((name) => !TEMPLATE_NAMES.includes(name))).toEqual([]);
    for (const name of used) expect(() => renderEmail(name, {})).not.toThrow();
  });

  it('owner_report.v1: montos en el cuerpo, nunca en el asunto', () => {
    const payload = {
      gym_name: 'Gimnasio Norte',
      slug: 'gimnasio-norte',
      frequency: 'weekly',
      period_start: '2027-04-26',
      period_end: '2027-05-02',
      figures: {
        current: {
          collected: '123456.78',
          pending_total: '5000.00',
          overdue_total: '2000.00',
          overdue_rate: '12.5',
          new_members: 4,
          ended_memberships: 1,
          checkins: 321,
          active_members: 40,
        },
        change: { collected: '12', pending_total: '-5', overdue_total: null, active_members: '0' },
      },
    };
    const msg = renderEmail('owner_report.v1', payload);
    expect(msg.subject).toBe('Tu informe semanal de Gimnasio Norte');
    expect(msg.subject).not.toMatch(/[$\d]/);
    // Intl separa el signo con un espacio duro.
    expect(msg.text).toMatch(/\$\s123\.456,78/);
    expect(msg.text).toContain('Del 26/04/2027 al 02/05/2027.');
    expect(msg.text).toContain('(+12 % contra el período anterior)');
    expect(msg.text).toContain('(-5 %)');
    expect(msg.text).toMatch(/Vencido hoy: \$\s2\.000,00 \(sin dato anterior\)/);
    expect(msg.text).toContain('Socios activos: 40 (0 %).');
    expect(msg.text).toContain('Morosidad: 12,5 % de los socios activos.');
    expect(msg.text).toContain('/panel/gimnasio-norte/reportes/informe');
    expect(renderEmail('owner_report.v1', { ...payload, frequency: 'monthly' }).subject).toBe(
      'Tu informe mensual de Gimnasio Norte',
    );
  });

  it('owner_report.v1: la línea de proyección sale solo con rango', () => {
    const base = { gym_name: 'Gimnasio Norte', slug: 'gimnasio-norte', frequency: 'weekly', figures: {} };
    const line = /Estimación de este mes: entre \$\s1\.520\.000,00 y \$\s1\.680\.000,00 \(no es una promesa\)\./;
    const withRange = renderEmail('owner_report.v1', {
      ...base,
      projection: { min: '1520000.00', max: '1680000.00', pending: '800000.00' },
    });
    expect(withRange.text).toMatch(line);
    expect(withRange.subject).not.toMatch(/[$\d]/);
    const noRange = renderEmail('owner_report.v1', {
      ...base,
      projection: { min: null, max: null, pending: '800000.00' },
    });
    expect(noRange.text).not.toContain('Estimación');
    expect(renderEmail('owner_report.v1', base).text).not.toContain('Estimación');
  });

  it('cash_alert.v1: solo el gimnasio, sin nombres', () => {
    const msg = renderEmail('cash_alert.v1', { gym_name: 'Gimnasio Norte', slug: 'gimnasio-norte', staff: 'Ana' });
    expect(msg.subject).toBe('Hay un patrón para revisar');
    expect(msg.text).toBe('Hay un patrón para revisar en la caja de Gimnasio Norte.');
    expect(msg.html).toContain('/panel/gimnasio-norte/alertas');
    expect(msg.html).not.toContain('Ana');
  });

  it('auto_inactive.v1 y auto_welcome.v1: el texto del dueño, escapado, y el botón a la app', () => {
    const text = '¡Hola Martina! Hace 20 días que no te vemos <b>.';
    const inactive = renderEmail('auto_inactive.v1', { gym_name: 'Gimnasio Norte', text });
    expect(inactive.subject).toBe('Te esperamos en Gimnasio Norte');
    expect(inactive.text).toBe(text);
    expect(inactive.html).toContain('&lt;b&gt;');
    expect(inactive.html).not.toContain('<b>.');
    expect(inactive.html).toContain('/inicio');
    expect(renderEmail('auto_welcome.v1', { gym_name: 'Gimnasio Norte', text }).subject).toBe(
      'Bienvenida a Gimnasio Norte',
    );
  });

  it('passkey_added.v1: texto fijo, sin nada del payload', () => {
    const msg = renderEmail('passkey_added.v1', { friendly_name: 'iPhone de Ana' });
    expect(msg.subject).toBe('Se agregó una llave de acceso a tu cuenta');
    expect(msg.text).toContain('Si fuiste vos, no hagas nada.');
    expect(msg.text).toContain('Perfil > Llaves de acceso');
    expect(msg.text).toContain('cambiá tu contraseña');
    // En la App recuperar la contraseña sí quita las llaves: no se dice lo contrario, y se nombran los dos lugares.
    expect(msg.text).not.toContain('cambiarla sola no quita la llave');
    expect(msg.text).toContain('Configuración en la Admin');
    expect(msg.html).toContain('/perfil');
    expect(msg.text + msg.html).not.toContain('Ana');
  });

  it('falla con una plantilla desconocida', () => {
    expect(() => renderEmail('no_existe.v9', {})).toThrow();
  });
});
