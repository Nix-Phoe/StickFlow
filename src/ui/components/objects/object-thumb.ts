import type { ObjectSource } from '../../../core/types';
import { baseSize } from '../../../model/scene-object';
import { paintBuiltin, type AssetLookup } from '../../../render/sprites';

/** Marge autour du dessin, en part du côté. */
const PADDING = 0.08;

/** Dessine un objet entier, centré, dans toute la surface de `canvas`. */
export function paintObjectThumb(canvas: HTMLCanvasElement, source: ObjectSource, asset: AssetLookup): void {
  const context = canvas.getContext('2d');
  const { width, height } = canvas;
  if (!context || width === 0 || height === 0) return;
  context.clearRect(0, 0, width, height);
  const size = baseSize(source);
  const inner = 1 - 2 * PADDING;
  const scale = Math.min((width * inner) / size.width, (height * inner) / size.height);
  const w = size.width * scale;
  const hgt = size.height * scale;
  context.save();
  context.translate((width - w) / 2, (height - hgt) / 2);
  if (source.type === 'builtin') paintBuiltin(context, source.id, w, hgt);
  else {
    const image = asset(source.assetId);
    context.imageSmoothingQuality = 'high';
    if (image) context.drawImage(image, 0, 0, w, hgt);
  }
  context.restore();
}
