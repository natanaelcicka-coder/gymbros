import type { Metadata } from 'next';
import Link from 'next/link';
import { Button, Input, Label } from '@gymbros/ui';
import { gymLogoUrl } from '@/lib/gym-logo';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { JoinFromSearch } from './join-form';

export const metadata: Metadata = { title: 'Buscar gimnasio' };

type Result = { name: string; slug: string; city: string | null; logo_path: string | null };

/** T62: buscador de gimnasios por nombre o @usuario. El nombre de un gimnasio no es dato personal: va en la URL. */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = '' } = await searchParams;
  const query = q.trim().slice(0, 40);

  let results: Result[] = [];
  let problem: string | null = null;
  if (query.replace(/^@/, '').length >= 2) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('search_gyms', { p_query: query });
    if (error) problem = toUserError(error).message;
    else results = (data as unknown as Result[] | null) ?? [];
  }
  const mine = new Set(((await getWorkspaces())?.memberships ?? []).map((gym) => gym.slug));

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-5 py-8 md:max-w-2xl">
      <h1 className="text-2xl font-semibold">Buscar gimnasio</h1>
      <form method="get" className="grid gap-2" role="search">
        <Label htmlFor="q">Nombre o @usuario</Label>
        <div className="flex gap-2">
          <Input
            id="q"
            name="q"
            type="search"
            enterKeyHint="search"
            autoFocus
            defaultValue={query}
            placeholder="Ej.: Iron Club o @ironclub"
            minLength={2}
            maxLength={40}
          />
          <Button type="submit">Buscar</Button>
        </div>
      </form>

      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      {query && !problem && results.length === 0 && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          No encontramos gimnasios con “{query}”. Puede que no estén en el buscador: pedile el link o el QR a la
          recepción.
        </p>
      )}

      <ul className="grid gap-3">
        {results.map((gym) => {
          const logo = gymLogoUrl(gym.logo_path);
          return (
            <li key={gym.slug} className="grid gap-4 rounded-3xl border bg-card p-5">
              <div className="flex min-w-0 items-center gap-4">
                <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted text-sm font-bold">
                  {logo ? (
                    // eslint-disable-next-line @next/next/no-img-element -- logo público y chico
                    <img src={logo} alt="" className="size-full object-cover" />
                  ) : (
                    gym.name.slice(0, 1).toUpperCase()
                  )}
                </span>
                <div className="grid min-w-0 gap-0.5">
                  <span className="truncate font-semibold">{gym.name}</span>
                  <span className="truncate text-sm text-muted-foreground">
                    @{gym.slug}
                    {gym.city ? ` · ${gym.city}` : ''}
                  </span>
                </div>
              </div>
              {mine.has(gym.slug) ? (
                <Link className="inline-flex min-h-11 w-fit items-center text-sm underline" href={`/g/${gym.slug}`}>
                  Ya sos socio: ver tu carnet
                </Link>
              ) : (
                <JoinFromSearch slug={gym.slug} gymName={gym.name} />
              )}
            </li>
          );
        })}
      </ul>

      <Link
        className="inline-flex min-h-11 w-fit items-center text-sm text-muted-foreground underline-offset-4 hover:underline"
        href="/inicio"
      >
        ← Volver
      </Link>
    </main>
  );
}
