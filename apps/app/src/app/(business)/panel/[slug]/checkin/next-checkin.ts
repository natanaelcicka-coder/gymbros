/**
 * El próximo ingreso a mostrar. `rows` viene del más nuevo al más viejo (recent_checkins) y `seen` es el
 * created_at del último que se mostró: se elige el más viejo sin ver, así en un pico no se saltea a nadie.
 */
// atajo: en un pico se atrasa 6 s por persona y recent_checkins trae 2 min (20 filas); si la cola es más larga, mostrar varios.
export function nextCheckin<T extends { created_at: string }>(rows: T[], seen: string): T | undefined {
  // Postgres los manda en ISO UTC: comparar el texto respeta el orden, aunque recorte ceros de los microsegundos.
  return rows.findLast((row) => row.created_at > seen);
}

/**
 * Desde dónde mirar al abrir el kiosco: recent_checkins trae los últimos 2 minutos y quien ya había entrado
 * no es un recién llegado. '' si no había nadie: cualquier ingreso posterior es nuevo.
 */
export const openingMark = (rows: { created_at: string }[]): string => rows[0]?.created_at ?? '';
