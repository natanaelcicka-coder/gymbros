import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'GymBrOS',
    short_name: 'GymBrOS',
    description: 'Tu gimnasio en el celular: cuotas, check-in y avisos.',
    start_url: '/inicio',
    scope: '/',
    display: 'standalone',
    // El splash arranca en el fondo claro, el tema por defecto en un celular en modo claro.
    background_color: '#f4f4f1',
    theme_color: '#f4f4f1', // el tema por defecto es Claro (decisión del 13/11)
    lang: 'es-AR',
    // Sin datos personales: el carnet y el panel resuelven a quién mostrar con la sesión.
    shortcuts: [
      { name: 'Mi carnet', url: '/carnet' },
      { name: 'Panel', url: '/panel' },
    ],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
