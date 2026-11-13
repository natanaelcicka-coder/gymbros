export type NavMatch = { href: string; rest?: boolean };

/**
 * Índice de la pestaña activa: entre las que coinciden (igual o prefijo `href + '/'`) gana el href más largo;
 * si ninguna coincide, la marcada `rest` ("Más"); si no hay, -1.
 */
export function activeTab(pathname: string, items: NavMatch[]): number {
  let best = -1;
  let bestLength = -1;
  items.forEach((item, index) => {
    // Un ítem padre de otra pestaña (Inicio del panel) solo vale exacto: si no, en /planes taparía a "Más".
    const isParent = items.some((other) => other.href.startsWith(`${item.href}/`));
    const hit = pathname === item.href || (!isParent && pathname.startsWith(`${item.href}/`));
    if (hit && item.href.length > bestLength) {
      best = index;
      bestLength = item.href.length;
    }
  });
  return best === -1 ? items.findIndex((item) => item.rest) : best;
}
