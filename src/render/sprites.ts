// Images des objets (v2.4) pour les deux rendus : le Canvas 2D dessine les objets intégrés en
// vectoriel, WebGL les reçoit en texture, dessinée une seule fois par objet (comme une image importée).

import type { BuiltinObjectId, ObjectSource } from '../core/types';
import { BUILTIN_OBJECTS } from '../model/builtin-objects';
import { OBJECT_PAINTERS } from '../objects/builtin';

/** Image décodée d'un asset ; `null` tant qu'elle n'est pas prête, ou si elle a disparu. */
export type AssetLookup = (assetId: string) => ImageBitmap | null;

export const NO_ASSETS: AssetLookup = () => null;

/** Un objet posé dans le monde (centre, taille, angle trigonométrique). */
export interface SpriteInstance {
  source: ObjectSource;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  flipped: boolean;
  opacity: number;
}

/** Long côté de la texture d'un objet intégré : net jusqu'à un fort zoom. */
export const BUILTIN_TEXTURE_SIDE = 1024;

const rasterized = new Map<BuiltinObjectId, HTMLCanvasElement>();

/** Dessin d'un objet intégré, à sa boîte, dans un canvas gardé pour toute la session. */
export function builtinTexture(id: BuiltinObjectId): HTMLCanvasElement {
  let canvas = rasterized.get(id);
  if (!canvas) {
    canvas = document.createElement('canvas');
    const { width, height } = BUILTIN_OBJECTS[id];
    const scale = BUILTIN_TEXTURE_SIDE / Math.max(width, height);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext('2d');
    if (context) paintBuiltin(context, id, canvas.width, canvas.height);
    rasterized.set(id, canvas);
  }
  return canvas;
}

/** Dessine un objet intégré dans la boîte `width` × `height`, coin haut-gauche à l'origine. */
export function paintBuiltin(context: CanvasRenderingContext2D, id: BuiltinObjectId, width: number, height: number): void {
  const base = BUILTIN_OBJECTS[id];
  context.save();
  context.translate(width / 2, height / 2);
  context.scale(width / base.width, height / base.height);
  OBJECT_PAINTERS[id](context);
  context.restore();
}
