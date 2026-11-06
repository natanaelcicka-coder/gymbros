// "Gimnasio Ñandú FC" → "gimnasio-nandu-fc". Se usa para sugerir la dirección del gimnasio.
// La regla de validez vive en la RPC create_gym: ^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$
export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}
