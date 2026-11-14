// Contenido de la landing que publica la Admin en el bucket público "landing" de Storage.
// Sin sesión ni claves: es un archivo público. Si no está o no valida, sale el de fábrica.
import 'server-only';
import { cache } from 'react';
import { LANDING_DEFAULT, landingSchema, type LandingContent } from '@gymbros/core';

const BUCKET = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/landing`;

export const landingImageUrl = (path: string) => `${BUCKET}/${path}`;

// cache(): generateMetadata y la página piden lo mismo; el fetch con signal no se memoiza solo.
export const getLanding = cache(async (): Promise<LandingContent> => {
  try {
    // Sin la caché de datos de Next: un cambio se ve en la primera recarga (queda el minuto del CDN de Storage).
    // atajo: una lectura a Storage por visita, y si Storage falla sale el contenido de fábrica (precios del seed); con mucho tráfico volver a revalidate + aviso desde la Admin
    const res = await fetch(`${BUCKET}/content.json`, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    if (!res.ok) {
      // 400 y 404 es "todavía no se publicó nada": no es una falla.
      if (res.status !== 400 && res.status !== 404) console.error('landing: Storage respondió', res.status);
      return LANDING_DEFAULT;
    }
    const parsed = landingSchema.safeParse(await res.json());
    if (!parsed.success) console.error('landing: content.json no valida, sale el de fábrica');
    return parsed.success ? parsed.data : LANDING_DEFAULT;
  } catch {
    console.error('landing: no se pudo leer content.json, sale el de fábrica');
    return LANDING_DEFAULT;
  }
});
