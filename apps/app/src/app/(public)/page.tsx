import type { Metadata } from 'next';
import type * as React from 'react';
import Image, { type StaticImageData } from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  BellRing,
  CalendarDays,
  Check,
  Clock,
  Dumbbell,
  FileSpreadsheet,
  HeartPulse,
  LineChart,
  Lock,
  MessageCircle,
  QrCode,
  ShieldCheck,
  Star,
  TrendingUp,
  UserX,
  Users,
  Wallet,
} from 'lucide-react';
import { cn, Highlight } from '@gymbros/ui';
import { whatsappUrl, type LandingIcon } from '@gymbros/core';
import { ComingSoon } from '@/components/coming-soon';
import { LandingNav } from '@/components/landing-nav';
import { appHref } from '@/lib/app-href';
import { MemberCard } from '@/components/member-card';
import { getLanding, landingImageUrl } from '@/lib/landing';
import { SUPPORT_EMAIL } from '@/lib/support';
import hero from '@/assets/landing/hero.jpg';
import hero2 from '@/assets/landing/hero-2.jpg';
import hero3 from '@/assets/landing/hero-3.jpg';
import hero4 from '@/assets/landing/hero-4.jpg';
import banco from '@/assets/landing/banco.jpg';
import bici from '@/assets/landing/bici.jpg';
import mancuerna from '@/assets/landing/mancuerna.jpg';

// Interruptor de lanzamiento: con COMING_SOON=1 (solo Production) la portada muestra "Muy pronto". Se apaga sacando la variable y volviendo a publicar.
const comingSoon = () => process.env.COMING_SOON === '1';

export async function generateMetadata(): Promise<Metadata> {
  if (comingSoon())
    return {
      title: { absolute: 'GymBrOS · Muy pronto' },
      description: 'La mejor plataforma para gestionar tu gimnasio. Muy pronto.',
    };
  const { meta } = await getLanding();
  return { title: { absolute: meta.title }, description: meta.description };
}

// Lima de la marca (logos en public/brand). Sobre lima, siempre texto negro: el blanco no se lee.
const LIME = 'bg-[#c8f032] text-[#0b0b0b]';
const BTN =
  'inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full px-6 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#c8f032]/50';

const ICONS: Record<LandingIcon, typeof Wallet> = {
  wallet: Wallet,
  qr: QrCode,
  userx: UserX,
  trending: TrendingUp,
  bell: BellRing,
  sheet: FileSpreadsheet,
  heart: HeartPulse,
  chart: LineChart,
  lock: Lock,
  shield: ShieldCheck,
  users: Users,
  dumbbell: Dumbbell,
  calendar: CalendarDays,
  clock: Clock,
  star: Star,
};

/** Foto subida desde la Admin (Storage) o la de fábrica que viene con la app. */
function photo(path: string | null, fallback: StaticImageData) {
  return path
    ? { src: landingImageUrl(path), unoptimized: true, placeholder: 'empty' as const }
    : { src: fallback, placeholder: 'blur' as const };
}

// Datos de muestra para el carnet: fecha fija para que la antigüedad no cambie sola.
const DEMO_CARD = {
  gym_name: 'Tu gimnasio',
  slug: 'tugimnasio',
  logo_url: null,
  member_number: 128,
  display_name: 'Martina Gómez',
  avatar_url: null,
  member_since: '2024-03-04',
  today: '2026-11-10',
  access_status: 'green',
  plan_name: 'Pase libre mensual',
  next_due_date: '2026-12-10',
  gymbros_mark: false,
};

