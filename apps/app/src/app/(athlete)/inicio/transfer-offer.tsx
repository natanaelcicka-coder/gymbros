'use client';

import { useActionState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { Button } from '@gymbros/ui';
import { resolveTransferAction, type TransferState } from '@/server/actions/transfers';

export type TransferOfferRow = {
  transfer_id: string;
  from_gym_name: string;
  to_gym_name: string;
};

const initial: TransferState = {};

/** Pedido de pase a otro gimnasio de la cadena: el socio acepta o no (sus datos pasan a otro negocio). */
export function TransferOffer({ offer }: { offer: TransferOfferRow }) {
  const [state, action, pending] = useActionState(resolveTransferAction, initial);
  const titleId = `pase-${offer.transfer_id}`;

  return (
    <section
      aria-labelledby={titleId}
      className="grid gap-4 rounded-3xl border border-brand/60 bg-card p-5 shadow-sm ring-1 ring-brand/40 lg:col-span-2"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-2xl bg-brand text-brand-foreground"
        >
          <ArrowRightLeft className="size-5" />
        </span>
        <div className="grid min-w-0 gap-1">
          <h2 id={titleId} className="font-semibold leading-snug break-words">
            {offer.from_gym_name} quiere pasarte a {offer.to_gym_name}
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Son de la misma cadena. Si aceptás, pasan tu nombre, tu teléfono, tu email y tu cuenta. Tus cuotas, tu saldo
            a favor, tu plan y tu apto físico quedan en {offer.from_gym_name}.
          </p>
        </div>
      </div>
      <form action={action} className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <input type="hidden" name="transferId" value={offer.transfer_id} />
        <Button type="submit" name="accept" value="false" variant="outline" className="rounded-full" disabled={pending}>
          No, gracias
        </Button>
        <Button
          type="submit"
          name="accept"
          value="true"
          className="rounded-full bg-brand font-semibold text-brand-foreground hover:bg-brand/85"
          disabled={pending}
        >
          {pending ? 'Un momento…' : 'Aceptar'}
        </Button>
      </form>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
    </section>
  );
}
