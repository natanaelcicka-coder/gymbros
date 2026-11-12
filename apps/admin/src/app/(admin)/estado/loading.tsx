// Sentry y el ping a la app pueden tardar hasta 5 s: sin esto la pantalla anterior queda congelada.
export default function Loading() {
  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold">Estado</h1>
      <p role="status" className="text-sm text-muted-foreground">
        Revisando el sistema…
      </p>
      <ul aria-hidden="true" className="grid gap-2 sm:grid-cols-2">
        {Array.from({ length: 5 }, (_, i) => (
          <li key={i} className="h-20 animate-pulse rounded-lg bg-muted" />
        ))}
      </ul>
    </div>
  );
}
