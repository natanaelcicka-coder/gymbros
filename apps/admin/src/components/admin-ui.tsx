// Piezas compartidas de la Admin, con el lenguaje de Inicio: crema de fondo, tarjetas blancas, negro + lima de marca.
// Sin 'use client': sirven en Server Components y también dentro de componentes de cliente.
import type * as React from 'react';
import Link from 'next/link';
import { Table, cn } from '@gymbros/ui';
import { AlertIcon, DangerIcon, InboxIcon, InfoIcon, OkIcon, PauseIcon, SearchIcon } from './status-icons';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral';

const TONE_ICON = { success: OkIcon, warning: AlertIcon, danger: DangerIcon, neutral: PauseIcon } as const;
const TONE_TEXT = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-destructive',
  neutral: 'text-muted-foreground',
} as const;
const TONE_BORDER = {
  success: 'border-success/50',
  warning: 'border-warning/60',
  danger: 'border-destructive/50',
  neutral: '',
} as const;
// Sobre el tinte el texto va negro: el verde o el naranja chico sobre tinte no llega a 4.5:1. El color lo lleva el ícono.
const TONE_TINT = {
  success: 'bg-success/10',
  warning: 'bg-warning/10',
  danger: 'bg-destructive/10',
  neutral: 'bg-muted',
} as const;

const eyebrowClass = 'text-xs font-semibold uppercase tracking-[0.18em]';

/** Encabezado de página: eyebrow naranja (grupo del menú), título grande, una línea de contexto y acciones a la derecha. */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="grid min-w-0 gap-1">
        {eyebrow && <p className={`${eyebrowClass} text-highlight`}>{eyebrow}</p>}
        <h1 className="break-words text-3xl font-black uppercase tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

function CardHeading({
  title,
  description,
  actions,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  if (!title && !description && !actions) return null;
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="grid min-w-0 gap-1">
        {title && <h2 className={`${eyebrowClass} text-muted-foreground`}>{title}</h2>}
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Tarjeta blanca de contenido o de un grupo de formulario. El título es un h2 chico en mayúsculas, como en Inicio. */
export function Panel({
  title,
  description,
  actions,
  children,
  className,
  ...props
}: Omit<React.ComponentProps<'section'>, 'title'> & {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <section className={cn('grid min-w-0 content-start gap-4 rounded-3xl border bg-card p-5', className)} {...props}>
      <CardHeading title={title} description={description} actions={actions} />
      {children}
    </section>
  );
}

/** Número clave. "hero" es el bloque negro con el número en lima (uno por pantalla, el que más importa). */
export function StatTile({
  label,
  value,
  hint,
  tone = 'default',
  href,
  children,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: 'default' | 'hero' | 'warning' | 'danger' | 'success';
  href?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  const hero = tone === 'hero';
  const state = tone === 'warning' || tone === 'danger' || tone === 'success' ? tone : null;
  const StateIcon = state ? TONE_ICON[state] : null;
  const body = (
    <>
      {hero && (
        <div aria-hidden className="absolute -right-16 -top-16 -z-10 size-56 rounded-full bg-brand/15 blur-3xl" />
      )}
      <p className={cn(eyebrowClass, 'flex items-center gap-1.5', hero ? 'text-white/60' : 'text-muted-foreground')}>
        {StateIcon && <StateIcon className={`size-4 ${state ? TONE_TEXT[state] : ''}`} />}
        {label}
      </p>
      <div className="grid gap-1">
        <p
          className={cn(
            'break-words font-black tracking-tight tabular-nums',
            hero ? 'text-4xl text-brand sm:text-5xl' : 'text-4xl',
          )}
        >
          {value}
        </p>
        {hint && <p className={cn('text-sm', hero ? 'text-white/60' : 'text-muted-foreground')}>{hint}</p>}
      </div>
      {children}
    </>
  );
  const classes = cn(
    'relative isolate grid min-w-0 content-between overflow-hidden rounded-3xl',
    // ring-white/10: en modo oscuro el negro se funde con el fondo; en claro no se ve.
    hero ? 'gap-6 bg-[#0b0b0b] p-6 text-white ring-1 ring-white/10' : 'gap-4 border bg-card p-5',
    state && TONE_BORDER[state],
    href &&
      cn(
        'transition-colors focus-visible:outline-none focus-visible:ring-2',
        hero ? 'hover:ring-1 hover:ring-brand/50 focus-visible:ring-brand' : 'hover:bg-muted focus-visible:ring-ring',
      ),
    className,
  );
  // Con href toda la tarjeta es el link: no pongas otro link en children.
  return href ? (
    <Link href={href} className={classes}>
      {body}
    </Link>
  ) : (
    <div className={classes}>{body}</div>
  );
}

/** Estado con ícono + texto (nunca solo color). */
export function StatusPill({
  tone,
  children,
  className,
}: {
  tone: Tone;
  children: React.ReactNode;
  className?: string;
}) {
  const Icon = TONE_ICON[tone];
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold text-foreground',
        TONE_TINT[tone],
        TONE_BORDER[tone],
        className,
      )}
    >
      <Icon className={`size-3.5 ${TONE_TEXT[tone]}`} />
      {children}
    </span>
  );
}

