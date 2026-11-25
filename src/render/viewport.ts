// Vue de l'éditeur (v2.3) : zoom et position, par-dessus le cadrage « Ajuster à l'écran ». La vue ne
// touche ni au Projet ni à l'export : elle vit dans la Session. Toutes les conversions entre l'écran
// (pixels CSS, origine en haut à gauche du canvas) et la scène (unités du monde, y vers le haut)
// passent par ce module : rendu, manipulation, dessin, cadre assombri. Pur.

import type { VideoFormat } from '../core/formats';
import { FIT_VIEW, type Vec2, type ViewState } from '../core/types';
import { FRAME_WORLD_HEIGHT, frameWorldSize } from '../model/format-fit';
import { createCamera, stageWorldHeight, type Camera, type Viewport } from './camera';

export { FIT_VIEW, type ViewState };
/** De 10 % à 800 %. */
export const ZOOM_LIMITS = { min: 0.1, max: 8 } as const;
/** Paliers des boutons − / + et de Ctrl/⌘ + − / +. */
const ZOOM_STEPS = [0.1, 0.125, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5, 2, 3, 4, 6, 8] as const;
/** Part du cadre (en pixels d'écran) qui reste toujours visible quand on déplace la vue. */
const KEEP_VISIBLE_PX = 64;
/** Marge autour d'un rectangle cadré par « Zoomer sur la sélection » (fraction de chaque côté). */
const RECT_MARGIN = 0.15;
/** Écart de la grille de fond à l'écran : au moins ceci, au plus le double. */
const GRID_MIN_PX = 16;

/** Taille de la scène à l'écran, en pixels CSS. */
export type ScreenSize = Viewport;

export interface ResolvedView {
  fit: boolean;
  zoom: number;
  center: Vec2;
  /** Pixels CSS de l'écran par unité du monde. */
  pixelsPerUnit: number;
  /** Hauteur de la scène visible, en unités du monde. */
  worldHeight: number;
  /** Taille du cadre de la vidéo, en unités du monde. */
  frameWidth: number;
  frameHeight: number;
  width: number;
  height: number;
}

/** Zoom de « Ajuster à l'écran » : le cadre entier avec sa marge (borné entre 10 % et 800 %). */
export function fitZoom(size: ScreenSize, format: VideoFormat): number {
  const pixelsPerUnit = size.height / stageWorldHeight(size, format);
  return clampZoom(toZoom(pixelsPerUnit, format));
}

export function resolveView(view: ViewState, size: ScreenSize, format: VideoFormat): ResolvedView {
  const fit = view.zoom === null;
  const zoom = fit ? fitZoom(size, format) : clampZoom(view.zoom ?? 1);
  const center = fit ? { x: 0, y: 0 } : view.center;
  const pixelsPerUnit = (zoom * format.height) / FRAME_WORLD_HEIGHT;
  const frame = frameWorldSize(format);
  return {
    fit,
    zoom,
    center,
    pixelsPerUnit,
    worldHeight: size.height / pixelsPerUnit,
    frameWidth: frame.width,
    frameHeight: frame.height,
    width: size.width,
    height: size.height,
  };
}

export function screenToScene(point: Vec2, size: ScreenSize, view: ViewState, format: VideoFormat): Vec2 {
  const { pixelsPerUnit, center } = resolveView(view, size, format);
  return {
    x: center.x + (point.x - size.width / 2) / pixelsPerUnit,
    y: center.y + (size.height / 2 - point.y) / pixelsPerUnit,
  };
}

export function sceneToScreen(point: Vec2, size: ScreenSize, view: ViewState, format: VideoFormat): Vec2 {
  const { pixelsPerUnit, center } = resolveView(view, size, format);
  return {
    x: size.width / 2 + (point.x - center.x) * pixelsPerUnit,
    y: size.height / 2 - (point.y - center.y) * pixelsPerUnit,
  };
}

/** Point d'un pointeur sur la scène (pixels CSS, avec la taille du canvas) → point de la scène. */
export function pointerToScene(pointer: Vec2 & ScreenSize, view: ViewState, format: VideoFormat): Vec2 {
  return screenToScene(pointer, pointer, view, format);
}

/** Distance à l'écran (pixels CSS) → distance dans la scène (ex. rayon de saisie d'une poignée). */
export function screenToSceneDistance(pixels: number, size: ScreenSize, view: ViewState, format: VideoFormat): number {
  return pixels / resolveView(view, size, format).pixelsPerUnit;
}

/** Zoome à `zoom` en gardant le point `point` de l'écran au même endroit de la scène. */
export function zoomAt(view: ViewState, size: ScreenSize, format: VideoFormat, point: Vec2, zoom: number): ViewState {
  const anchor = screenToScene(point, size, view, format);
  const next = clampZoom(zoom);
  const pixelsPerUnit = (next * format.height) / FRAME_WORLD_HEIGHT;
  const center = {
    x: anchor.x - (point.x - size.width / 2) / pixelsPerUnit,
    y: anchor.y - (size.height / 2 - point.y) / pixelsPerUnit,
  };
  return clampView({ zoom: next, center }, size, format);
}

