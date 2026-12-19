'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { landingSchema, sniffImage } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { requirePlatformStaff } from '@/server/guard';
import { imagesOf, publishLanding } from '@/server/landing';

export type LandingState = { error?: string; ok?: string; section?: string };

const SECTIONS: Record<string, string> = {
  meta: 'Buscadores',
  hero: 'Portada',
  strip: 'Franja',
  features: 'Funciones',
  dark: 'Bloque oscuro',
  member: 'Para el socio',
  steps: 'Pasos',
  pricing: 'Precios',
  security: 'Seguridad',
  closing: 'Cierre',
  footer: 'Pie',
  whatsapp: 'WhatsApp flotante',
};

export async function saveLandingAction(_prev: LandingState, formData: FormData): Promise<LandingState> {
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get('content') ?? ''));
  } catch {
    return { error: 'No pudimos leer los cambios. Recargá la página.' };
  }
  const parsed = landingSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      section: String(issue?.path[0] ?? ''),
      error: `Revisá «${SECTIONS[String(issue?.path[0])] ?? 'la página'}»: ${issue?.message ?? 'hay un dato inválido.'}`,
    };
  }

  const supabase = await createClient();
  // Otra publicación borra las fotos sin usar de más de un día: un editor que quedó abierto con una foto sin guardar
  // publicaría una imagen rota. Si no se puede listar, se sigue (no se frena una publicación por las dudas).
  const { data: files } = await supabase.storage.from('landing').list('img', { limit: 1000 });
  if (files && imagesOf(parsed.data).some((path) => !files.some((file) => `img/${file.name}` === path))) {
    return {
      error:
        'Una de las fotos ya no está guardada (pasó más de un día sin publicarse). Volvé a subirla y publicá de nuevo.',
    };
  }
  try {
    await publishLanding(supabase, parsed.data);
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'No pudimos publicar.' };
  }
  revalidatePath('/landing');
  return { ok: 'Publicado. La landing lo muestra en hasta un minuto.' };
}

// 4 MB: Vercel corta los pedidos de más de 4,5 MB antes de que llegue la acción.
const MAX_BYTES = 4 * 1024 * 1024;
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

/** Sube una foto a landing/img/. Queda sin usar hasta que se guarde la landing. */
export async function uploadLandingImageAction(formData: FormData): Promise<{ path?: string; error?: string }> {
  const { platformRole } = await requirePlatformStaff();
  if (platformRole !== 'superadmin') return { error: 'Solo un superadmin puede cambiar la landing.' };

  const file = formData.get('image');
  if (!(file instanceof File) || file.size === 0) return { error: 'Elegí una imagen.' };
  if (file.size > MAX_BYTES) return { error: 'La imagen pesa más de 4 MB. Achicala y probá de nuevo.' };

  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = sniffImage(bytes);
  if (!ext) return { error: 'Tiene que ser JPG, PNG o WebP.' };

  const supabase = await createClient();
  const path = `img/${randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from('landing')
    .upload(path, bytes, { contentType: MIME[ext], cacheControl: '31536000', upsert: false });
  if (error) return { error: 'No pudimos subir la imagen. Probá de nuevo.' };
  return { path };
}