/** Aviso dentro de la página. "danger" se anuncia (role=alert); el resto es texto común. */
export function Notice({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: Tone | 'info';
  children: React.ReactNode;
  className?: string;
}) {
  const Icon = tone === 'info' ? InfoIcon : TONE_ICON[tone];
  const color = tone === 'info' ? 'text-muted-foreground' : TONE_TEXT[tone];
  return (
    <div
      role={tone === 'danger' ? 'alert' : undefined}
      className={cn(
        'flex items-start gap-3 rounded-2xl border p-4 text-sm',
        tone === 'info' ? 'bg-card' : TONE_TINT[tone],
        tone !== 'info' && TONE_BORDER[tone],
        className,
      )}
    >
      <Icon className={`mt-px size-5 ${color}`} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Pantalla o tarjeta vacía: ícono en círculo lima, por qué está vacía y qué hacer. */
export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('grid justify-items-center gap-3 rounded-3xl border bg-card px-6 py-10 text-center', className)}>
      <span className="grid size-14 place-items-center rounded-full bg-brand text-brand-foreground [&_svg]:size-6">
        {icon ?? <InboxIcon />}
      </span>
      <h2 className="text-lg font-bold">{title}</h2>
      {children && <div className="max-w-md text-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

const ACTION = {
  primary: 'bg-primary text-primary-foreground hover:opacity-90 focus-visible:ring-ring',
  brand: 'bg-brand text-brand-foreground hover:bg-brand/85 focus-visible:ring-ring',
  outline: 'border bg-card hover:bg-muted focus-visible:ring-ring',
  // Para usar sobre el negro (#0b0b0b).
  dark: 'bg-white/10 text-white hover:bg-white/15 focus-visible:ring-brand',
} as const;

/** Link con forma de botón (píldora), para acciones del encabezado y de los estados vacíos. */
export function ActionLink({
  href,
  variant = 'primary',
  children,
  className,
}: {
  href: string;
  variant?: keyof typeof ACTION;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'inline-flex w-fit items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
        variant === 'dark' && 'focus-visible:ring-offset-0',
        ACTION[variant],
        className,
      )}
    >
      {children}
    </Link>
  );
}

/** Volver a la lista desde una ficha: píldora chica arriba del encabezado. */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex w-fit items-center gap-1.5 rounded-full border bg-card px-3.5 py-1.5 text-sm font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <span aria-hidden>←</span>
      {children}
    </Link>
  );
}

/** Link principal de una fila (el nombre del gimnasio): negrita, subrayado al pasar y foco visible. */
export const rowLinkClass =
  'w-fit font-bold underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Filtros como links (la URL guarda el filtro). El activo va negro con texto lima y aria-current. */
export function FilterChips({
  items,
  label = 'Filtros',
}: {
  items: { href: string; label: React.ReactNode; active?: boolean; count?: number }[];
  label?: string;
}) {
  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.active ? 'page' : undefined}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                item.active ? 'border-foreground bg-foreground text-brand' : 'bg-card hover:bg-muted',
              )}
            >
              {item.label}
              {item.count !== undefined && <span className="tabular-nums">{item.count}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Búsqueda: un solo campo redondo con la lupa adentro y el botón pegado. Con `action` string es un form GET. */
export function SearchBar({
  action,
  buttonLabel = 'Buscar',
  label,
  pending,
  children,
  className,
  ...input
}: Omit<React.ComponentProps<'input'>, 'children'> & {
  action?: string | ((formData: FormData) => void);
  buttonLabel?: string;
  /** Nombre accesible del campo (si no, se usa el placeholder). */
  label?: string;
  /** Deshabilita el botón mientras busca (para formularios con useActionState). */
  pending?: boolean;
  /** Campos ocultos que la búsqueda tiene que conservar (otros filtros). */
  children?: React.ReactNode;
}) {
  return (
    <form
      role="search"
      action={action}
      method={typeof action === 'function' ? undefined : 'get'}
      className={cn(
        'flex w-full min-w-0 max-w-xl items-center gap-2 rounded-full border bg-card py-1 pl-4 pr-1 focus-within:ring-2 focus-within:ring-ring',
        className,
      )}
    >
      {children}
      <SearchIcon className="size-4 text-muted-foreground" />
      <input
        type="search"
        aria-label={label ?? input.placeholder}
        className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        {...input}
      />
      <button
        type="submit"
        disabled={pending}
        className="h-11 shrink-0 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
      >
        {buttonLabel}
      </button>
    </form>
  );
}

/**
 * Tabla dentro de una tarjeta: cabecera en bg-muted, filas con hover y cebra, y scroll horizontal DENTRO de la tarjeta.
 * children = <TableHeader>…</TableHeader><TableBody>…</TableBody> de @gymbros/ui. Números y plata: className="text-right tabular-nums".
 */
export function TableCard({
  title,
  description,
  actions,
  children,
  className,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const heading = title || description || actions;
  return (
    <section className={cn('grid min-w-0 overflow-hidden rounded-3xl border bg-card', className)}>
      {heading && (
        <div className="border-b p-5">
          <CardHeading title={title} description={description} actions={actions} />
        </div>
      )}
      <Table className="[&_[data-slot=table-cell]]:px-4 [&_[data-slot=table-cell]]:py-3 [&_[data-slot=table-head]]:h-11 [&_[data-slot=table-head]]:px-4 [&_[data-slot=table-head]]:text-xs [&_[data-slot=table-head]]:font-semibold [&_[data-slot=table-head]]:uppercase [&_[data-slot=table-head]]:tracking-[0.12em] [&_[data-slot=table-header]]:bg-muted [&_tbody_tr:nth-child(even):not(:hover)]:bg-muted/40 [&_tbody_tr:hover]:bg-accent/60">
        {children}
      </Table>
    </section>
  );
}
