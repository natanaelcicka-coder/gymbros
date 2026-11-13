import type { Metadata } from 'next';
import { gymToday } from '@gymbros/core';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { EmptyState, Notice, PageHeader, Panel, StatusPill, TableCard } from '@/components/admin-ui';
import { InboxIcon } from '@/components/status-icons';
import { requirePlatformStaff } from '@/server/guard';
import { OptionForm } from './option-forms';

export const metadata: Metadata = { title: 'Votos' };

type Result = {
  option_id: string;
  title: string;
  description: string | null;
  active: boolean;
  sort_order: number;
  votes: number;
};

const QUARTER_RE = /^\d{4}-Q[1-4]$/;
const quarterLabel = (q: string) => `${q.slice(0, 4)} · trimestre ${q.slice(6)}`;

/** El trimestre actual (hora de Buenos Aires) y los 3 anteriores, del más nuevo al más viejo. */
function lastQuarters() {
  const today = gymToday();
  let year = Number(today.slice(0, 4));
  let q = Math.ceil(Number(today.slice(5, 7)) / 3);
  const list: string[] = [];
  for (let i = 0; i < 4; i++) {
    list.push(`${year}-Q${q}`);
    q -= 1;
    if (q === 0) {
      q = 4;
      year -= 1;
    }
  }
  return list;
}

export default async function VotesPage({ searchParams }: { searchParams: Promise<{ trimestre?: string }> }) {
  const { supabase, platformRole } = await requirePlatformStaff();
  const { trimestre } = await searchParams;
  const quarters = lastQuarters();
  const quarter = trimestre && QUARTER_RE.test(trimestre) ? trimestre : quarters[0]!;
  const canSee = platformRole === 'superadmin' || platformRole === 'support';
  const canEdit = platformRole === 'superadmin';

  const { data, error } = canSee
    ? await supabase.rpc('admin_roadmap_results', { p_quarter: quarter })
    : { data: null, error: null };
  const results = (data as unknown as Result[] | null) ?? [];

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Negocio"
        title="Votos"
        description="Cargá entre 5 y 8 opciones. Cada gimnasio Max tiene 3 votos por trimestre."
      />

      {!canSee ? (
        <Notice tone="info">Solo superadmin o soporte ven los votos.</Notice>
      ) : (
        <>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1.5 text-sm font-semibold">
              Trimestre
              <select
                name="trimestre"
                defaultValue={quarter}
                className="h-10 rounded-xl border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {[...new Set([quarter, ...quarters])].map((q) => (
                  <option key={q} value={q}>
                    {quarterLabel(q)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className="h-10 rounded-full border bg-card px-4 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Ver
            </button>
          </form>

          {canEdit ? (
            <Panel title="Nueva opción" description="Hasta 8 activas. Desactivá una para sumar otra.">
              <OptionForm />
            </Panel>
          ) : (
            <Notice tone="info">Solo un superadmin carga y edita las opciones.</Notice>
          )}

          {error ? (
            <Notice tone="danger">No pudimos traer los votos. Recargá la página para probar de nuevo.</Notice>
          ) : results.length === 0 ? (
            <EmptyState icon={<InboxIcon />} title="Todavía no hay opciones">
              {canEdit ? 'Creá la primera arriba.' : 'Cuando un superadmin cargue opciones, aparecen acá.'}
            </EmptyState>
          ) : (
            <TableCard title="Opciones" description={`Votos del ${quarterLabel(quarter)}. Solo conteos, sin gimnasios.`}>
              <TableHeader>
                <TableRow>
                  <TableHead>Opción</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="text-right">Votos</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {results.map((option) => (
                  <TableRow key={option.option_id}>
                    <TableCell className="whitespace-normal">
                      <span className="font-semibold">{option.title}</span>
                      {option.description && (
                        <span className="mt-1 block text-xs text-muted-foreground">{option.description}</span>
                      )}
                      {canEdit && (
                        <details className="mt-2">
                          <summary className="w-fit cursor-pointer text-sm font-semibold underline underline-offset-4">
                            Editar
                          </summary>
                          <div className="mt-3 max-w-md">
                            <OptionForm option={option} />
                          </div>
                        </details>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusPill tone={option.active ? 'success' : 'neutral'}>
                        {option.active ? 'Activa' : 'Inactiva'}
                      </StatusPill>
                    </TableCell>
                    <TableCell className="text-right text-lg font-bold tabular-nums">{option.votes}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </TableCard>
          )}
        </>
      )}
    </div>
  );
}
