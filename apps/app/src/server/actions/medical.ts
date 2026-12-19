'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { encryptFile } from '@gymbros/crypto';
import { z } from 'zod';
import { sniffFileKind } from '@/lib/file-type';
import { createClient } from '@/lib/supabase/server';
import { field } from '@/lib/form';
import { toUserError } from '@/lib/errors';
import { canUse } from '@/lib/gym-plan';
import { getGymPlan } from '@/server/gym-plan';
import { removeOrphanMedicalFile, uploadMedicalFile } from '@/server/privileged/medical-storage';

export type MedicalState = { error?: string; ok?: boolean };

// Vercel corta en 4,5 MB el cuerpo del pedido antes de llegar a la acción: 4 MB deja lugar al resto del formulario.
const MAX_FILE_BYTES = 4 * 1024 * 1024;

export async function recordMedicalAction(_prev: MedicalState, formData: FormData): Promise<MedicalState> {
  const parsed = z
    .object({
      gymId: z.uuid(),
      memberId: z.uuid(),
      issuedOn: z.string().optional(),
      expiresOn: z.string().min(1, 'Poné el vencimiento.'),
    })
    .safeParse({
      gymId: field(formData, 'gymId'),
      memberId: field(formData, 'memberId'),
      issuedOn: field(formData, 'issuedOn'),
      expiresOn: field(formData, 'expiresOn'),
    });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá las fechas.' };
  const { gymId, memberId, issuedOn, expiresOn } = parsed.data;
  if (issuedOn && expiresOn <= issuedOn) return { error: 'El vencimiento tiene que ser posterior a la emisión.' };

  const supabase = await createClient();

  // El archivo se cifra acá, antes de tocar Storage: en el bucket solo hay bytes ilegibles.
  let filePath: string | null = null;
  const file = formData.get('file');
  if (file instanceof File && file.size > 0) {
    // Sin la función en el plan, la RPC rechaza el apto: no se sube un archivo que después hay que borrar.
    if (!canUse(await getGymPlan(gymId), 'medical_clearance')) {
      return { error: toUserError({ code: 'P0001', message: 'FEATURE_NOT_IN_PLAN' }).message };
    }
    if (file.size > MAX_FILE_BYTES) return { error: 'El archivo no puede pesar más de 4 MB.' };
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!sniffFileKind(bytes)) return { error: 'El archivo tiene que ser un PDF, JPG o PNG.' };

    // Sube el servidor con el cliente secreto (nadie sube un apto en claro con su sesión): primero la base
    // confirma, con la sesión de quien registra, que es dueño o recepción de ese gimnasio y que el socio es de ahí.
    const { error: checkError } = await supabase.rpc('check_medical_upload', { p_gym_id: gymId, p_member_id: memberId });
    if (checkError) return { error: toUserError(checkError).message };

    filePath = `${gymId}/${memberId}/${randomUUID()}.bin`;
    const { error: uploadError } = await uploadMedicalFile(filePath, encryptFile(bytes));
    if (uploadError) {
      // El tope diario por gimnasio lo corta un trigger de Storage (20261209010002): "probá de nuevo" no sirve.
      // atajo: sin Docker no se probó cómo devuelve Storage ese error; si llega distinto, sale el texto genérico.
      // «Más tarde» y no «mañana»: el tope cuenta por día UTC, que en Argentina se renueva a las 21:00.
      return {
        error: uploadError.message.includes('RATE_LIMITED')
          ? 'Hoy ya se subieron muchos archivos de aptos en este gimnasio. Probá más tarde, o registrá el apto sin el archivo.'
          : 'No pudimos guardar el archivo. Probá de nuevo.',
      };
    }
  }

  const { error } = await supabase.rpc('record_medical_clearance', {
    p_gym_id: gymId,
    p_member_id: memberId,
    p_issued_on: (issuedOn || null) as unknown as string,
    p_expires_on: expiresOn,
    p_file_path: filePath as unknown as string,
  });
  if (error) {
    // La sesión del usuario no puede borrar del bucket (no hay política): lo saca el servidor.
    // Sin código es un corte de red: la base pudo haber guardado el apto, y borrar es irreversible.
    if (filePath && error.code) await removeOrphanMedicalFile(filePath);
    return { error: toUserError(error).message };
  }

  revalidatePath('/panel');
  return { ok: true };
}
