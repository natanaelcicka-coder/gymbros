import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AUTO_RULE_DEFAULTS, type AutoRule } from '@gymbros/core';
import { Card, CardContent, CardHeader, CardTitle } from '@gymbros/ui';
import { BetaBadge } from '@/components/beta-badge';
import { PlanGate } from '@/components/plan-gate';
import { canUse } from '@/lib/gym-plan';
import { createClient } from '@/lib/supabase/server';
import { getGymPlan } from '@/server/gym-plan';
import { getWorkspaces } from '@/server/workspaces';
import { RuleForm } from './rule-form';

export const metadata: Metadata = { title: 'Avisos automáticos' };

const CARDS: { rule: AutoRule; title: string; before: string; after: string }[] = [
  { rule: 'inactive', title: 'Socio que no viene', before: 'Avisar a los', after: 'días sin venir' },
  {
    rule: 'welcome',
    title: 'Socio nuevo que todavía no vino',
    before: 'Avisar a los',
    after: 'días del alta, si todavía no vino',
  },
];

export default async function AutoRulesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const plan = await getGymPlan(gym.gym_id);
  const heading = (
    <h1 className="flex items-center gap-2 text-2xl font-semibold">
      Avisos automáticos {plan?.features.auto_rules?.beta && <BetaBadge />}
    </h1>
  );
  if (!canUse(plan, 'auto_rules')) {
    return (
      <div className="grid gap-4">
        {heading}
        <PlanGate plan={plan} feature="auto_rules" slug={slug} isOwner />
      </div>
    );
  }

  const supabase = await createClient();
  const [rules, settings] = await Promise.all([
    supabase.from('gym_auto_rules').select('rule, enabled, days, message').eq('gym_id', gym.gym_id),
    supabase.from('gym_settings').select('due_soon_days').eq('gym_id', gym.gym_id).maybeSingle(),
  ]);
  const saved = new Map((rules.data ?? []).map((row) => [row.rule, row]));

  return (
    <div className="grid max-w-2xl gap-6">
      <div className="grid gap-2">
        {heading}
        <p className="text-sm text-muted-foreground">
          Salen solos por la campanita, el email y el celular. Cada socio recibe como mucho uno por semana, solo de 9 a
          21, y nunca si su plan está en pausa o dado de baja. El socio puede apagarlos desde su perfil.
        </p>
      </div>

      {rules.error ? (
        <p role="alert" className="text-sm text-destructive">
          No pudimos traer tus avisos automáticos. Recargá la página para probar de nuevo.
        </p>
      ) : (
        CARDS.map((card) => {
          // Sin fila la regla está apagada: el formulario arranca con el texto y los días por defecto.
          const row = saved.get(card.rule);
          return (
            <Card key={card.rule}>
              <CardHeader>
                <CardTitle>{card.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <RuleForm
                  gymId={gym.gym_id}
                  rule={card.rule}
                  enabled={row?.enabled ?? false}
                  days={row?.days ?? AUTO_RULE_DEFAULTS[card.rule].days}
                  message={row?.message ?? AUTO_RULE_DEFAULTS[card.rule].message}
                  before={card.before}
                  after={card.after}
                />
              </CardContent>
            </Card>
          );
        })
      )}

      <Card>
        <CardHeader>
          <CardTitle>La cuota vence en N días</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <p>Siempre activo: es un aviso de cuenta y el socio no lo puede apagar.</p>
          <p>
            {settings.data
              ? `Hoy sale ${settings.data.due_soon_days} días antes.`
              : 'No pudimos traer cuántos días antes sale.'}{' '}
            <Link className="underline underline-offset-4" href={`/panel/${slug}/configuracion`}>
              Cambialo en Configuración
            </Link>
            .
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
