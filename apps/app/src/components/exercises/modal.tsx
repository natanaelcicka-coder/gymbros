import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from '@gymbros/ui';

export function Modal({
  title,
  open = true,
  close,
  children,
  footer,
}: {
  title: ReactNode;
  open?: boolean;
  close: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const label = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const dialog = ref.current!;
    dialog.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
    };
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={label}
      onClose={(event) => {
        if (!event.currentTarget.open) close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      className="m-auto max-h-[92dvh] w-[calc(100%-1rem)] max-w-4xl overflow-hidden rounded-3xl border bg-card text-foreground shadow-xl backdrop:bg-black/70"
    >
      <div className="flex max-h-[92dvh] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3 md:px-6">
          <h2 id={label} className="min-w-0 text-lg font-bold leading-tight [overflow-wrap:anywhere] md:text-2xl">
            {title}
          </h2>
          <Button
            size="icon"
            variant="secondary"
            aria-label="Cerrar"
            className="rounded-full"
            onClick={() => ref.current?.close()}
          >
            <X aria-hidden />
          </Button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-4 md:p-6">{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t p-3">{footer}</div>}
      </div>
    </dialog>
  );
}
