/** Deuda que se sugiere cobrar. Solo cuotas abiertas o con pago parcial, como balance_due en la base: la anulada conserva su saldo en la vista. */
// atajo: suma en JS y get_gym_member trae hasta 24 cuotas; pasar a un balance_due de la RPC cuando se toque la base.
export function openDebt(invoices: { balance: string; status: string }[]): string {
  return invoices
    .filter((invoice) => invoice.status === 'open' || invoice.status === 'partial')
    .reduce((total, invoice) => total + Number(invoice.balance), 0)
    .toFixed(2);
}
