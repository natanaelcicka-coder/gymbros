// Esqueleto mientras carga cualquier sección: el layout (y la barra de abajo) quedan quietos al navegar.
export default function Loading() {
  const block = 'rounded-3xl bg-muted motion-safe:animate-pulse';
  return (
    <div role="status" className="grid gap-6">
      <span className="sr-only">Cargando…</span>
      <div aria-hidden className="grid gap-2">
        <div className="h-3 w-24 rounded-full bg-muted motion-safe:animate-pulse" />
        <div className="h-8 w-56 rounded-xl bg-muted motion-safe:animate-pulse" />
      </div>
      <div aria-hidden className="grid gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className={`h-36 ${block}`} />
        ))}
      </div>
      <div aria-hidden className={`h-64 ${block}`} />
    </div>
  );
}
