import 'server-only';
import QRCode from 'qrcode';

/** QR en data URL (PNG) para mostrar en pantalla o imprimir. Nivel M (02 §1: check-in e invitaciones). */
export async function qrDataUrl(path: string, width = 320): Promise<string> {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  return QRCode.toDataURL(`${base}${path}`, { errorCorrectionLevel: 'M', margin: 2, width });
}
