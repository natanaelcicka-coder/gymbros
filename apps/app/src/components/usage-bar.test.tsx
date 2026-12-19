import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/gym-plan', () => import('../lib/gym-plan'));
const { UsageBar } = await import('./usage-bar');

const near = 'Estás cerca del límite de 10 personas del plan Estándar.';
const html = (used: number, overText?: string) =>
  renderToStaticMarkup(<UsageBar used={used} max={10} label="Uso" nearText={near} overText={overText} />);

describe('UsageBar', () => {
  it('lejos del tope no avisa; desde el 90 % dice que está cerca', () => {
    expect(html(8)).not.toContain('límite');
    expect(html(9)).toContain(near);
  });

  it('en el tope ya no dice «cerca»', () => {
    expect(html(10)).toContain('Llegaste al límite de 10 personas del plan Estándar.');
    expect(html(10)).not.toContain('cerca');
  });

  it('pasado del tope nunca dice «cerca»', () => {
    expect(html(12)).not.toContain('cerca');
    expect(html(12, 'Tenés más personas en el equipo de las que permite el plan Estándar.')).not.toContain('cerca');
  });

  it('pasado del tope usa overText, o el del tope si no hay', () => {
    expect(html(12, 'Tenés más de lo que permite el plan.')).toContain('Tenés más de lo que permite el plan.');
    expect(html(12)).toContain('Llegaste al límite');
  });
});
