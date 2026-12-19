import 'server-only';
import { LANDING_DEFAULT, landingPlan, landingSchema, type LandingContent } from '@gymbros/core';
import type { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

const BUCKET = 'landing';
const DAY = 24 * 60 * 60 * 1000;

/**
 * Lo publicado, o el de fábrica si todavía no se publicó nada.
 * Si la lectura falla o lo publicado no valida, lanza: publicar encima el de fábrica borraría textos y fotos.
 */
export async function readLanding(supabase: Supabase): Promise<LandingContent> {
  const { data, error } = await supabase.storage.from(BUCKET).download('content.json');
  if (error) {
    const notFound = 'statusCode' in error && (error.statusCode === '404' || error.status === 404);
    if (notFound) return LANDING_DEFAULT;
    throw new Error('No pudimos leer la landing publicada.');
  }
  return landingSchema.parse(JSON.parse(await data.text()));
}

export const imagesOf = (c: LandingContent) =>
  [c.hero.image, c.dark.image, c.member.image, c.closing.image].filter((p): p is string => p !== null);

/** Los planes SaaS como los muestra la landing (precio, socios y lo incluido), leídos de la base. */
export async function freshPricingPlans(supabase: Supabase) {
  const [plans, catalog, matrix] = await Promise.all([
    supabase
      .from('saas_plans')
      .select('code, name, monthly_price, max_active_members, max_staff, max_csv_exports_per_day')
      .order('sort_order'),
    supabase.from('saas_features').select('code, label, beta').order('sort_order'),
    supabase.from('saas_plan_features').select('plan_code, feature, enabled'),
  ]);
  if (plans.error || catalog.error || matrix.error) throw new Error('No pudimos leer los planes.');

  const on = new Set((matrix.data ?? []).filter((r) => r.enabled).map((r) => `${r.plan_code}:${r.feature}`));
  const withFeatures = (plans.data ?? []).map((p) => ({
    ...p,
    features: (catalog.data ?? []).map((f) => ({ ...f, enabled: on.has(`${p.code}:${f.code}`) })),
  }));
  return withFeatures.map((p, i) => landingPlan(p, withFeatures[i - 1] ?? null));
}

/**
 * Sube content.json con los precios actuales de los planes SaaS y borra las fotos que nadie usa.
 * Lanza un Error con el mensaje para el usuario si algo falla.
 */
export async function publishLanding(supabase: Supabase, content: LandingContent) {
  // "Próximamente" se edita por código; lo que ya está incluido sale solo (función construida, prendida y no beta).
  const plans = (await freshPricingPlans(supabase)).map((p) => ({
    ...p,
    comingSoon: (content.pricing.comingSoon[p.code] ?? []).filter((item) => !p.includes.includes(item)),
  }));
  const parsed = landingSchema.safeParse({ ...content, pricing: { ...content.pricing, plans } });
  if (!parsed.success) {
    // El contenido ya llega validado: lo único nuevo son los planes armados desde la base.
    const path = parsed.error.issues[0]?.path ?? [];
    throw new Error(
      path.length === 4 && path[1] === 'plans' && path[3] === 'includes'
        ? 'Un plan tiene demasiados renglones para la landing.'
        : 'No pudimos armar la landing con los planes actuales. Revisá los planes y probá de nuevo.',
    );
  }
  const full = parsed.data;
  const { error } = await supabase.storage.from(BUCKET).upload('content.json', JSON.stringify(full), {
    contentType: 'application/json',
    cacheControl: '60',
    upsert: true,
  });
  if (error) throw new Error('No pudimos publicar. ¿Tenés rol superadmin y el segundo factor verificado?');

  const used = new Set(imagesOf(full));
  const { data: files } = await supabase.storage.from(BUCKET).list('img', { limit: 1000 });
  // Solo las de más de un día: una foto recién subida puede estar esperando que alguien guarde.
  const stale = (files ?? [])
    .filter((f) => f.created_at && !used.has(`img/${f.name}`) && Date.now() - new Date(f.created_at).getTime() > DAY)
    .map((f) => `img/${f.name}`);
  if (stale.length) await supabase.storage.from(BUCKET).remove(stale);

  const { error: auditError } = await supabase.rpc('admin_landing_published', { p_images: used.size });
  if (auditError) console.error('landing: no quedó auditada la publicación', auditError.message);
  return full;
}
