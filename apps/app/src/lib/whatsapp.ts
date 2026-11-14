/**
 * Link para escribirle por WhatsApp a un teléfono guardado en formato internacional (+54…).
 * WhatsApp necesita el 9 de los celulares argentinos (+54 9 11…); la ficha lo guarda sin el 9 (+54 11…).
 */
export function whatsappUrl(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  const number = digits.startsWith('54') && !digits.startsWith('549') ? `549${digits.slice(2)}` : digits;
  return `https://wa.me/${number}`;
}
