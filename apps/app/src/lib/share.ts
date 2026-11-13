// Links que el gimnasio comparte para sumar socios (QR /j/ e invitación /i/). Sin datos personales en el texto.

/** Los tokens de /j/ e /i/ son 64 hex (private.new_token): cualquier otra cosa ni se busca en la base. */
export const isLinkToken = (token: string) => /^[0-9a-f]{64}$/.test(token);

export const appUrl = (path: string) =>
  (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '') + path;

/** WhatsApp sin destinatario: la persona elige el chat o el grupo. */
export const whatsappShareUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

export const joinShareText = (gymName: string, url: string) => `Sumate a ${gymName} en GymBrOS: ${url}`;

export const inviteShareText = (gymName: string, url: string) =>
  `${gymName} te invita a GymBrOS para ver tus cuotas y hacer el check-in: ${url}`;
