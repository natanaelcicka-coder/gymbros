// Solo rutas internas: "/panel" sí; "//otro.com", "https://otro.com" y "/\\otro.com" no.
// El parámetro `next` viene de la URL, así que es un borde de confianza (AGENTS.md §2.11).
export function safeNextPath(
  next: string | null | undefined,
  fallback = "/inicio",
): string {
  if (!next) return fallback;
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  // Barra invertida y caracteres de control: algunos navegadores los normalizan a "//".
  if (next.includes("\\") || [...next].some((c) => c.charCodeAt(0) < 32))
    return fallback;
  return next;
}
