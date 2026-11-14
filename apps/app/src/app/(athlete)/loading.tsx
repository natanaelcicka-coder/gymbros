// Bloques con la forma de Inicio: el layout queda montado, así la barra de abajo no salta al navegar.
// En computadora, las mismas dos columnas que Inicio.
export default function Loading() {
  return (
    <div
      role="status"
      className="mx-auto grid w-full max-w-md gap-5 px-5 py-6 md:max-w-2xl lg:max-w-6xl lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-6 lg:px-6 lg:py-8"
    >
      <span className="sr-only">Cargando…</span>
      <div aria-hidden className="h-8 w-40 rounded-full bg-muted motion-safe:animate-pulse lg:col-span-2" />
      <div aria-hidden className="h-56 rounded-3xl bg-muted motion-safe:animate-pulse" />
      <div aria-hidden className="grid gap-5">
        <div className="h-56 rounded-3xl bg-muted motion-safe:animate-pulse" />
        <div className="grid grid-cols-3 gap-3">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-muted motion-safe:animate-pulse" />
          ))}
        </div>
      </div>
    </div>
  );
}
