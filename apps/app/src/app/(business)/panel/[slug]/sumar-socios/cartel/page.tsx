import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { gymLogoUrl } from '@/lib/gym-logo';
import { qrDataUrl } from '@/server/qr';
import { getWorkspaces } from '@/server/workspaces';
import { PrintButton } from '@/components/print-button';

export const metadata: Metadata = { title: 'Cartel para imprimir' };

// A4 vertical con margen: el cartel entra en una sola hoja. Fondo blanco al imprimir aunque el tema sea oscuro.
const PAGE_CSS = '@page { size: A4 portrait; margin: 16mm; } @media print { body { background: #fff; } }';

/** Cartel A4 para la recepción: logo, nombre y el QR grande. El menú del panel se oculta al imprimir. */
export default async function JoinPosterPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role === 'trainer') notFound();

  const supabase = await createClient();
  const [link, row] = await Promise.all([
    supabase.rpc('get_join_link', { p_gym_id: gym.gym_id }),
    supabase.from('gyms').select('logo_path').eq('id', gym.gym_id).maybeSingle(),
  ]);
  const token = (link.data as unknown as { token: string | null } | null)?.token;
  const back = `/panel/${slug}/sumar-socios`;

  if (!token) {
    return (
      <div className="grid gap-3">
        <h1 className="text-2xl font-semibold">Cartel para imprimir</h1>
        <p role={link.error ? 'alert' : undefined} className="text-sm text-muted-foreground">
          {link.error ? 'No pudimos traer el QR. Probá de nuevo.' : 'Primero generá el QR del gimnasio.'}
        </p>
        <Link className="w-fit text-sm underline underline-offset-4" href={back}>
          Volver a Sumar socios
        </Link>
      </div>
    );
  }

  const qr = await qrDataUrl(`/j/${token}`, 1024);
  const logo = gymLogoUrl(row.data?.logo_path);

  return (
    <div className="grid gap-6">
      <style>{PAGE_CSS}</style>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link className="text-sm underline underline-offset-4" href={back}>
          Volver
        </Link>
        <PrintButton />
        <p className="text-xs text-muted-foreground">Elegí tamaño A4 en la ventana de impresión.</p>
      </div>

      <article className="mx-auto flex w-full max-w-[180mm] flex-col items-center gap-6 rounded-2xl border bg-white p-6 text-center text-black print:break-inside-avoid print:rounded-none print:border-0 print:p-0">
        {logo && (
          // eslint-disable-next-line @next/next/no-img-element -- logo público del bucket gym-logos
          <img src={logo} alt={`Logo de ${gym.gym_name}`} width={112} height={112} className="size-28 object-contain" />
        )}
        <h1 className="max-w-full break-words text-4xl font-black uppercase leading-tight md:text-5xl">
          {gym.gym_name}
        </h1>
        {/* eslint-disable-next-line @next/next/no-img-element -- data URL generada en el servidor */}
        <img
          src={qr}
          alt={`Código QR para sumarse a ${gym.gym_name}`}
          width={480}
          height={480}
          className="aspect-square w-full max-w-[120mm]"
        />
        <p className="text-3xl font-bold md:text-4xl">Escaneá para sumarte</p>
        <p className="text-sm">Creá tu cuenta en GymBrOS y pedí el ingreso desde el celular.</p>
      </article>
    </div>
  );
}
