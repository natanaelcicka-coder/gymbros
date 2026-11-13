import Image from 'next/image';
import Link from 'next/link';
import hero from '@/assets/landing/hero.jpg';
import hero2 from '@/assets/landing/hero-2.jpg';
import hero3 from '@/assets/landing/hero-3.jpg';
import hero4 from '@/assets/landing/hero-4.jpg';

/** Pantalla previa al lanzamiento: tapa la landing mientras COMING_SOON=1 (ver page.tsx). */
export function ComingSoon() {
  return (
    <div className="dark relative isolate flex min-h-svh flex-col overflow-hidden bg-[#0b0b0b] text-white">
      {/* Mismas fotos y fundido que la portada (clase hero-slide en globals.css). */}
      <div aria-hidden className="absolute inset-0 -z-10 opacity-60">
        {[hero, hero2, hero3, hero4].map((src, i) => (
          <Image
            key={i}
            src={src}
            alt=""
            placeholder="blur"
            priority={i === 0}
            fill
            sizes="100vw"
            style={{ animationDelay: `${i * 6 - 1.2}s` }}
            className="hero-slide object-cover object-[60%_center]"
          />
        ))}
      </div>
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-gradient-to-t from-[#0b0b0b] via-[#0b0b0b]/70 to-[#0b0b0b]/30"
      />

      <header className="mx-auto w-full max-w-[75rem] px-4 pt-6 sm:px-6">
        {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
        <img src="/brand/asset-2.svg" alt="GymBrOS" width={140} height={27} className="h-7 w-auto" />
      </header>

      <main className="mx-auto flex w-full max-w-[75rem] flex-1 flex-col justify-end px-4 pb-14 pt-20 sm:px-6 sm:pb-20">
        <p className="mb-5 flex w-fit items-center gap-2.5 rounded-full border border-white/20 px-4 py-1.5 text-xs font-medium uppercase tracking-[0.2em] text-white/80">
          <span aria-hidden className="size-2 rounded-full bg-[#c8f032] motion-safe:animate-pulse" />
          Muy pronto
        </p>
        <h1 className="max-w-4xl text-[2.6rem] font-black uppercase leading-[0.95] tracking-tight sm:text-6xl lg:text-7xl">
          La mejor plataforma <span className="block text-[#c8f032]">para gestionar tu gimnasio.</span>
        </h1>
        <p className="mt-6 max-w-xl text-base leading-relaxed text-white/80 sm:text-lg">
          Cuotas, check-in con QR y avisos en un solo lugar. Estamos terminando los últimos detalles para abrir.
        </p>
      </main>

      <footer className="mx-auto flex w-full max-w-[75rem] flex-wrap gap-x-5 gap-y-2 border-t border-white/10 px-4 py-6 text-xs text-white/60 sm:px-6">
        <span>© {new Date().getFullYear()} GymBrOS</span>
        <Link href="/legal/terminos" className="hover:text-white">
          Términos
        </Link>
        <Link href="/legal/privacidad" className="hover:text-white">
          Privacidad
        </Link>
      </footer>
    </div>
  );
}
