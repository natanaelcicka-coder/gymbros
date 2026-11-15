'use client';

import { Component, type ReactNode } from 'react';

/**
 * Límite de error solo para el visor 3D: si su bloque no baja (mala señal) o Three.js lanza (contexto WebGL perdido),
 * se muestra `fallback` y el resto de la pantalla (medidas, números, historial) sigue andando.
 */
export class BodyViewerBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
