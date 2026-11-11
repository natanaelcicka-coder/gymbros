import type { Metadata } from 'next';
import type * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import localFont from 'next/font/local';
import {
  ArrowRight,
  BellRing,
  FileSpreadsheet,
  HeartPulse,
  LineChart,
  Lock,
  QrCode,
  ShieldCheck,
  TrendingUp,
  UserX,
  Users,
  Wallet,
} from 'lucide-react';
import { MemberCard } from '@/components/member-card';
import { SUPPORT_EMAIL } from '@/lib/support';
import hero from '@/assets/landing/hero.jpg';
import banco from '@/assets/landing/banco.jpg';
import bici from '@/assets/landing/bici.jpg';
import mancuerna from '@/assets/landing/mancuerna.jpg';

export const metadata: Metadata = {
  title: { absolute: 'GymBrOS · Cuotas, check-in y avisos para tu gimnasio' },
  description:
    'Registrá los pagos, mirá quién debe y dejá que tus socios entren con QR. Tu gimnasio sigue cobrando como siempre.',
};

const novaform = localFont({
  src: [
    { path: '../../fonts/novaform-regular.woff2', weight: '400' },
    { path: '../../fonts/novaform-medium.woff2', weight: '500' },
    { path: '../../fonts/novaform-bold.woff2', weight: '700' },
    { path: '../../fonts/novaform-black.woff2', weight: '900' },
  ],
  display: 'swap',
});

// Lima de la marca (logos en public/brand). Sobre lima, siempre texto negro: el blanco no se lee.
const LIME = 'bg-[#c8f032] text-[#0b0b0b]';
const BTN =
  'inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#c8f032]/50';

const FEATURES = [
  {
    Icon: Wallet,
    title: 'Cobros registrados',
    text: 'Anotá el pago en segundos y la cuota del socio se actualiza sola. Vos seguís cobrando como siempre.',
  },
  {
    Icon: QrCode,
    title: 'Check-in con QR',
    text: 'Una tablet en la recepción muestra un QR que cambia cada 30 segundos. El socio lo escanea y entra.',
  },
  {
    Icon: UserX,
    title: 'Morosos a la vista',
    text: 'La lista de quién debe y cuánto, lista para avisarle. Sin planillas ni cuadernos.',
  },
  { Icon: TrendingUp, title: 'Socios en riesgo', text: 'Mirá quién dejó de venir antes de que se dé de baja.' },
  {
    Icon: BellRing,
    title: 'Avisos automáticos',
    text: 'Vencimientos y aumentos llegan por email y notificación al celular del socio.',
  },
  {
    Icon: FileSpreadsheet,
    title: 'Importá tus socios',
    text: 'Guardá tu planilla como CSV, subila y empezá con todo cargado.',
  },
  { Icon: HeartPulse, title: 'Apto físico', text: 'Guardá el apto de cada socio cifrado, con fecha de vencimiento.' },
  { Icon: LineChart, title: 'Reportes', text: 'Ingresos, altas y asistencia del mes. Exportalos cuando quieras.' },
];

const STEPS = [
  { title: 'Creá tu gimnasio', text: 'Cargá tus planes y precios: mensual, trimestral, pase libre o lo que uses.' },
  {
    title: 'Sumá a tus socios',
    text: 'Importalos desde tu planilla o compartí el QR del gimnasio para que se sumen solos.',
  },
  { title: 'Abrí la puerta', text: 'Registrá los pagos y dejá la tablet con el QR en la recepción. Listo.' },
];

// atajo: copiados de supabase/seed.sql (planes del 05/11/2026); si cambian ahí, cambiarlos acá.
const PLANS = [
  { name: 'Free', price: '$ 0', members: 'Hasta 10 socios activos' },
  { name: 'Estándar', price: '$ 50.000', members: 'Hasta 100 socios activos' },
  { name: 'Plus', price: '$ 100.000', members: 'Hasta 599 socios activos' },
  { name: 'Max', price: '$ 130.000', members: 'Socios sin límite' },
];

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
};

