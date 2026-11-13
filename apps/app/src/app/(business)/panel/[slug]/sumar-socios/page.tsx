import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button } from '@gymbros/ui';
import { CopyButton } from '@/components/copy-button';
import { createClient } from '@/lib/supabase/server';
import { appUrl, joinShareText, whatsappShareUrl } from '@/lib/share';
import { qrDataUrl } from '@/server/qr';
import { getWorkspaces } from '@/server/workspaces';
import { GenerateJoinLink, RegenerateJoinLink } from './join-link-forms';

export const metadata: Metadata = { title: 'Sumar socios' };

const STEPS = [
  'Escanean el QR del cartel o abren el link que les mandaste.',
  'Crean su cuenta en GymBrOS (o entran con la que ya tienen).',
  'Piden el ingreso a tu gimnasio.',
  'Vos lo aprobás en Solicitudes y lo vinculás a su ficha si ya estaba cargado.',
];

export default async function AddMembersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role === 'trainer') notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('get_join_link', { p_gym_id: gym.gym_id });
  const link = data as unknown as { token: string | null } | null;
  const token = link?.token ?? null;
  const path = token ? `/j/${token}` : null;
  const url = path ? appUrl(path) : null;
  // Un solo PNG grande: se muestra achicado y es el mismo que se descarga.
  const qr = path ? await qrDataUrl(path, 1024) : null;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Sumar socios</h1>
        <p className="text-sm text-muted-foreground">
          Pegá el QR en la recepción o mandá el link por WhatsApp: cada socio se suma solo desde su celular.
        </p>
      </div>

      <section aria-labelledby="como-funciona" className="grid gap-2">
        <h2 id="como-funciona" className="text-lg font-medium">
          Cómo funciona
        </h2>
        <ol className="grid gap-1.5 text-sm">
          {STEPS.map((step, index) => (
            <li key={step} className="flex gap-2">
              <span
                aria-hidden
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-brand-foreground"
              >
                {index + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
        <p className="text-sm">
          <Link className="underline underline-offset-4" href={`/panel/${slug}/solicitudes`}>
            Ver solicitudes
          </Link>
        </p>
      </section>

      <section aria-labelledby="qr-gimnasio" className="grid gap-3 rounded-2xl border bg-card p-4 md:p-6">
        <h2 id="qr-gimnasio" className="text-lg font-medium">
          QR del gimnasio
        </h2>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            No pudimos traer el QR. Probá de nuevo.
          </p>
        ) : !link ? (
          <>
            <p className="text-sm text-muted-foreground">Todavía no generaste el QR de tu gimnasio.</p>
            <GenerateJoinLink gymId={gym.gym_id} slug={slug} />
          </>
        ) : !url || !qr ? (
          <>
            {/* Link de antes de que se guardara el token: no se puede volver a mostrar, solo reemplazar. */}
            <p className="text-sm text-muted-foreground">
              Tu QR actual es de una versión anterior y no se puede volver a mostrar. Si tenés un cartel impreso, sigue
              andando hasta que generes uno nuevo.
            </p>
            <RegenerateJoinLink gymId={gym.gym_id} slug={slug} />
          </>
        ) : (
          <div className="grid gap-4 md:grid-cols-[auto_1fr] md:items-start">
            {/* eslint-disable-next-line @next/next/no-img-element -- data URL generada en el servidor */}
            <img
              src={qr}
              alt={`Código QR para sumarse a ${gym.gym_name}`}
              width={240}
              height={240}
              className="size-60 rounded-lg border bg-white"
            />
            <div className="grid min-w-0 gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <CopyButton text={url} />
                <Button asChild variant="outline">
                  <a
                    href={whatsappShareUrl(joinShareText(gym.gym_name, url))}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Compartir por WhatsApp
                  </a>
                </Button>
                <Button asChild variant="outline">
                  <a href={qr} download={`qr-${slug}.png`}>
                    Descargar imagen
                  </a>
                </Button>
                <Button asChild variant="brand">
                  <Link href={`/panel/${slug}/sumar-socios/cartel`}>Imprimir cartel</Link>
                </Button>
              </div>
              <code className="break-all font-mono text-xs">{url}</code>
              <div className="grid gap-1 border-t pt-3">
                <p className="text-xs text-muted-foreground">
                  El QR no vence. Regeneralo solo si se filtró o querés cortar los pedidos con el link viejo.
                </p>
                <RegenerateJoinLink gymId={gym.gym_id} slug={slug} />
              </div>
            </div>
          </div>
        )}
      </section>

      <p className="text-sm text-muted-foreground">
        ¿Ya lo tenés cargado? Abrí su ficha en{' '}
        <Link className="underline underline-offset-4" href={`/panel/${slug}/socios`}>
          Socios
        </Link>{' '}
        y tocá «Invitar a la app»: le llega un link personal que lo vincula sin aprobación.
      </p>
    </div>
  );
}
