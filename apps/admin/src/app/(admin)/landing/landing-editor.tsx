'use client';

import { startTransition, useActionState, useEffect, useId, useState, useTransition } from 'react';
import { LANDING_DEFAULT, LANDING_ICONS, type LandingContent, type LandingIcon } from '@gymbros/core';
import { cn } from '@gymbros/ui';
import { Notice } from '@/components/admin-ui';
import { DangerIcon, OkIcon } from '@/components/status-icons';
import { saveLandingAction, uploadLandingImageAction, type LandingState } from '@/server/actions/landing';

type Edit = (fn: (draft: LandingContent) => void) => void;

/** Re-dibuja la foto en un <canvas>: el JPEG que sale no trae EXIF (ubicación GPS) y pesa menos. */
async function reencode(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('blob'))), 'image/jpeg', 0.85),
  );
}

const ring = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
const field = `w-full rounded-xl border bg-card px-3 py-2 text-sm ${ring} focus-visible:ring-offset-0`;
const small = `inline-flex h-8 items-center rounded-full border bg-card px-3 text-sm font-medium transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-40 ${ring}`;

export function LandingEditor({
  initial,
  imageBase,
  publicUrl,
}: {
  initial: LandingContent;
  imageBase: string;
  publicUrl?: string;
}) {
  const [c, setC] = useState(initial);
  const content = JSON.stringify(c);
  const [published, setPublished] = useState(() => JSON.stringify(initial));
  const dirty = content !== published;
  const [state, action, pending] = useActionState<LandingState, FormData>(async (prev, data) => {
    const result = await saveLandingAction(prev, data);
    if (result.ok) setPublished(String(data.get('content')));
    if (result.section) {
      const section = document.getElementById(result.section)?.closest('details');
      if (section) {
        section.open = true;
        section.querySelector('summary')?.focus();
      }
    }
    return result;
  }, {});
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const edit: Edit = (fn) =>
    setC((prev) => {
      const draft = structuredClone(prev);
      fn(draft);
      return draft;
    });

  return (
    <form
      // Con action={...} React resetea el form al terminar, y el reset deja cada <select> de ícono en la primera opción.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      onInvalidCapture={(event) => {
        const section = (event.target as HTMLElement).closest('details');
        if (section) section.open = true;
      }}
      className="grid min-w-0 grid-cols-1 gap-3"
    >
      <input type="hidden" name="content" value={content} />
      <details className="px-2">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Cómo resaltar texto</summary>
        <Notice tone="info">
          <div className="grid gap-2">
            <p>
              Para resaltar una palabra o frase en <span className="font-semibold text-highlight">naranja</span>,
              escribila entre asteriscos. Funciona en los títulos y textos de la página. Quedan afuera los botones, los
              títulos lima, la franja y Buscadores.
            </p>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <code className="rounded-md bg-muted px-2 py-0.5 text-xs">Arrancás en *una tarde*</code>
              <span aria-hidden>→</span>
              <span className="sr-only">se ve así:</span>
              <span className="font-bold">
                Arrancás en <span className="text-highlight">una tarde</span>
              </span>
            </p>
          </div>
        </Notice>
      </details>

      <Section n={1} id="meta" title="Buscadores y pestaña del navegador">
        <Text label="Título" value={c.meta.title} max={90} onChange={(v) => edit((d) => void (d.meta.title = v))} />
        <Text
          label="Descripción"
          value={c.meta.description}
          max={200}
          long
          onChange={(v) => edit((d) => void (d.meta.description = v))}
        />
      </Section>

      <Section n={2} id="hero" title="Portada">
        <Text
          label="Etiqueta de arriba"
          value={c.hero.eyebrow}
          max={60}
          onChange={(v) => edit((d) => void (d.hero.eyebrow = v))}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Text
            label="Título (blanco)"
            value={c.hero.titleLead}
            max={60}
            onChange={(v) => edit((d) => void (d.hero.titleLead = v))}
          />
          <Text
            label="Título (lima)"
            value={c.hero.titleAccent}
            max={60}
            onChange={(v) => edit((d) => void (d.hero.titleAccent = v))}
          />
        </div>
        <Text label="Bajada" value={c.hero.lead} max={400} long onChange={(v) => edit((d) => void (d.hero.lead = v))} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Text
            label="Botón principal (crear gimnasio)"
            value={c.hero.primaryCta}
            max={40}
            onChange={(v) => edit((d) => void (d.hero.primaryCta = v))}
          />
          <Text
            label="Botón secundario (buscar gimnasio)"
            value={c.hero.secondaryCta}
            max={40}
            onChange={(v) => edit((d) => void (d.hero.secondaryCta = v))}
          />
        </div>
        <Photo
          label="Foto de fondo"
          value={c.hero.image}
          base={imageBase}
          onChange={(p) => edit((d) => void (d.hero.image = p))}
        />
      </Section>

      <Section n={3} id="strip" title="Franja lima">
        <List
          items={c.strip}
          max={5}
          min={1}
          add={() => edit((d) => void d.strip.push('Nuevo texto'))}
          move={(from, to) => edit((d) => void move(d.strip, from, to))}
          remove={(i) => edit((d) => void d.strip.splice(i, 1))}
          render={(item, i) => (
            <Text label={`Texto ${i + 1}`} value={item} max={60} onChange={(v) => edit((d) => void (d.strip[i] = v))} />
          )}
        />
      </Section>

      <Section n={4} id="features" title="Funciones">
        <Text
          label="Título"
          value={c.features.title}
          max={90}
          onChange={(v) => edit((d) => void (d.features.title = v))}
        />
        <Text
          label="Bajada"
          value={c.features.lead}
          max={300}
          long
          onChange={(v) => edit((d) => void (d.features.lead = v))}
        />
        <List
          items={c.features.items}
          max={12}
          min={1}
          add={() =>
            edit((d) => void d.features.items.push({ icon: 'star', title: 'Nueva función', text: 'Contá qué hace.' }))
          }
          move={(from, to) => edit((d) => void move(d.features.items, from, to))}
          remove={(i) => edit((d) => void d.features.items.splice(i, 1))}
          render={(item, i) => <Card item={item} onChange={(next) => edit((d) => void (d.features.items[i] = next))} />}
        />
      </Section>

      <Section n={5} id="dark" title="Bloque oscuro">
        <div className="grid gap-3 sm:grid-cols-2">
          <Text
            label="Título (blanco)"
            value={c.dark.titleLead}
            max={60}
            onChange={(v) => edit((d) => void (d.dark.titleLead = v))}
          />
          <Text
            label="Título (lima)"
            value={c.dark.titleAccent}
            max={80}
            onChange={(v) => edit((d) => void (d.dark.titleAccent = v))}
          />
        </div>
        <Text label="Texto" value={c.dark.text} max={500} long onChange={(v) => edit((d) => void (d.dark.text = v))} />
        <Text label="Botón" value={c.dark.cta} max={40} onChange={(v) => edit((d) => void (d.dark.cta = v))} />
        <Photo
          label="Foto"
          value={c.dark.image}
          base={imageBase}
          onChange={(p) => edit((d) => void (d.dark.image = p))}
        />
      </Section>

      <Section n={6} id="member" title="Para el socio">
        <Text
          label="Etiqueta"
          value={c.member.eyebrow}
          max={40}
          onChange={(v) => edit((d) => void (d.member.eyebrow = v))}
        />
        <Text label="Título" value={c.member.title} max={90} onChange={(v) => edit((d) => void (d.member.title = v))} />
        <Text
          label="Texto"
          value={c.member.text}
          max={400}
          long
          onChange={(v) => edit((d) => void (d.member.text = v))}
        />
        <List
          items={c.member.bullets}
          max={6}
          min={0}
          add={() => edit((d) => void d.member.bullets.push('Nuevo punto'))}
          move={(from, to) => edit((d) => void move(d.member.bullets, from, to))}
          remove={(i) => edit((d) => void d.member.bullets.splice(i, 1))}
          render={(item, i) => (
            <Text
              label={`Punto ${i + 1}`}
              value={item}
              max={80}
              onChange={(v) => edit((d) => void (d.member.bullets[i] = v))}
            />
          )}
        />
        <Photo
          label="Foto"
          value={c.member.image}
          base={imageBase}
          onChange={(p) => edit((d) => void (d.member.image = p))}
        />
        <p className="rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
          El carnet de muestra es el de la app y no se edita acá.
        </p>
      </Section>

      <Section n={7} id="steps" title="Pasos">
        <Text label="Título" value={c.steps.title} max={90} onChange={(v) => edit((d) => void (d.steps.title = v))} />
        <List
          items={c.steps.items}
          max={6}
          min={1}
          add={() => edit((d) => void d.steps.items.push({ title: 'Nuevo paso', text: 'Contá qué hay que hacer.' }))}
          move={(from, to) => edit((d) => void move(d.steps.items, from, to))}
          remove={(i) => edit((d) => void d.steps.items.splice(i, 1))}
          render={(item, i) => (
            <div className="grid gap-2">
              <Text
                label={`Paso ${i + 1}`}
                value={item.title}
                max={60}
                onChange={(v) => edit((d) => void (d.steps.items[i]!.title = v))}
              />
              <Text
                label="Texto"
                value={item.text}
                max={240}
                long
                onChange={(v) => edit((d) => void (d.steps.items[i]!.text = v))}
              />
            </div>
          )}
        />
      </Section>

      <Section n={8} id="pricing" title="Precios">
        <Text
          label="Título"
          value={c.pricing.title}
          max={90}
          onChange={(v) => edit((d) => void (d.pricing.title = v))}
        />
        <Text
          label="Bajada"
          value={c.pricing.lead}
          max={300}
          long
          onChange={(v) => edit((d) => void (d.pricing.lead = v))}
        />
        <Text
          label="Nota al pie"
          value={c.pricing.note}
          max={120}
          onChange={(v) => edit((d) => void (d.pricing.note = v))}
        />
        <p className="rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
          Los planes, precios y lo incluido se toman de «Planes» cada vez que publicás:{' '}
          {c.pricing.plans.map((p) => `${p.name} ${p.price}`).join(' · ')}.
        </p>
        {c.pricing.plans.some((p) => p.code) ? (
          c.pricing.plans
            .filter((p) => p.code)
            .map((p) => (
              <ComingSoon
                key={p.code}
                plan={p}
                value={c.pricing.comingSoon[p.code] ?? []}
                onChange={(items) => edit((d) => void (d.pricing.comingSoon[p.code] = items))}
              />
            ))
        ) : (
          <p className="text-xs text-muted-foreground">
            Publicá una vez para poder escribir «Próximamente» en cada plan.
          </p>
        )}
      </Section>

      <Section n={9} id="security" title="Seguridad">
        <List
          items={c.security}
          max={6}
          min={0}
          add={() =>
            edit(
              (d) => void d.security.push({ icon: 'shield', title: 'Nuevo punto', text: 'Contá por qué es seguro.' }),
            )
          }
          move={(from, to) => edit((d) => void move(d.security, from, to))}
          remove={(i) => edit((d) => void d.security.splice(i, 1))}
          render={(item, i) => <Card item={item} onChange={(next) => edit((d) => void (d.security[i] = next))} />}
        />
      </Section>

      <Section n={10} id="closing" title="Cierre">
        <div className="grid gap-3 sm:grid-cols-2">
          <Text
            label="Título (blanco)"
            value={c.closing.titleLead}
            max={60}
            onChange={(v) => edit((d) => void (d.closing.titleLead = v))}
          />
          <Text
            label="Título (lima)"
            value={c.closing.titleAccent}
            max={40}
            onChange={(v) => edit((d) => void (d.closing.titleAccent = v))}
          />
        </div>
        <Text
          label="Texto"
          value={c.closing.text}
          max={300}
          long
          onChange={(v) => edit((d) => void (d.closing.text = v))}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Text
            label="Botón principal"
            value={c.closing.primaryCta}
            max={40}
            onChange={(v) => edit((d) => void (d.closing.primaryCta = v))}
          />
          <Text
            label="Botón secundario (ingresar)"
            value={c.closing.secondaryCta}
            max={40}
            onChange={(v) => edit((d) => void (d.closing.secondaryCta = v))}
          />
        </div>
        <Photo
          label="Foto"
          value={c.closing.image}
          base={imageBase}
          onChange={(p) => edit((d) => void (d.closing.image = p))}
        />
      </Section>

      <Section n={11} id="footer" title="Pie">
        <Text
          label="Frase"
          value={c.footer.tagline}
          max={160}
          onChange={(v) => edit((d) => void (d.footer.tagline = v))}
        />
      </Section>

      <Section n={12} id="whatsapp" title="WhatsApp flotante">
        <Text
          label="Número (con código de país, solo números; vacío = sin botón)"
          value={c.whatsapp.number}
          max={15}
          optional
          inputMode="numeric"
          placeholder="5491112345678"
          onChange={(v) => edit((d) => void (d.whatsapp.number = v.replace(/\D/g, '')))}
        />
        <Text
          label="Mensaje que ya aparece escrito"
          value={c.whatsapp.message}
          max={200}
          onChange={(v) => edit((d) => void (d.whatsapp.message = v))}
        />
      </Section>

      <details className="min-w-0 px-2">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Restablecer contenido</summary>
        <button
          type="button"
          className={cn(small, 'min-h-11 px-4')}
          onClick={() =>
            confirm('¿Volver a los textos y fotos de fábrica? Se aplica cuando publicás.') &&
            setC(structuredClone(LANDING_DEFAULT))
          }
        >
          Volver a los de fábrica
        </button>
      </details>
      <div className="sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card/95 p-3 shadow-lg backdrop-blur md:bottom-4">
        <button
          type="submit"
          disabled={pending}
          className={`inline-flex h-11 items-center rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60 ${ring}`}
        >
          {pending ? 'Publicando…' : 'Publicar'}
        </button>

        {publicUrl && (
          <a href={`${publicUrl}/`} target="_blank" rel="noopener noreferrer" className={cn(small, 'min-h-11 px-3')}>
            Ver publicada
            <span className="sr-only"> (se abre en otra pestaña)</span>
          </a>
        )}
        <p role="status" className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
          {state.error ? (
            <DangerIcon className="size-4 text-destructive" />
          ) : state.ok && !dirty ? (
            <OkIcon className="size-4 text-success" />
          ) : null}
          {pending ? null : (state.error ?? (dirty ? 'Cambios sin publicar' : state.ok))}
        </p>
      </div>
    </form>
  );
}

