import { CopyButton } from '@/components/copy-button';
import { findPaymentHandles } from '@/lib/payment-handles';

const COPY = 'h-11 px-4';

/** Cómo pagar la cuota según el gimnasio, con botones para copiar el alias y la CBU/CVU. */
export function RenewInfo({ instructions }: { instructions: string | null }) {
  if (!instructions?.trim()) {
    return (
      <p className="text-sm leading-relaxed text-muted-foreground">
        Tu gimnasio todavía no cargó cómo se paga. Consultalo en recepción.
      </p>
    );
  }
  const { alias, account } = findPaymentHandles(instructions);

  return (
    <div className="grid gap-4">
      <p className="whitespace-pre-wrap break-words rounded-2xl border bg-background px-4 py-3 text-sm leading-relaxed">
        {instructions}
      </p>
      {(alias || account) && (
        <dl className="grid gap-3 text-sm">
          {alias && (
            <div className="grid gap-1.5">
              <dt className="text-muted-foreground">Alias</dt>
              <dd className="grid gap-2">
                <span className="break-all font-mono text-base font-semibold">{alias}</span>
                <CopyButton text={alias} label="Copiar alias" copied="Alias copiado." className={COPY} />
              </dd>
            </div>
          )}
          {account && (
            <div className="grid gap-1.5">
              <dt className="text-muted-foreground">{account.kind}</dt>
              <dd className="grid gap-2">
                <span className="break-all font-mono text-base font-semibold tabular-nums">{account.value}</span>
                <CopyButton
                  text={account.value}
                  label={`Copiar ${account.kind}`}
                  copied={`${account.kind} copiada.`}
                  className={COPY}
                />
              </dd>
            </div>
          )}
        </dl>
      )}
      <CopyButton text={instructions} label="Copiar todo el texto" copied="Texto copiado." className={COPY} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        Los cobros los hace el gimnasio: cuando pagues, la recepción registra el pago y se actualiza acá.
      </p>
    </div>
  );
}
