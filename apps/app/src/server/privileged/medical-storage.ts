import 'server-only';
import { createSecretClient } from './supabase-secret';

/**
 * Sube un apto YA cifrado. El bucket no acepta subidas con la sesión del usuario (20261210000004): antes hay
 * que llamar a check_medical_upload con su sesión, y la ruta la arma el servidor. El trigger de Storage vuelve
 * a validar ruta, plan, socio y topes.
 */
export async function uploadMedicalFile(path: string, encrypted: Buffer) {
  return createSecretClient()
    .storage.from('medical')
    .upload(path, encrypted, { contentType: 'application/octet-stream', upsert: false });
}

/**
 * Borra un apto recién subido cuya RPC falló. Solo para rutas que armó el servidor y que subió
 * uploadMedicalFile (check_medical_upload validó gimnasio y rol); nunca una ruta del cliente.
 */
export async function removeOrphanMedicalFile(path: string) {
  try {
    const { error } = await createSecretClient().storage.from('medical').remove([path]);
    if (error) throw error;
  } catch {
    // No tapa el error de la RPC que ve el usuario; la ruta son solo UUIDs, sirve para limpiarlo a mano.
    console.error('medical: no se pudo borrar el archivo huérfano', path);
  }
}
