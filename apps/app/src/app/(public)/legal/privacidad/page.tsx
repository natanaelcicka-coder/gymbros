import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacidad' };

// Atajo: texto provisorio hasta que el dueño cargue la política revisada (07_TAREAS_HUMANAS).
export default function PrivacyPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Política de privacidad</h1>
      <p className="text-sm">
        Versión provisoria {process.env.PRIVACY_VERSION ?? '2026-11-01'}. Guardamos tu nombre, tu email y tu teléfono
        para identificarte ante tu gimnasio. El teléfono se guarda cifrado: se muestra enmascarado salvo que el personal
        autorizado del gimnasio pida verlo por completo, y ese pedido queda auditado.
      </p>
      <p className="text-sm">
        La foto de perfil es opcional. La guardamos en un depósito privado, sin los datos ocultos que traen las fotos
        del celular (como la ubicación), y la ven solo vos y el personal de los gimnasios donde sos socio, para
        reconocerte al entrar. La podés cambiar o quitar cuando quieras desde tu perfil, y se borra si eliminás tu
        cuenta.
      </p>
      <p className="text-sm">No compartimos tus datos entre gimnasios ni los vendemos a terceros.</p>
      <p className="text-sm text-muted-foreground">
        El texto definitivo lo define el responsable del producto antes del piloto.
      </p>
    </main>
  );
}