/** Déplace la vue comme on glisse la scène de `dx`, `dy` pixels d'écran. */
export function panBy(view: ViewState, size: ScreenSize, format: VideoFormat, dx: number, dy: number): ViewState {
  const { zoom, center, pixelsPerUnit } = resolveView(view, size, format);
  return clampView({ zoom, center: { x: center.x - dx / pixelsPerUnit, y: center.y + dy / pixelsPerUnit } }, size, format);
}

/** Ramène la vue pour qu'une partie du cadre de la vidéo reste toujours à l'écran. */
export function clampView(view: ViewState, size: ScreenSize, format: VideoFormat): ViewState {
  if (view.zoom === null) return view;
  const { zoom, center, pixelsPerUnit, frameWidth, frameHeight } = resolveView(view, size, format);
  const keep = (frame: number, screen: number, value: number, sign: 1 | -1): number => {
    const half = (frame * pixelsPerUnit) / 2;
    const margin = Math.min(KEEP_VISIBLE_PX, half * 2, screen);
    // Position du centre du cadre à l'écran, ramenée pour que le cadre chevauche l'écran de `margin`.
    const position = screen / 2 - sign * value * pixelsPerUnit;
    const clamped = Math.min(screen - margin + half, Math.max(margin - half, position));
    return (sign * (screen / 2 - clamped)) / pixelsPerUnit;
  };
  const x = keep(frameWidth, size.width, center.x, 1);
  const y = keep(frameHeight, size.height, center.y, -1);
  if (x === view.center.x && y === view.center.y && zoom === view.zoom) return view;
  return { zoom, center: { x, y } };
}

/** Vue qui cadre un rectangle de la scène (« Zoomer sur la sélection »), avec une marge. */
export function zoomToRect(
  size: ScreenSize,
  format: VideoFormat,
  rect: { minX: number; minY: number; maxX: number; maxY: number },
): ViewState {
  const width = Math.max(rect.maxX - rect.minX, 1);
  const height = Math.max(rect.maxY - rect.minY, 1);
  const pixelsPerUnit = Math.min(size.width / width, size.height / height) * (1 - 2 * RECT_MARGIN);
  const zoom = clampZoom(toZoom(pixelsPerUnit, format));
  return clampView({ zoom, center: { x: (rect.minX + rect.maxX) / 2, y: (rect.minY + rect.maxY) / 2 } }, size, format);
}

/** Palier de zoom suivant (`direction` 1) ou précédent (-1). */
export function nextZoomStep(zoom: number, direction: 1 | -1): number {
  const epsilon = 1e-6;
  const steps = direction === 1 ? ZOOM_STEPS : [...ZOOM_STEPS].reverse();
  return steps.find((step) => (direction === 1 ? step > zoom + epsilon : step < zoom - epsilon)) ?? (direction === 1 ? ZOOM_LIMITS.max : ZOOM_LIMITS.min);
}

/**
 * Facteur des aides d'édition (poignées, cadres de sélection) : 1 en « Ajuster à l'écran », plus
 * petit dans la scène quand on zoome, pour qu'elles gardent la même taille à l'écran.
 */
export function helperScale(view: ViewState, size: ScreenSize, format: VideoFormat): number {
  return fitZoom(size, format) / resolveView(view, size, format).zoom;
}

/** Caméra du rendu WebGL pour la vue, sur un canvas de `physical` pixels. */
export function viewCamera(physical: Viewport, view: ResolvedView): Camera {
  return createCamera(physical, view.worldHeight, view.center);
}

/**
 * Grille de fond de la scène, accrochée au monde : son pas (puissance de 2, en unités) se resserre
 * quand on zoome, pour garder un écart lisible à l'écran. `offset` : position d'une ligne à l'écran.
 */
export function gridSpacing(view: ResolvedView): { worldStep: number; size: number; offsetX: number; offsetY: number } {
  let worldStep = 2 ** Math.ceil(Math.log2(GRID_MIN_PX / view.pixelsPerUnit));
  if (worldStep * view.pixelsPerUnit < GRID_MIN_PX) worldStep *= 2;
  const size = worldStep * view.pixelsPerUnit;
  const originX = view.width / 2 - view.center.x * view.pixelsPerUnit;
  const originY = view.height / 2 + view.center.y * view.pixelsPerUnit;
  const wrap = (value: number, period: number): number => ((value % period) + period) % period;
  // Lignes majeures toutes les 4 lignes : l'origine de la grille est alignée sur elles.
  return { worldStep, size, offsetX: wrap(originX, size * 4), offsetY: wrap(originY, size * 4) };
}

function toZoom(pixelsPerUnit: number, format: VideoFormat): number {
  return (pixelsPerUnit * FRAME_WORLD_HEIGHT) / format.height;
}

function clampZoom(zoom: number): number {
  return Number.isFinite(zoom) ? Math.min(ZOOM_LIMITS.max, Math.max(ZOOM_LIMITS.min, zoom)) : 1;
}