export default async function Home() {
  if (comingSoon()) return <ComingSoon />;
  const c = await getLanding();
  const whatsapp = whatsappUrl(c.whatsapp);

  return (
    <div className="flex flex-col bg-background text-foreground">
      {/* Fuera de la portada: la portada aísla su capa y el menú fijo quedaría debajo de las secciones. */}
      <LandingNav
        cta={c.hero.primaryCta}
        items={[
          { href: '#funciones', label: 'Funciones' },
          { href: '#socios', label: 'Para el socio' },
          ...(c.pricing.plans.length > 0 ? [{ href: '#precios' as const, label: 'Precios' }] : []),
        ]}
      />
      {/* Portada */}
      <section className="dark relative isolate flex min-h-[92svh] flex-col overflow-hidden bg-[#0b0b0b] text-white">
        <div aria-hidden className="absolute inset-0 -z-10 opacity-70">
          {[photo(c.hero.image, hero), ...[hero2, hero3, hero4].map((src) => photo(null, src))].map((img, i) => (
            <Image
              key={i}
              {...img}
              alt=""
              priority={i === 0}
              fill
              sizes="100vw"
              // Arranca en -1,2 s para que la primera foto ya esté visible al cargar.
              style={{ animationDelay: `${i * 6 - 1.2}s` }}
              className="hero-slide object-cover object-[60%_center]"
            />
          ))}
        </div>
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-gradient-to-t from-[#0b0b0b] via-[#0b0b0b]/60 to-[#0b0b0b]/30"
        />

        <div className="mx-auto flex w-full max-w-[75rem] flex-1 flex-col justify-end px-4 pb-14 pt-28 sm:px-6 sm:pb-20">
          <p className="mb-5 w-fit rounded-full border border-white/20 px-4 py-1.5 text-xs font-medium uppercase tracking-[0.2em] text-white/80">
            <Highlight text={c.hero.eyebrow} />
          </p>
          <h1 className="max-w-3xl text-[2.6rem] font-black uppercase leading-[0.95] tracking-tight sm:text-6xl lg:text-7xl">
            <Highlight text={c.hero.titleLead} /> <span className="block text-[#c8f032]">{c.hero.titleAccent}</span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-white/80 sm:text-lg">
            <Highlight text={c.hero.lead} />
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href={appHref('/empezar')} className={`${BTN} ${LIME} hover:bg-[#d6f55c]`}>
              {c.hero.primaryCta} <ArrowRight aria-hidden className="size-4" />
            </Link>
            <Link
              prefetch={false}
              href={appHref('/buscar')}
              className={`${BTN} bg-white/10 text-white backdrop-blur hover:bg-white/20`}
            >
              {c.hero.secondaryCta}
            </Link>
          </div>
          {c.pricing.plans.length > 0 && (
            <a
              href="#precios"
              className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-md text-sm font-bold text-white underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-brand sm:w-auto"
            >
              Ver planes y precios
            </a>
          )}
        </div>
      </section>

      {/* Franja */}
      <div className={`${LIME} px-4 py-4`}>
        <ul className="mx-auto flex max-w-6xl flex-col items-center justify-center gap-x-8 gap-y-1.5 text-sm font-bold uppercase tracking-wide sm:flex-row">
          {c.strip.map((item, i) => (
            <li key={i} className="flex items-center gap-8">
              {i > 0 && (
                <span aria-hidden className="hidden sm:inline">
                  •
                </span>
              )}
              {item}
            </li>
          ))}
        </ul>
      </div>

      {/* Funciones */}
      <section id="funciones" className="mx-auto w-full max-w-[75rem] scroll-mt-24 px-4 py-20 sm:px-6 sm:py-28">
        <div className="grid gap-4 md:grid-cols-[1fr_1fr] md:items-end">
          <h2 className="text-3xl font-black uppercase leading-none tracking-tight sm:text-5xl">
            <Highlight text={c.features.title} />
          </h2>
          <p className="max-w-md text-base leading-relaxed text-muted-foreground md:justify-self-end">
            <Highlight text={c.features.lead} />
          </p>
        </div>
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {c.features.items.map((item, i) => {
            const Icon = ICONS[item.icon];
            return (
              <li key={i} className="grid content-start gap-4 rounded-3xl bg-card p-6 ring-1 ring-border">
                <span className={`grid size-12 place-items-center rounded-2xl ${LIME}`}>
                  <Icon aria-hidden className="size-6" />
                </span>
                <h3 className="text-lg font-bold">
                  <Highlight text={item.title} />
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  <Highlight text={item.text} />
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Bloque oscuro con foto. ring-white/10: en modo oscuro el negro se funde con el fondo; en claro no se ve. */}
      <section className="px-4 sm:px-6">
        <div className="dark mx-auto grid max-w-6xl overflow-hidden rounded-[2rem] bg-[#0b0b0b] text-white ring-1 ring-white/10 lg:grid-cols-2">
          <div className="grid content-center gap-6 p-8 sm:p-12">
            <h2 className="text-3xl font-black uppercase leading-none tracking-tight sm:text-5xl">
              <Highlight text={c.dark.titleLead} /> <span className="text-[#c8f032]">{c.dark.titleAccent}</span>
            </h2>
            <p className="leading-relaxed text-white/75">
              <Highlight text={c.dark.text} />
            </p>
            <Link href={appHref('/empezar')} className={`${BTN} ${LIME} w-fit hover:bg-[#d6f55c]`}>
              {c.dark.cta} <ArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
          <div className="relative min-h-72 lg:min-h-full">
            <Image
              {...photo(c.dark.image, banco)}
              alt=""
              fill
              sizes="(min-width: 1024px) 50vw, 100vw"
              className="object-cover"
            />
          </div>
        </div>
      </section>

      {/* Para el socio */}
      <section
        id="socios"
        className="mx-auto grid w-full max-w-[75rem] scroll-mt-24 items-center gap-12 px-4 py-20 sm:px-6 sm:py-28 lg:grid-cols-[1fr_24rem]"
      >
        <div className="grid gap-6">
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-muted-foreground">
            <Highlight text={c.member.eyebrow} />
          </p>
          <h2 className="text-3xl font-black uppercase leading-none tracking-tight sm:text-5xl">
            <Highlight text={c.member.title} />
          </h2>
          <p className="max-w-lg leading-relaxed text-muted-foreground">
            <Highlight text={c.member.text} />
          </p>
          {c.member.bullets.length > 0 && (
            <ul className="grid gap-3 text-sm font-medium">
              {c.member.bullets.map((t, i) => (
                <li key={i} className="flex items-center gap-3">
                  <span aria-hidden className="size-2 shrink-0 rounded-full bg-foreground" />
                  <Highlight text={t} />
                </li>
              ))}
            </ul>
          )}
          <div className="relative mt-2 hidden aspect-[16/7] overflow-hidden rounded-3xl sm:block">
            <Image
              {...photo(c.member.image, bici)}
              alt=""
              fill
              sizes="(min-width: 1024px) 660px, 100vw"
              className="object-cover"
            />
          </div>
        </div>
        {/* El carnet real de la app, con los tokens de la marca y datos de muestra. */}
        <div
          className="mx-auto w-full max-w-sm [&>article]:ring-1 [&>article]:ring-white/10"
          style={{ '--primary': '#0b0b0b', '--primary-foreground': '#ffffff' } as React.CSSProperties}
        >
          <MemberCard card={DEMO_CARD} />
          <p className="mt-3 text-center text-xs text-muted-foreground">Carnet de muestra</p>
        </div>
      </section>

      {/* Cómo funciona */}
      <section className="dark bg-[#0b0b0b] px-4 py-20 text-white sm:px-6 sm:py-28">
        <div className="mx-auto max-w-6xl">
          <h2 className="max-w-2xl text-3xl font-black uppercase leading-none tracking-tight sm:text-5xl">
            <Highlight text={c.steps.title} />
          </h2>
          <ol className="mt-12 grid gap-4 md:grid-cols-3">
            {c.steps.items.map((s, i) => (
              <li key={i} className="grid content-start gap-4 rounded-3xl bg-white/5 p-6 ring-1 ring-white/10 sm:p-8">
                <span className="text-5xl font-black text-[#c8f032]">{String(i + 1).padStart(2, '0')}</span>
                <h3 className="text-xl font-bold">
                  <Highlight text={s.title} />
                </h3>
                <p className="text-sm leading-relaxed text-white/70">
                  <Highlight text={s.text} />
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Precios: los arma la Admin desde los planes SaaS al publicar */}
      {c.pricing.plans.length > 0 && (
        <section id="precios" className="mx-auto w-full max-w-[75rem] scroll-mt-24 px-4 py-20 sm:px-6 sm:py-28">
          <div className="grid gap-4 text-center">
            <h2 className="text-3xl font-black uppercase leading-none tracking-tight sm:text-5xl">
              <Highlight text={c.pricing.title} />
            </h2>
            <p className="mx-auto max-w-lg leading-relaxed text-muted-foreground">
              <Highlight text={c.pricing.lead} />
            </p>
            <p className="text-sm font-medium">
              Primero creá tu gimnasio gratis. Después elegí el plan desde el panel, en Plan GymBrOS.
            </p>
          </div>
          <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {c.pricing.plans.map((p, i) => (
              <li key={i} className="grid content-start gap-6 rounded-3xl bg-card p-6 ring-1 ring-border">
                <h3 className="text-lg font-bold">{p.name}</h3>
                <p>
                  <span className="text-4xl font-black tracking-tight">{p.price}</span>
                  <span className="ml-1 text-sm text-muted-foreground">/ mes</span>
                </p>
                <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <Users aria-hidden className="size-4" /> {p.members}
                </p>
                {p.includes.length > 0 && (
                  <ul className="grid gap-2 text-sm text-muted-foreground">
                    {p.includes.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <Check aria-hidden className="mt-0.5 size-4 shrink-0" />
                        {item}
                      </li>
                    ))}
                  </ul>
                )}
                {p.comingSoon.length > 0 && (
                  <div className="grid gap-2 text-muted-foreground">
                    <p className="text-xs font-semibold uppercase">Próximamente</p>
                    <ul className="grid gap-1.5 text-sm">
                      {p.comingSoon.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <Link
                  href={appHref('/empezar')}
                  className={cn(
                    BTN,
                    'h-auto min-h-12 bg-primary px-3 py-2 text-center whitespace-normal text-primary-foreground hover:bg-primary/90',
                  )}
                >
                  Crear mi gimnasio gratis
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-center text-xs text-muted-foreground">
            <Highlight text={c.pricing.note} />
          </p>
        </section>
      )}

      {/* Seguridad */}
      {c.security.length > 0 && (
        <section className="px-4 sm:px-6">
          <ul className="mx-auto grid max-w-6xl gap-6 rounded-[2rem] bg-card p-8 ring-1 ring-border sm:p-12 md:grid-cols-3">
            {c.security.map((item, i) => {
              const Icon = ICONS[item.icon];
              return (
                <li key={i} className="flex gap-4">
                  <Icon aria-hidden className="mt-0.5 size-6 shrink-0" />
                  <div className="grid gap-1">
                    <h3 className="font-bold">
                      <Highlight text={item.title} />
                    </h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      <Highlight text={item.text} />
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Cierre */}
      <section className="px-4 py-20 sm:px-6 sm:py-28">
        <div className="dark relative isolate mx-auto grid max-w-6xl overflow-hidden rounded-[2rem] bg-[#0b0b0b] text-white ring-1 ring-white/10 md:grid-cols-[1fr_320px]">
          <div className="grid content-center gap-6 p-8 sm:p-12">
            <h2 className="text-3xl font-black uppercase leading-none tracking-tight sm:text-5xl">
              <Highlight text={c.closing.titleLead} /> <span className="text-[#c8f032]">{c.closing.titleAccent}</span>
            </h2>
            <p className="max-w-md leading-relaxed text-white/75">
              <Highlight text={c.closing.text} />
            </p>
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Link href={appHref('/empezar')} className={`${BTN} ${LIME} hover:bg-[#d6f55c]`}>
                {c.closing.primaryCta} <ArrowRight aria-hidden className="size-4" />
              </Link>
              <Link href={appHref('/login')} className={`${BTN} border border-white/25 text-white hover:bg-white/10`}>
                {c.closing.secondaryCta}
              </Link>
            </div>
          </div>
          <div className="relative hidden md:block">
            <Image {...photo(c.closing.image, mancuerna)} alt="" fill sizes="320px" className="object-cover" />
          </div>
        </div>
      </section>

      <footer className="dark bg-[#0b0b0b] px-4 py-12 text-white sm:px-6">
        <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-[1fr_auto] md:items-center">
          <div className="grid gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
            <img
              src="/brand/asset-2.svg"
              alt="GymBrOS"
              width={160}
              height={31}
              className="h-7 w-auto self-start justify-self-start"
            />
            <p className="text-sm text-white/60">
              <Highlight text={c.footer.tagline} />
            </p>
          </div>
          <nav aria-label="Legales y contacto" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/70">
            <Link href="/legal/terminos" className="hover:text-white">
              Términos
            </Link>
            <Link href="/legal/privacidad" className="hover:text-white">
              Privacidad
            </Link>
            <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-white">
              {SUPPORT_EMAIL}
            </a>
          </nav>
        </div>
        <p className="mx-auto mt-8 max-w-6xl border-t border-white/10 pt-6 text-xs text-white/60">© 2026 GymBrOS</p>
      </footer>

      {/* WhatsApp flotante: aparece cuando la Admin carga el número */}
      {whatsapp && (
        <a
          href={whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Escribinos por WhatsApp"
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-5 z-50 grid size-14 place-items-center rounded-full bg-[#25d366] text-white shadow-lg shadow-black/25 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#25d366]/50"
        >
          <MessageCircle aria-hidden className="size-7" />
        </a>
      )}
    </div>
  );
}
