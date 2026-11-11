import 'server-only';
import { createSecretClient } from './supabase-secret';

/**
 * Borra un apto recién subido cuya RPC falló. Solo para rutas que armó el servidor y que la sesión
 * del usuario ya logró subir (la política de Storage validó gimnasio y rol); nunca una ruta del cliente.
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
