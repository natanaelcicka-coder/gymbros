import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { renderReportPdf } = await import('./report-pdf');

const report = {
  collected: '210000.00',
  collected_by_method: { transfer: '105000.00', cash: '105000.00' },
  invoiced: '140000.00',
  pending_total: '140000.00',
  overdue_total: '70000.00',
  overdue_members: 2,
  overdue_rate: '25.0',
  new_members: 8,
  ended_memberships: 0,
  checkins: 0,
  active_members: 8,
};

const pages = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0;

describe('renderReportPdf', () => {
  it('arma un PDF de una sola hoja A4 con la tipografía y el logo de la marca', async () => {
    const pdf = await renderReportPdf({
      gymName: 'Iron Club Palermo',
      from: '2026-11-01',
      to: '2026-11-15',
      report,
      issuedAt: new Date('2026-11-15T12:00:00Z'),
    });
    const raw = pdf.toString('latin1');
    expect(raw.startsWith('%PDF-')).toBe(true);
    expect(pages(pdf)).toBe(1);
    expect(raw).toMatch(/\/MediaBox \[0 0 595\.28\d* 841\.89\d*\]/); // A4
    expect(raw).toMatch(/\/BaseFont \/[A-Z]{6}\+Novaform/);
  });

  it('sin cobros también sale en una hoja', async () => {
    const pdf = await renderReportPdf({
      gymName: 'Un gimnasio con un nombre bastante largo para ver que no rompe la hoja',
      from: '2026-10-01',
      to: '2026-10-31',
      report: { ...report, collected: '0.00', collected_by_method: {}, overdue_rate: null },
      issuedAt: new Date('2026-11-15T12:00:00Z'),
    });
    expect(pages(pdf)).toBe(1);
  });
});
