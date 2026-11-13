// Bloques con la forma de Inicio: el layout queda montado, así la barra de abajo no salta al navegar.
export default function Loading() {
  return (
    <div role="status" className="mx-auto grid w-full max-w-md gap-5 px-5 py-6">
      <span className="sr-only">Cargando…</span>
      <div aria-hidden className="h-8 w-40 rounded-full bg-muted motion-safe:animate-pulse" />
      <div aria-hidden className="h-56 rounded-3xl bg-muted motion-safe:animate-pulse" />
      <div aria-hidden className="grid grid-cols-3 gap-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="h-24 rounded-2xl bg-muted motion-safe:animate-pulse" />
        ))}
      </div>
      <div aria-hidden className="h-32 rounded-3xl bg-muted motion-safe:animate-pulse" />
    </div>
  );
}
