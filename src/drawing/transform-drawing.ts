// Calque de dessin et taille de la scène (v2.3) : le calque est redessiné avec la transformation du
// contenu (agrandi avec une zone transparente, recadré selon l'ancrage, ou redimensionné quand le
// contenu est adapté), puis découpé en tuiles PNG. Navigateur uniquement (Canvas 2D).

import { DRAWING_LAYER, tileKey } from '../model/drawing-layer';
import type { StageTransform } from '../model/stage-resize';

/** Toutes les tuiles peintes du calque transformé (les tuiles vides sont omises). */
export function transformDrawing(source: CanvasImageSource, { scale, offset }: StageTransform): Record<string, string> {
  const { width, height, tileSize, pixelsPerUnit } = DRAWING_LAYER;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D indisponible');
  // Pixel du calque L → L' : même transformation que dans le monde (y vers le bas dans le calque).
  context.setTransform(scale, 0, 0, scale, (width / 2) * (1 - scale) + offset.x * pixelsPerUnit, (height / 2) * (1 - scale) - offset.y * pixelsPerUnit);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0);
  context.setTransform(1, 0, 0, 1, 0, 0);

  const tile = document.createElement('canvas');
  tile.width = tile.height = tileSize;
  const tileContext = tile.getContext('2d');
  if (!tileContext) throw new Error('Canvas 2D indisponible');
  const tiles: Record<string, string> = {};
  for (let row = 0; row < height / tileSize; row += 1) {
    for (let column = 0; column < width / tileSize; column += 1) {
      const pixels = context.getImageData(column * tileSize, row * tileSize, tileSize, tileSize).data;
      let empty = true;
      for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i] !== 0) {
          empty = false;
          break;
        }
      }
      if (empty) continue;
      tileContext.clearRect(0, 0, tileSize, tileSize);
      tileContext.drawImage(canvas, column * tileSize, row * tileSize, tileSize, tileSize, 0, 0, tileSize, tileSize);
      tiles[tileKey(column, row)] = tile.toDataURL('image/png');
    }
  }
  return tiles;
}
