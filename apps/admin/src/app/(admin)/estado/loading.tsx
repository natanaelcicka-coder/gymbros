import { PageHeader } from '@/components/admin-ui';

// Sentry y el ping a la app pueden tardar hasta 5 s: sin esto la pantalla anterior queda congelada.
export default function Loading() {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Sistema"
        title="Estado"
        description={<span role="status">Revisando el sistema…</span>}
      />
      <div aria-hidden="true" className="h-36 animate-pulse rounded-3xl bg-[#0b0b0b] ring-1 ring-white/10" />
      <ul aria-hidden="true" className="grid gap-3 rounded-3xl border bg-card p-5 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 5 }, (_, i) => (
          <li key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />
        ))}
      </ul>
    </div>
  );
}
