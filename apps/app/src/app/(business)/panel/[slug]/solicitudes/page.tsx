import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { JoinRequestRow } from './request-forms';
import { MAX_SUGGESTIONS, nameTokens, rankSuggestions } from './suggestions';

export const metadata: Metadata = { title: 'Solicitudes' };

// Cada solicitud dispara hasta 3 búsquedas de fichas: con el QR recién pegado pueden ser cientos.
const PAGE_SIZE = 20;

// phone_hmac solo ordena las sugerencias acá en el servidor: nunca se le pasa al navegador.
type Request = { id: string; display_name: string; phone_hint: string | null; phone_hmac: string | null };
type PhoneMatch = { gym_member_id: string; display_name: string; linked: boolean };

export default async function JoinRequestsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role === 'trainer') notFound();

  const supabase = await createClient();
  const fichas = () =>
    supabase
      .from('gym_members')
      .select('id, display_name')
      .eq('gym_id', gym.gym_id)
      .eq('status', 'active')
      .is('user_id', null)
      .order('display_name')
      .limit(MAX_SUGGESTIONS);
  const [requests, unlinked] = await Promise.all([
    supabase
      .from('gym_join_requests')
      .select('id, display_name, phone_hint, phone_hmac', { count: 'exact' })
      .eq('gym_id', gym.gym_id)
      .eq('status', 'pending')
      .order('created_at')
      .limit(PAGE_SIZE),
    fichas(),
  ]);

  const pending = (requests.data ?? []) as Request[];
  const total = requests.count ?? pending.length;

  // Con 1.500 fichas importadas, la correcta no entra en las primeras 50 A–Z: se buscan las probables por solicitud.
  const ranked = await Promise.all(
    pending.map(async (request) => {
      const tokens = nameTokens(request.display_name);
      // atajo: ilike no ignora tildes ("Perez" no encuentra "Pérez"); si molesta, buscar con unaccent en una RPC.
      const [byPhone, allWords, anyWord] = await Promise.all([
        // El índice del teléfono de las fichas no se lee por select (se podía comparar afuera): cruza la RPC.
        // atajo: cada pedido con teléfono deja una fila de auditoría member.search por carga; si ensucia, una RPC que cruce todos juntos.
        request.phone_hmac
          ? supabase.rpc('search_gym_members', {
              p_gym_id: gym.gym_id,
              p_query: null as unknown as string,
              p_phone_hmac: request.phone_hmac,
              p_limit: MAX_SUGGESTIONS,
            })
          : null,
        tokens.length > 0 ? tokens.reduce((query, token) => query.ilike('display_name', `%${token}%`), fichas()) : null,
        tokens.length > 1 ? fichas().or(tokens.map((token) => `display_name.ilike.%${token}%`).join(',')) : null,
      ]);
      return {
        failed: Boolean(byPhone?.error || allWords?.error || anyWord?.error),
        suggestions: rankSuggestions(
          ((byPhone?.data as PhoneMatch[] | null) ?? [])
            .filter((row) => !row.linked)
            .map((row) => ({ id: row.gym_member_id, display_name: row.display_name })),
          [...(allWords?.data ?? []), ...(anyWord?.data ?? [])],
          unlinked.data ?? [],
        ),
      };
    }),
  );
  const candidatesFailed = Boolean(unlinked.error) || ranked.some((r) => r.failed);

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Solicitudes</h1>
        <p className="text-sm text-muted-foreground">
          Quienes escanearon el QR del gimnasio y pidieron ingresar. Vinculalos a su ficha si ya estaba cargada.
        </p>
      </div>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Pendientes{requests.error ? '' : ` (${total})`}</h2>
        {!requests.error && total > pending.length && (
          <p className="text-sm text-muted-foreground">
            Mostrando las {pending.length} más viejas de {total}. Al resolverlas aparecen las siguientes.
          </p>
        )}
        {candidatesFailed && pending.length > 0 && (
          <p role="alert" className="text-sm text-destructive">
            No pudimos traer las fichas para vincular. Probá de nuevo antes de crear una ficha nueva.
          </p>
        )}
        {requests.error ? (
          <p role="alert" className="text-sm text-destructive">
            No pudimos traer las solicitudes. Probá de nuevo.
          </p>
        ) : pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay solicitudes esperando.</p>
        ) : (
          <ul className="grid gap-2">
            {pending.map((request, index) => (
              <JoinRequestRow
                key={request.id}
                gymId={gym.gym_id}
                slug={slug}
                requestId={request.id}
                name={request.display_name}
                phoneHint={request.phone_hint}
                suggestions={ranked[index]?.suggestions ?? []}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">QR del gimnasio</h2>
        <p className="text-sm text-muted-foreground">
          El QR para la recepción, el link para WhatsApp y el cartel para imprimir están en{' '}
          <Link
            className="font-medium text-foreground underline underline-offset-4"
            href={`/panel/${slug}/sumar-socios`}
          >
            Sumar socios
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
