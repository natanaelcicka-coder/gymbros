// Con la portada en www (NEXT_PUBLIC_SITE_URL), los links a la app van absolutos: así el navegador no
// precarga rutas de otro dominio (falla por CORS). Sin esa variable quedan relativos, como siempre.
export function appHref(path: string) {
  const app = process.env.NEXT_PUBLIC_APP_URL;
  return process.env.NEXT_PUBLIC_SITE_URL && app ? app.replace(/\/$/, '') + path : path;
}
