// Outils de dessin des objets intégrés (v2.4) : aplats de couleur cernés d'un trait sombre, coins
// arrondis, comme le stickman. Repère : origine au centre de l'objet, y vers le bas, unités du monde.

export type ObjectPainter = (context: CanvasRenderingContext2D) => void;

/** Cerne commun à tous les objets : il se lit sur fond clair, l'aplat se lit sur fond sombre. */
export const OUTLINE = '#2f3440';
export const OUTLINE_WIDTH = 2.5;

export const METAL = '#c4ccd8';
export const METAL_LIGHT = '#e9edf3';
export const METAL_DARK = '#8d96a5';
export const WOOD = '#c98b4a';
export const WOOD_DARK = '#8a5a34';
export const GOLD = '#e8b13f';

type Path = (context: CanvasRenderingContext2D) => void;

/** Aplat, puis cerne. */
export function solid(context: CanvasRenderingContext2D, fill: string, path: Path, width = OUTLINE_WIDTH): void {
  context.beginPath();
  path(context);
  context.fillStyle = fill;
  context.fill();
  if (width > 0) stroke(context, OUTLINE, width, path);
}

export function stroke(context: CanvasRenderingContext2D, color: string, width: number, path: Path): void {
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = color;
  context.lineWidth = width;
  context.beginPath();
  path(context);
  context.stroke();
}

/** Trait épais cerné : le trait sombre d'abord, un peu plus large. */
export function tube(context: CanvasRenderingContext2D, color: string, width: number, path: Path): void {
  stroke(context, OUTLINE, width + OUTLINE_WIDTH, path);
  stroke(context, color, width, path);
}

/** Dessine à l'intérieur d'un contour (rayures, quartiers…). */
export function inside(context: CanvasRenderingContext2D, path: Path, draw: () => void): void {
  context.save();
  context.beginPath();
  path(context);
  context.clip();
  draw();
  context.restore();
}

export const polygon =
  (...points: ReadonlyArray<readonly [number, number]>): Path =>
  (context) => {
    points.forEach(([x, y], i) => (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
    context.closePath();
  };

export const segment =
  (ax: number, ay: number, bx: number, by: number): Path =>
  (context) => {
    context.moveTo(ax, ay);
    context.lineTo(bx, by);
  };

export const disc =
  (x: number, y: number, radius: number, radiusY = radius): Path =>
  (context) => context.ellipse(x, y, radius, radiusY, 0, 0, 2 * Math.PI);

/** Rectangle à coins arrondis (`roundRect` manque aux navigateurs un peu anciens). */
export const box =
  (x: number, y: number, width: number, height: number, radius = 0): Path =>
  (context) => {
    context.moveTo(x + radius, y);
    context.arcTo(x + width, y, x + width, y + height, radius);
    context.arcTo(x + width, y + height, x, y + height, radius);
    context.arcTo(x, y + height, x, y, radius);
    context.arcTo(x, y, x + width, y, radius);
    context.closePath();
  };
