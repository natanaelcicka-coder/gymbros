'use client';

import { useEffect } from 'react';
import { setActiveGym } from '@/server/actions/active-gym';

/** Al entrar por /g/[slug] ese gimnasio queda como el activo (la cookie solo se escribe desde una acción). */
export function RememberActiveGym({ gymId }: { gymId: string }) {
  useEffect(() => {
    const form = new FormData();
    form.set('gymId', gymId);
    void setActiveGym(form);
  }, [gymId]);
  return null;
}
