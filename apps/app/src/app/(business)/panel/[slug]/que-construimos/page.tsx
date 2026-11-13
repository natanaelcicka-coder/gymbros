import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { gymToday } from '@gymbros/core';
import { PlanGate } from '@/components/plan-gate';
import { ERROR_MESSAGES } from '@/lib/errors';
import { canUse } from '@/lib/gym-plan';
import { createClient } from '@/lib/supabase/server';
import { SUPPORT_EMAIL } from '@/lib/support';
import { getGymPlan } from '@/server/gym-plan';
import { getWorkspaces } from '@/server/workspaces';
import { VoteButton } from './vote-button';

export const metadata: Metadata = { title: 'Qué construimos después' };

const VOTES_PER_QUARTER = 3;

/** "2026-Q4", como lo guarda cast_roadmap_vote (trimestre del día del gimnasio). */
function quarterOf(date: string) {
  return `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`;
}

export default async function RoadmapPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const plan = await getGymPlan(gym.gym_id);
  const heading = <h1 className="text-2xl font-semibold">Qué construimos después</h1>;
  if (!canUse(plan, 'roadmap_votes')) {
    return (
      <div className="grid gap-4">
        {heading}
        <PlanGate plan={plan} feature="roadmap_votes" slug={slug} isOwner />
      </div>
    );
  }

  const supabase = await createClient();
  const [options, votes] = await Promise.all([
    supabase.from('roadmap_options').select('id, title, description').order('sort_order'),
    supabase
      .from('roadmap_votes')
      .select('option_id')
      .eq('gym_id', gym.gym_id)
      .eq('quarter', quarterOf(gymToday())),
  ]);
  const voted = new Set((votes.data ?? []).map((v) => v.option_id));
  const left = Math.max(0, VOTES_PER_QUARTER - voted.size);

  return (
    <div className="grid max-w-2xl gap-4">
      <div className="grid gap-1">
        {heading}
        <p className="text-sm text-muted-foreground">
          Votá las ideas que más te sirven. Tenés 3 votos por trimestre. Los votos nos guían, pero no son un compromiso:
          no prometemos fechas ni que todas se construyan.
        </p>
      </div>

      {options.error || votes.error ? (
        <p role="alert" className="text-sm text-destructive">
          No pudimos traer las ideas. Recargá la página para probar de nuevo.
        </p>
      ) : (
        <>
          <p role="status" className="text-sm font-medium">
            Te quedan {left} de {VOTES_PER_QUARTER} votos este trimestre.
            {left === 0 && ` ${ERROR_MESSAGES.VOTES_EXHAUSTED}`}
          </p>
          {(options.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no hay ideas para votar. Volvé en unos días.</p>
          ) : (
            <ul className="grid gap-3">
              {(options.data ?? []).map((option) => (
                <li key={option.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3">
                  <div className="grid min-w-0 flex-1 gap-1">
                    <p className="break-words font-medium">{option.title}</p>
                    {option.description && (
                      <p className="break-words text-sm text-muted-foreground">{option.description}</p>
                    )}
                  </div>
                  <VoteButton
                    gymId={gym.gym_id}
                    optionId={option.id}
                    title={option.title}
                    voted={voted.has(option.id)}
                    disabled={left === 0}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <p className="text-sm">
        ¿Tenés otra idea?{' '}
        <a
          className="font-medium underline underline-offset-4"
          href={`mailto:${SUPPORT_EMAIL}?subject=Idea%20para%20GymBrOS`}
        >
          Escribinos
        </a>
      </p>
    </div>
  );
}
