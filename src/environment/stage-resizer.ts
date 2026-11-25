// Taille de la scène (v2.3) : `stage:resize` (nouveau format, ancrage, adaptation du contenu) et
// `stage:recenter` deviennent un seul changement du Projet (`stage:transform`, une étape
// d'annulation), après avoir transformé le calque de dessin dans le navigateur.

import type { AppEventBus } from '../core/events';
import { normalizeFormat, type VideoFormat } from '../core/formats';
import type { Store } from '../core/store';
import { isIdentity, recenterTransform, stageTransform, type StageTransform } from '../model/stage-resize';

export interface StageResizerOptions {
  bus: AppEventBus;
  store: Store;
  /** Transforme le calque de dessin affiché ; renvoie toutes ses tuiles. */
  transformDrawing: (transform: StageTransform) => Record<string, string>;
}

export function connectStageResizer({ bus, store, transformDrawing }: StageResizerOptions): () => void {
  function apply(format: VideoFormat, transform: StageTransform): void {
    const { tiles } = store.state.project.present.environment.drawing;
    // Le calque n'est retouché que s'il a été peint et que le contenu bouge.
    const drawn = Object.keys(tiles).length > 0 && !isIdentity(transform);
    bus.emit('stage:transform', { format, transform, tiles: drawn ? transformDrawing(transform) : undefined });
  }

  const unsubscribers = [
    bus.on('stage:resize', ({ format, anchor, fitContent }) => {
      const target = normalizeFormat(format);
      apply(target, stageTransform(store.state.project.present.format, target, anchor, fitContent));
    }),
    bus.on('stage:recenter', () => {
      const project = store.state.project.present;
      apply(project.format, recenterTransform(project));
    }),
  ];
  return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
}
