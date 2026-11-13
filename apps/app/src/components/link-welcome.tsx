import Link from 'next/link';
import { Button } from '@gymbros/ui';
import { AuthShell } from '@/components/auth-shell';

/** Bienvenida de /j/ e /i/ para quien todavía no tiene sesión: de qué gimnasio es y cómo seguir. */
export function LinkWelcome({
  title,
  lead,
  logoUrl,
  gymName,
  next,
  signupLabel,
}: {
  title: string;
  lead: string;
  logoUrl: string | null;
  gymName: string;
  next: string;
  signupLabel: string;
}) {
  const query = `?next=${encodeURIComponent(next)}`;
  return (
    <AuthShell title={title} lead={lead}>
      {logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- logo público del bucket gym-logos
        <img
          src={logoUrl}
          alt={`Logo de ${gymName}`}
          width={96}
          height={96}
          className="size-24 rounded-2xl object-cover"
        />
      )}
      <div className="grid gap-3">
        <Button asChild>
          <Link href={`/signup${query}`}>{signupLabel}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={`/login${query}`}>Ya tengo cuenta</Link>
        </Button>
      </div>
    </AuthShell>
  );
}

/** Link revocado, vencido o inventado. */
export function LinkInvalid({ signedIn }: { signedIn: boolean }) {
  return (
    <AuthShell title="Este código ya no funciona" lead="Pedile uno nuevo al gimnasio.">
      <Link className="text-sm underline underline-offset-4" href={signedIn ? '/inicio' : '/login'}>
        {signedIn ? 'Volver al inicio' : 'Ir a ingresar'}
      </Link>
    </AuthShell>
  );
}
