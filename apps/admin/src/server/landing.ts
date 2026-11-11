import 'server-only';
import { LANDING_DEFAULT, landingPlan, landingSchema, type LandingContent } from '@gymbros/core';
import type { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

const BUCKET = 'landing';
const DAY = 24 * 60 * 60 * 1000;

/** Lo publicado, o el de fábrica si todavía no se publicó nada. */
export async function readLanding(supabase: Supabase): Promise<LandingContent> {
  const { data } = await supabase.storage.from(BUCKET).download('content.json');
  if (!data) return LANDING_DEFAULT;
  const parsed = landingSchema.safeParse(JSON.parse(await data.text()));
  return parsed.success ? parsed.data : LANDING_DEFAULT;
}

const imagesOf = (c: LandingContent) =>
  [c.hero.image, c.dark.image, c.member.image, c.closing.image].filter((p): p is string => p !== null);

/**
 * Sube content.json con los precios actuales de los planes SaaS y borra las fotos que nadie usa.
 * Lanza un Error con el mensaje para el usuario si algo falla.
 */
export async function publishLanding(supabase: Supabase, content: LandingContent) {
  const { data: plans, error: plansError } = await supabase
    .from('saas_plans')
    .select('name, monthly_price, max_active_members')
    .order('sort_order');
  if (plansError) throw new Error('No pudimos leer los planes.');

  const full = landingSchema.parse({
    ...content,
    pricing: { ...content.pricing, plans: (plans ?? []).map(landingPlan) },
  });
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
