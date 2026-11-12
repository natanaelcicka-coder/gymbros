'use client';

import { useActionState, useId, useState, useTransition } from 'react';
import { LANDING_DEFAULT, LANDING_ICONS, type LandingContent, type LandingIcon } from '@gymbros/core';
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

const field = 'w-full rounded-md border bg-background px-2 py-1.5 text-sm';
const small = 'h-8 rounded-md border px-2.5 text-sm disabled:opacity-40';

export function LandingEditor({ initial, imageBase }: { initial: LandingContent; imageBase: string }) {
  const [c, setC] = useState(initial);
  const [state, action, pending] = useActionState<LandingState, FormData>(saveLandingAction, {});
  const edit: Edit = (fn) =>
    setC((prev) => {
      const draft = structuredClone(prev);
      fn(draft);
      return draft;
    });

  return (
    <form action={action} className="grid gap-6">
      <input type="hidden" name="content" value={JSON.stringify(c)} />
      <p className="text-sm text-muted-foreground">
        Para resaltar una palabra o frase en <span className="font-semibold text-highlight">naranja</span>, escribila
        entre asteriscos: <code>Arrancás en *una tarde*</code>. Funciona en los títulos y textos de la página; no en
        botones, títulos lima, la franja ni en Buscadores.
      </p>

      <Section title="Buscadores y pestaña del navegador">
        <Text label="Título" value={c.meta.title} max={90} onChange={(v) => edit((d) => void (d.meta.title = v))} />
        <Text
          label="Descripción"
          value={c.meta.description}
          max={200}
          long
          onChange={(v) => edit((d) => void (d.meta.description = v))}
        />
      </Section>

      <Section title="Portada">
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

      <Section title="Franja lima">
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

      <Section title="Funciones">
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

      <Section title="Bloque oscuro">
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

      <Section title="Para el socio">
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
        <p className="text-xs text-muted-foreground">El carnet de muestra es el de la app y no se edita acá.</p>
      </Section>

      <Section title="Pasos">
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

      <Section title="Precios">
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
        <p className="text-xs text-muted-foreground">
          Los planes y precios se toman de «Planes» cada vez que publicás:{' '}
          {c.pricing.plans.map((p) => `${p.name} ${p.price}`).join(' · ')}.
        </p>
      </Section>

      <Section title="Seguridad">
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

      <Section title="Cierre">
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

      <Section title="Pie">
        <Text
          label="Frase"
          value={c.footer.tagline}
          max={160}
          onChange={(v) => edit((d) => void (d.footer.tagline = v))}
        />
      </Section>

      <Section title="WhatsApp flotante">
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

      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t bg-background py-3">
        <button
          type="submit"
          disabled={pending}
          className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
        >
          {pending ? 'Publicando…' : 'Publicar'}
        </button>
        <button
          type="button"
          className={small}
          onClick={() =>
            confirm('¿Volver a los textos y fotos de fábrica? Se aplica cuando publicás.') &&
            setC(structuredClone(LANDING_DEFAULT))
          }
        >
          Volver a los de fábrica
        </button>
        <p role="status" className={`text-sm ${state.error ? 'text-destructive' : 'text-success'}`}>
          {state.error ?? state.ok}
        </p>
      </div>
    </form>
  );
}

function move<T>(list: T[], from: number, to: number) {
  const [item] = list.splice(from, 1);
  if (item !== undefined) list.splice(to, 0, item);
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid gap-3 rounded-lg border p-4">
      <legend className="px-1 font-medium">{title}</legend>
      {children}
    </fieldset>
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
    <div className="grid gap-1">
      <label htmlFor={id} className="flex justify-between gap-2 text-sm">
        {label}
        <span className="text-xs text-muted-foreground tabular-nums">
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

type CardItem = { icon: LandingIcon; title: string; text: string };

function Card({ item, onChange }: { item: CardItem; onChange: (next: CardItem) => void }) {
  const id = useId();
  return (
    <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
      <div className="grid gap-1">
        <label htmlFor={id} className="text-sm">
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
          <li key={i} className="grid gap-2 rounded-md bg-muted/50 p-3">
            {render(item, i)}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={small} disabled={i === 0} onClick={() => move(i, i - 1)}>
                Subir
              </button>
              <button type="button" className={small} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
                Bajar
              </button>
              <button type="button" className={small} disabled={items.length <= min} onClick={() => remove(i)}>
                Quitar
              </button>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className={`${small} w-fit`} disabled={items.length >= max} onClick={add}>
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
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element -- vista previa de Storage
          <img src={base + value} alt="" className="h-20 w-32 rounded-md border object-cover" />
        ) : (
          <span className="grid h-20 w-32 place-items-center rounded-md border text-center text-xs text-muted-foreground">
            Foto de fábrica
          </span>
        )}
        <input
          id={id}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={uploading}
          className="text-sm"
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
          'JPG, PNG o WebP, hasta 5 MB. Se aplica cuando publicás.'
        )}
      </p>
    </div>
  );
}