function move<T>(list: T[], from: number, to: number) {
  const [item] = list.splice(from, 1);
  if (item !== undefined) list.splice(to, 0, item);
}

function Section({
  n,
  id,
  title,
  children,
}: {
  n: number;
  id: keyof LandingContent;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <details className="min-w-0 rounded-2xl border bg-card px-4">
      <summary className="cursor-pointer scroll-mt-20 scroll-mb-40 py-3">
        <span className="inline-flex max-w-[90%] items-center gap-3 align-middle">
          <span
            aria-hidden
            className="grid size-8 shrink-0 place-items-center rounded-full bg-brand text-sm font-black tabular-nums text-brand-foreground"
          >
            {n}
          </span>
          <span className="text-base font-bold">{title}</span>
        </span>
      </summary>
      <fieldset
        id={id}
        aria-label={title}
        className="grid min-w-0 scroll-mt-24 grid-cols-1 gap-4 border-t pt-4 pb-5 [&_:is(input,textarea,select,button)]:scroll-mb-40"
      >
        {children}
      </fieldset>
    </details>
  );
}

function Text({
  label,
  value,
  max,
  long,
  optional,
  inputMode,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  long?: boolean;
  optional?: boolean;
  inputMode?: 'numeric';
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const props = { id, value, required: !optional, maxLength: max, placeholder, className: field };
  return (
    <div className="grid min-w-0 gap-1.5">
      <label htmlFor={id} className="flex items-end justify-between gap-2 text-sm font-semibold">
        {label}
        <span
          className={cn(
            'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums',
            // Lleno = negro con lima, para que se note que ya no entra más texto.
            value.length >= max ? 'bg-foreground text-brand' : 'bg-muted text-muted-foreground',
          )}
        >
          {value.length}/{max}
        </span>
      </label>
      {long ? (
        <textarea {...props} rows={3} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input {...props} inputMode={inputMode} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}

/** "Próximamente" de un plan: una por línea, sin fechas. Lo incluido se muestra de solo lectura. */
function ComingSoon({
  plan,
  value,
  onChange,
}: {
  plan: LandingContent['pricing']['plans'][number];
  value: string[];
  onChange: (items: string[]) => void;
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 gap-1.5 rounded-xl border p-3">
      <p className="text-sm font-semibold">{plan.name}</p>
      {plan.includes.length > 0 && (
        <p className="text-xs text-muted-foreground">Incluye: {plan.includes.join(' · ')}.</p>
      )}
      <label htmlFor={id} className="text-sm font-semibold">
        Próximamente (una por línea, sin fechas)
      </label>
      {/* Sin controlar: si se armara desde la lista, el renglón vacío del Enter se borraría al tipear. */}
      <textarea
        id={id}
        rows={4}
        defaultValue={value.join('\n')}
        className={field}
        onChange={(e) =>
          onChange(
            e.target.value
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean),
          )
        }
      />
      <p className="text-xs text-muted-foreground">Hasta 8, de 80 letras cada una.</p>
    </div>
  );
}

type CardItem = { icon: LandingIcon; title: string; text: string };

function Card({ item, onChange }: { item: CardItem; onChange: (next: CardItem) => void }) {
  const id = useId();
  return (
    <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
      <div className="grid content-start gap-1.5">
        <label htmlFor={id} className="text-sm font-semibold">
          Ícono
        </label>
        <select
          id={id}
          value={item.icon}
          className={field}
          onChange={(e) => onChange({ ...item, icon: e.target.value as LandingIcon })}
        >
          {Object.entries(LANDING_ICONS).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <Text label="Título" value={item.title} max={60} onChange={(title) => onChange({ ...item, title })} />
      <div className="sm:col-span-2">
        <Text label="Texto" value={item.text} max={240} long onChange={(text) => onChange({ ...item, text })} />
      </div>
    </div>
  );
}

function List<T>({
  items,
  min,
  max,
  add,
  move,
  remove,
  render,
}: {
  items: T[];
  min: number;
  max: number;
  add: () => void;
  move: (from: number, to: number) => void;
  remove: (index: number) => void;
  render: (item: T, index: number) => React.ReactNode;
}) {
  return (
    <div className="grid gap-3">
      <ol className="grid gap-3">
        {items.map((item, i) => (
          <li key={i} className="grid gap-3 rounded-2xl border bg-muted/50 p-4">
            {render(item, i)}
            <div className="flex flex-wrap gap-2 border-t pt-3">
              <button type="button" className={small} disabled={i === 0} onClick={() => move(i, i - 1)}>
                Subir
              </button>
              <button type="button" className={small} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
                Bajar
              </button>
              <button
                type="button"
                className={cn(small, 'ml-auto border-destructive/40 text-destructive hover:bg-destructive/10')}
                disabled={items.length <= min}
                onClick={() => remove(i)}
              >
                Quitar
              </button>
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className={cn(small, 'w-fit border-dashed border-foreground/30 font-semibold hover:bg-accent')}
        disabled={items.length >= max}
        onClick={add}
      >
        <span aria-hidden className="mr-1.5 text-base leading-none">
          +
        </span>
        Agregar ({items.length}/{max})
      </button>
    </div>
  );
}

function Photo({
  label,
  value,
  base,
  onChange,
}: {
  label: string;
  value: string | null;
  base: string;
  onChange: (path: string | null) => void;
}) {
  const id = useId();
  const [error, setError] = useState<string>();
  const [uploading, startUpload] = useTransition();

  return (
    // min-w-0: el input de archivo tiene ancho propio y sin esto empuja la tarjeta fuera del borde en 375 px.
    <div className="grid min-w-0 gap-2 rounded-2xl border border-dashed p-4">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element -- vista previa de Storage
          <img src={base + value} alt="" className="h-20 w-32 rounded-xl border object-cover" />
        ) : (
          <span className="grid h-20 w-32 place-items-center rounded-xl bg-muted text-center text-xs font-medium text-muted-foreground">
            Foto de fábrica
          </span>
        )}
        <input
          id={id}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={uploading}
          className="min-w-0 max-w-full text-sm file:mr-3 file:h-11 file:cursor-pointer file:rounded-full file:border-0 file:bg-primary file:px-4 file:text-sm file:font-semibold file:text-primary-foreground hover:file:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-full disabled:opacity-60"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setError(undefined);
            startUpload(async () => {
              let clean: Blob;
              try {
                clean = await reencode(file);
              } catch {
                setError('No pudimos leer la imagen. Tiene que ser JPG, PNG o WebP.');
                return;
              }
              const data = new FormData();
              data.set('image', clean, 'foto.jpg');
              try {
                const result = await uploadLandingImageAction(data);
                if (result.path) onChange(result.path);
                else setError(result.error);
              } catch {
                setError('No pudimos subir la imagen. ¿Se venció la sesión? Recargá la página.');
              }
            });
          }}
        />
        {value && (
          <button type="button" className={small} onClick={() => onChange(null)}>
            Volver a la de fábrica
          </button>
        )}
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {uploading ? (
          'Subiendo…'
        ) : error ? (
          <span className="text-destructive">{error}</span>
        ) : (
          'JPG, PNG o WebP, hasta 4 MB. Se aplica cuando publicás.'
        )}
      </p>
    </div>
  );
}
