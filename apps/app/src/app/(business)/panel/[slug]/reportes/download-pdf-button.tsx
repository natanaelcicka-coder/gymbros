'use client';

import { useState } from 'react';
import { FileDown, Share2 } from 'lucide-react';
import { Button } from '@gymbros/ui';

type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; file: File } | { kind: 'error'; message: string };

function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Baja el PDF del reporte. En el celular abre la hoja de compartir del sistema (Guardar en Archivos, WhatsApp, mail…). */
export function DownloadPdfButton({ href, filename }: { href: string; filename: string }) {
  const [state, setState] = useState<State>({ kind: 'idle' });

  async function deliver(file: File) {
    const touch = window.matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'Reporte del gimnasio' });
        setState({ kind: 'idle' });
      } catch (error) {
        const name = (error as { name?: string }).name;
        if (name === 'AbortError') setState({ kind: 'idle' }); // cerró la hoja de compartir
        // Safari pide que compartir salga directo de un toque: el archivo ya está, con otro toque se comparte.
        else if (name === 'NotAllowedError') setState({ kind: 'ready', file });
        else {
          download(file);
          setState({ kind: 'idle' });
        }
      }
      return;
    }
    download(file);
    setState({ kind: 'idle' });
  }

  async function onClick() {
    if (state.kind === 'ready') return deliver(state.file);
    setState({ kind: 'loading' });
    try {
      const res = await fetch(href, { cache: 'no-store' });
      if (!res.ok) {
        const text = res.status < 500 ? await res.text() : '';
        setState({ kind: 'error', message: text || 'No pudimos armar el PDF. Probá de nuevo.' });
        return;
      }
      await deliver(new File([await res.blob()], filename, { type: 'application/pdf' }));
    } catch {
      setState({ kind: 'error', message: 'No pudimos bajar el PDF. Revisá tu conexión y probá de nuevo.' });
    }
  }

  return (
    <>
      <Button type="button" variant="brand" onClick={onClick} disabled={state.kind === 'loading'}>
        {state.kind === 'ready' ? (
          <Share2 aria-hidden className="size-4" />
        ) : (
          <FileDown aria-hidden className="size-4" />
        )}
        {state.kind === 'loading' ? 'Armando el PDF…' : state.kind === 'ready' ? 'Compartir PDF' : 'Descargar PDF'}
      </Button>
      <p role="status" className="w-full text-sm empty:hidden">
        {state.kind === 'ready' ? 'Listo. Tocá “Compartir PDF” para guardarlo o mandarlo.' : ''}
        {state.kind === 'error' ? <span className="text-destructive">{state.message}</span> : null}
      </p>
    </>
  );
}
