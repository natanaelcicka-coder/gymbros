// Bloques en lugar del "Cargando…" plano: el layout queda montado, así la barra de abajo no salta al navegar.
export default function Loading() {
  return (
    <div className="grid gap-4">
      <p role="status" className="sr-only">
        Cargando…
      </p>
      <div aria-hidden="true" className="h-8 w-48 rounded-xl bg-muted motion-safe:animate-pulse" />
      <div aria-hidden="true" className="h-28 rounded-3xl bg-muted motion-safe:animate-pulse" />
      <ul aria-hidden="true" className="grid gap-2">
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="h-16 rounded-2xl bg-muted motion-safe:animate-pulse" />
        ))}
      </ul>
    </div>
  );
}
