// Gimnasio activo del deportista en este dispositivo: la cookie guarda solo el UUID del gimnasio.
export const ACTIVE_GYM_COOKIE = 'gb_active_gym';

/** El de la cookie si sigue siendo uno de sus gimnasios; si no, el primero. */
export function pickActiveGym<T extends { gym_id: string }>(gyms: T[], cookieValue: string | undefined): T | null {
  return gyms.find((gym) => gym.gym_id === cookieValue) ?? gyms[0] ?? null;
}