export default function Home() {
  return (
    <div className={`${novaform.className} flex flex-col bg-[#f4f4f1] text-[#0b0b0b]`}>
      {/* Portada */}
      <section className="relative isolate flex min-h-[92svh] flex-col overflow-hidden bg-[#0b0b0b] text-white">
        <Image
          src={hero}
          alt=""
          priority
          placeholder="blur"
          sizes="100vw"
          className="absolute inset-0 -z-10 size-full object-cover object-[60%_center] opacity-70"
        />
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-gradient-to-t from-[#0b0b0b] via-[#0b0b0b]/60 to-[#0b0b0b]/30"
        />

        <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-5 sm:px-6">
          <Link
            href="/"
            aria-label="GymBrOS, inicio"
            className="rounded-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#c8f032]/50"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
            <img src="/brand/asset-2.svg" alt="GymBrOS" width={160} height={31} className="h-7 w-auto sm:h-8" />
          </Link>
          <nav aria-label="Secciones" className="hidden items-center gap-8 text-sm font-medium text-white/80 md:flex">
            <a href="#funciones" className="hover:text-white">
              Funciones
            </a>
            <a href="#socios" className="hover:text-white">
              Para el socio
            </a>
            <a href="#precios" className="hover:text-white">
              Precios
            </a>
          </nav>
          <Link href="/login" className={`${BTN} h-10 border border-white/25 px-5 text-white hover:bg-white/10`}>
            Ingresar
          </Link>
        </header>

        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-end px-4 pb-14 pt-24 sm:px-6 sm:pb-20">
          <p className="mb-5 w-fit rounded-full border border-white/20 px-4 py-1.5 text-xs font-medium uppercase tracking-[0.2em] text-white/80">
            Para gimnasios de Argentina
          </p>
          <h1 className="max-w-3xl text-[2.6rem] font-black uppercase leading-[0.95] tracking-tight sm:text-6xl lg:text-7xl">
            Tu gimnasio, <span className="block text-[#c8f032]">en orden.</span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-white/80 sm:text-lg">
            Cuotas, check-in con QR y avisos en un solo lugar. Vos cobrás como siempre: GymBrOS te ayuda a saber quién
            pagó, quién debe y quién entró.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/signup" className={`${BTN} ${LIME} hover:bg-[#d6f55c]`}>
              Crear mi gimnasio gratis <ArrowRight aria-hidden className="size-4" />
            </Link>
            <Link href="/buscar" className={`${BTN} bg-white/10 text-white backdrop-blur hover:bg-white/20`}>
              Soy socio, busco mi gimnasio
            </Link>
          </div>
        </div>
      </section>

      {/* Franja */}
      <div className={`${LIME} px-4 py-4`}>
        <ul className="mx-auto flex max-w-6xl flex-col items-center justify-center gap-x-8 gap-y-1.5 text-sm font-bold uppercase tracking-wide sm:flex-row">
          <li>Sin comisiones por cobro</li>
          <li aria-hidden className="hidden sm:block">
            •
          </li>
          <li>Tus socios no instalan nada</li>
          <li aria-hidden className="hidden sm:block">
            •
          </li>
          <li>Empezás gratis</li>
        </ul>
      </div>

      {/* Funciones */}
      <section id="funciones" className="mx-auto w-full max-w-6xl scroll-mt-6 px-4 py-20 sm:px-6 sm:py-28">
        <div className="grid gap-4 md:grid-cols-[1fr_1fr] md:items-end">
          <h2 className="text-3xl font-black uppercase leading-none tracking-tight sm:text-5xl">
            Todo lo de la recepción, en una pantalla
          </h2>
          <p className="max-w-md text-base leading-relaxed text-[#4a4a46] md:justify-self-end">
            Dejá el cuaderno y las planillas. GymBrOS ordena socios, cuotas y asistencia para que vos te ocupes del
            gimnasio.
          </p>
        </div>
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ Icon, title, text }) => (
            <li key={title} className="grid content-start gap-4 rounded-3xl bg-white p-6 ring-1 ring-black/5">
              <span className={`grid size-12 place-items-center rounded-2xl ${LIME}`}>
                <Icon aria-hidden className="size-6" />
              </span>
              <h3 className="text-lg font-bold">{title}</h3>
              <p className="text-sm leading-relaxed text-[#4a4a46]">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Bloque oscuro con foto */}
      <section className="px-4 sm:px-6">
        <div className="mx-auto grid max-w-6xl overflow-hidden rounded-[2rem] bg-[#0b0b0b] text-white lg:grid-cols-2">
          <div className="grid content-center gap-6 p-8 sm:p-12">
            <h2 className="text-3xl font-black uppercase leading-none tracking-tight sm:text-5xl">
              Vos cobrás. <span className="text-[#c8f032]">Nosotros llevamos la cuenta.</span>
            </h2>
            <p className="leading-relaxed text-white/75">
              GymBrOS no toca la plata de tus socios: no hay pasarela ni comisión. Te pagan en efectivo o por
              transferencia, como siempre, y vos lo registrás. El pago se aplica a la cuota más vieja y el socio ve su
              estado al instante.
            </p>
            <Link href="/signup" className={`${BTN} ${LIME} w-fit hover:bg-[#d6f55c]`}>
              Empezar ahora <ArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
          <div className="relative min-h-72 lg:min-h-full">
            <Image
              src={banco}
              alt="Socios entrenando en un gimnasio"
              placeholder="blur"
              sizes="(min-width: 1024px) 50vw, 100vw"
              className="absolute inset-0 size-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* Para el socio */}
      <section
        id="socios"
        className="mx-auto grid w-full max-w-6xl scroll-mt-6 items-center gap-12 px-4 py-20 sm:px-6 sm:py-28 lg:grid-cols-[1fr_400px]"
      >
        <div className="grid gap-6">
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-[#4a4a46]">Para el socio</p>
          <h2 className="text-3xl font-black uppercase leading-none tracking-tight sm:text-5xl">
            Su carnet, siempre en el bolsillo
          </h2>
          <p className="max-w-lg leading-relaxed text-[#4a4a46]">
            Cada socio tiene su carnet en el celular: ve su plan, cuándo vence y si está al día. Entra al sitio desde el
            navegador y lo agrega a la pantalla de inicio, sin bajar nada de ninguna tienda.
          </p>
          <ul className="grid gap-3 text-sm font-medium">
            {['Su cuota y el próximo vencimiento', 'Check-in con la cámara del celular', 'Los avisos del gimnasio'].map(
              (t) => (
                <li key={t} className="flex items-center gap-3">
                  <span aria-hidden className="size-2 rounded-full bg-[#0b0b0b]" />
                  {t}
                </li>
              ),
            )}
          </ul>
          <div className="relative mt-2 hidden aspect-[16/7] overflow-hidden rounded-3xl sm:block">
            <Image
              src={bici}
              alt="Socia entrenando en bicicleta fija"
              placeholder="blur"
              sizes="(min-width: 1024px) 660px, 100vw"
              className="object-cover"
              fill
            />
          </div>
        </div>
        {/* El carnet real de la app, con los tokens de la marca y datos de muestra. */}
        <div
          className="mx-auto w-full max-w-sm"
          style={{ '--primary': '#0b0b0b', '--primary-foreground': '#ffffff' } as React.CSSProperties}
        >
          <MemberCard card={DEMO_CARD} />
          <p className="mt-3 text-center text-xs text-[#6b6b66]">Carnet de muestra</p>
        </div>
      </section>

      {/* Cómo funciona */}
      <section className="bg-[#0b0b0b] px-4 py-20 text-white sm:px-6 sm:py-28">
        <div className="mx-auto max-w-6xl">
          <h2 className="max-w-2xl text-3xl font-black uppercase leading-none tracking-tight sm:text-5xl">
            Arrancás en una tarde
          </h2>
          <ol className="mt-12 grid gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li
                key={s.title}
                className="grid content-start gap-4 rounded-3xl bg-white/5 p-6 ring-1 ring-white/10 sm:p-8"
              >
                <span className="text-5xl font-black text-[#c8f032]">{String(i + 1).padStart(2, '0')}</span>
                <h3 className="text-xl font-bold">{s.title}</h3>
                <p className="text-sm leading-relaxed text-white/70">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Precios */}
      <section id="precios" className="mx-auto w-full max-w-6xl scroll-mt-6 px-4 py-20 sm:px-6 sm:py-28">
        <div className="grid gap-4 text-center">
          <h2 className="text-3xl font-black uppercase leading-none tracking-tight sm:text-5xl">
            Un plan para cada tamaño
          </h2>
          <p className="mx-auto max-w-lg leading-relaxed text-[#4a4a46]">
            Todas las funciones en todos los planes. Solo cambia cuántos socios activos tenés.
          </p>
        </div>
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PLANS.map((p) => (
            <li key={p.name} className="grid content-start gap-6 rounded-3xl bg-white p-6 ring-1 ring-black/5">
              <h3 className="text-lg font-bold">{p.name}</h3>
              <p>
                <span className="text-4xl font-black tracking-tight">{p.price}</span>
                <span className="ml-1 text-sm text-[#6b6b66]">/ mes</span>
              </p>
              <p className="flex items-center gap-2 text-sm font-medium text-[#4a4a46]">
                <Users aria-hidden className="size-4" /> {p.members}
              </p>
              <Link href="/signup" className={`${BTN} bg-[#0b0b0b] text-white hover:bg-[#2a2a2a]`}>
                Elegir {p.name}
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-center text-xs text-[#6b6b66]">Precios en pesos argentinos.</p>
      </section>

      {/* Seguridad */}
      <section className="px-4 sm:px-6">
        <ul className="mx-auto grid max-w-6xl gap-6 rounded-[2rem] bg-white p-8 ring-1 ring-black/5 sm:p-12 md:grid-cols-3">
          {[
            { Icon: Lock, title: 'Datos cifrados', text: 'Teléfonos, emails y aptos físicos se guardan cifrados.' },
            {
              Icon: ShieldCheck,
              title: 'Doble verificación',
              text: 'Todo el equipo del gimnasio entra con un código extra.',
            },
            {
              Icon: Users,
              title: 'Cada uno ve lo suyo',
              text: 'Ningún gimnasio ve los datos de otro, y cada socio ve solo los suyos.',
            },
          ].map(({ Icon, title, text }) => (
            <li key={title} className="flex gap-4">
              <Icon aria-hidden className="mt-0.5 size-6 shrink-0" />
              <div className="grid gap-1">
                <h3 className="font-bold">{title}</h3>
                <p className="text-sm leading-relaxed text-[#4a4a46]">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Cierre */}
      <section className="px-4 py-20 sm:px-6 sm:py-28">
        <div className="relative isolate mx-auto grid max-w-6xl overflow-hidden rounded-[2rem] bg-[#0b0b0b] text-white md:grid-cols-[1fr_320px]">
          <div className="grid content-center gap-6 p-8 sm:p-12">
            <h2 className="text-3xl font-black uppercase leading-none tracking-tight sm:text-5xl">
              Ordená tu gimnasio <span className="text-[#c8f032]">hoy.</span>
            </h2>
            <p className="max-w-md leading-relaxed text-white/75">
              Creá tu cuenta gratis y cargá tus primeros socios en minutos.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Link href="/signup" className={`${BTN} ${LIME} hover:bg-[#d6f55c]`}>
                Crear mi gimnasio <ArrowRight aria-hidden className="size-4" />
              </Link>
              <Link href="/login" className={`${BTN} border border-white/25 text-white hover:bg-white/10`}>
                Ya tengo cuenta
              </Link>
            </div>
          </div>
          <div className="relative hidden md:block">
            <Image src={mancuerna} alt="" placeholder="blur" sizes="320px" className="object-cover" fill />
          </div>
        </div>
      </section>

      <footer className="bg-[#0b0b0b] px-4 py-12 text-white sm:px-6">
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
            <p className="text-sm text-white/60">Cuotas, check-in y avisos para gimnasios de Argentina.</p>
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
        <p className="mx-auto mt-8 max-w-6xl border-t border-white/10 pt-6 text-xs text-white/40">© 2026 GymBrOS</p>
      </footer>
    </div>
  );
}
