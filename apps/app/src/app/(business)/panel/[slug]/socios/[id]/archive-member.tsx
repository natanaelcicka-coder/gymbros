'use client';

import { useActionState } from 'react';
import { Button, Input } from '@gymbros/ui';
import { archiveMemberAction, unarchiveMemberAction, type MemberFormState } from '@/server/actions/members';

const initial: MemberFormState = {};

export function ArchiveMember({
  gymId,
  slug,
  memberId,
  archived,
}: {
  gymId: string;
  slug: string;
  memberId: string;
  archived: boolean;
}) {
  const [archiveState, archiveAction, archivePending] = useActionState(archiveMemberAction, initial);
  const [restoreState, restoreAction, restorePending] = useActionState(unarchiveMemberAction, initial);

  if (archived) {
    return (
      <form action={restoreAction} className="grid gap-2">
        <input type="hidden" name="gymId" value={gymId} />
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="memberId" value={memberId} />
        <Button type="submit" variant="outline" className="w-fit" disabled={restorePending}>
          {restorePending ? 'Restaurando…' : 'Volver a activar la ficha'}
        </Button>
        {restoreState.error && (
          <p role="alert" className="text-sm text-destructive">
            {restoreState.error}
          </p>
        )}
      </form>
    );
  }

  return (
    <form action={archiveAction} className="grid gap-2">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="memberId" value={memberId} />
      <Input name="reason" placeholder="Motivo (opcional)" maxLength={300} aria-label="Motivo del archivo" />
      <Button type="submit" variant="outline" className="w-fit" disabled={archivePending}>
        {archivePending ? 'Archivando…' : 'Archivar ficha'}
      </Button>
      {archiveState.error && (
        <p role="alert" className="text-sm text-destructive">
          {archiveState.error}
        </p>
      )}
    </form>
  );
}
