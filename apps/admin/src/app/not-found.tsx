import Link from 'next/link';
import { Button } from '@gymbros/ui';
import { AuthFrame } from '@/components/auth-frame';

export default function NotFound() {
  return (
    <AuthFrame title="No encontramos esa página" lead="Puede que el link esté mal escrito o que ya no exista.">
      <Button asChild variant="brand">
        <Link href="/">Volver al inicio</Link>
      </Button>
    </AuthFrame>
  );
}
