// Contenido de la landing que publica la Admin en el bucket público "landing" de Storage.
// Sin sesión ni claves: es un archivo público. Si no está o no valida, sale el de fábrica.
import 'server-only';
import { LANDING_DEFAULT, landingSchema, type LandingContent } from '@gymbros/core';

const BUCKET = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/landing`;

export const landingImageUrl = (path: string) => `${BUCKET}/${path}`;

export async function getLanding(): Promise<LandingContent> {
  try {
    // La Admin sube content.json con Cache-Control de 60 s: un cambio tarda hasta un minuto en verse.
    const res = await fetch(`${BUCKET}/content.json`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return LANDING_DEFAULT;
    const parsed = landingSchema.safeParse(await res.json());
    if (!parsed.success) console.error('landing: content.json no valida, sale el de fábrica');
    return parsed.success ? parsed.data : LANDING_DEFAULT;
  } catch {
    return LANDING_DEFAULT;
  }
}
