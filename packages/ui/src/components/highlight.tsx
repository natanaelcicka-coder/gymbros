/** Pinta con el naranja de apoyo lo que va entre asteriscos: "Tu gimnasio, *en orden*". Sin asteriscos, el texto queda igual. */
export function Highlight({ text }: { text: string }) {
  // Con un grupo en el split, las partes impares son lo que estaba entre asteriscos.
  return text.split(/\*([^*]+)\*/).map((part, i) =>
    i % 2 ? (
      <span key={i} className="text-highlight">
        {part}
      </span>
    ) : (
      part
    ),
  );
}
