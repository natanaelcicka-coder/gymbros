// Descarga del apto físico (T36). El bucket guarda bytes cifrados: solo el servidor
// los descifra y recién entonces los devuelve. El rol lo valida la RPC (dueño) y la
// política de Storage vuelve a validarlo al descargar con la sesión del usuario.
import 'server-only';
import { decryptFile } from '@gymbros/crypto';
import { z } from 'zod';
import { FILE_MIME, sniffFileKind } from '@/lib/file-type';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const notFound = () => new Response('No encontramos el archivo.', { status: 404 });

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  if (!z.uuid().safeParse(id).success) return notFound();
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym) return notFound();

  const supabase = await createClient();
  const { data: path, error } = await supabase.rpc('get_medical_file_path', {
    p_gym_id: gym.gym_id,
    p_member_id: id,
  });
  if (error || typeof path !== 'string') return notFound();

  const { data: blob, error: downloadError } = await supabase.storage.from('medical').download(path);
  if (downloadError || !blob) return notFound();

  let file: Buffer;
  try {
    file = decryptFile(Buffer.from(await blob.arrayBuffer()));
  } catch {
    return new Response('El archivo no se pudo abrir.', { status: 422 });
  }

  const kind = sniffFileKind(file) ?? 'pdf';
  return new Response(new Uint8Array(file), {
    headers: {
      'Content-Type': FILE_MIME[kind],
      'Content-Disposition': `inline; filename="apto.${kind === 'jpeg' ? 'jpg' : kind}"`,
      'Cache-Control': 'no-store',
    },
  });
}
