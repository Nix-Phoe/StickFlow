// Navigation dans la vue de l'éditeur (v2.3) : zoom (niveau, palier, facteur autour d'un point),
// déplacement, « Ajuster à l'écran », « Zoomer sur la sélection ». Les sauts s'animent en douceur
// (sauf mouvement réduit). La vue est dans la Session : elle ne change ni le Projet, ni l'export.
// Sans DOM : écoute le bus (la taille de la scène vient de `canvas:resize`) et met à jour le store.

import type { AppEventBus } from '../core/events';
import { activeFrame } from '../core/selectors';
import type { Store } from '../core/store';
import { FIT_VIEW, type Vec2, type ViewState } from '../core/types';
import { characterBounds } from '../model/character';
import { objectBounds } from '../model/scene-object';
import { shapeOutline } from '../model/shape';
import { nextZoomStep, panBy, resolveView, zoomAt, zoomToRect, type ScreenSize } from '../render/viewport';

/** Durée d'un saut animé (ajuster, 100 %, palier). */
export const VIEW_ANIMATION_MS = 200;
/** Épaisseur des traits d'un personnage à la taille 1, pour cadrer la sélection. */
const STROKE_WIDTH = 9;

export interface ViewNavigationOptions {
  bus: AppEventBus;
  store: Store;
  /** Planificateur d'images (injectable pour les tests). */
  schedule?: (callback: (time: number) => void) => unknown;
  cancel?: () => void;
  reducedMotion?: () => boolean;
}

export function connectViewNavigation({
  bus,
  store,
  schedule = (callback) => requestAnimationFrame(callback),
  cancel,
  reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
}: ViewNavigationOptions): () => void {
  /** Taille de la scène en pixels CSS (comme les pointeurs). */
  let size: ScreenSize = { width: 1, height: 1 };
  let animation: { token: number } | null = null;
  let tokens = 0;
  let pendingRequest: unknown = null;

  const format = () => store.state.project.present.format;
  const current = (): ViewState => store.state.session.view;
  const setView = (view: ViewState): void => {
    if (view !== current()) store.update((s) => ({ session: { ...s.session, view } }));
  };

  function stop(): void {
    animation = null;
    if (pendingRequest !== null) {
      if (cancel) cancel();
      else cancelAnimationFrame(pendingRequest as number);
      pendingRequest = null;
    }
  }

  /** Va à `target` (en animant si demandé), puis garde `final` (ex. « Ajuster », qui suit la taille). */
  function go(target: ViewState, animate: boolean, final: ViewState = target): void {
    stop();
    if (!animate || reducedMotion()) {
      setView(final);
      return;
    }
    const from = resolveView(current(), size, format());
    const to = resolveView(target, size, format());
    tokens += 1;
    const token = tokens;
    animation = { token };
    let start: number | null = null;
    const step = (time: number): void => {
      pendingRequest = null;
      if (animation?.token !== token) return;
      start ??= time;
      const t = Math.min(1, (time - start) / VIEW_ANIMATION_MS);
      if (t >= 1) {
        animation = null;
        setView(final);
        return;
      }
      const eased = 1 - (1 - t) ** 3;
      // Zoom interpolé en échelle logarithmique : la vitesse paraît constante.
      const zoom = from.zoom * (to.zoom / from.zoom) ** eased;
      const center = { x: from.center.x + (to.center.x - from.center.x) * eased, y: from.center.y + (to.center.y - from.center.y) * eased };
      setView({ zoom, center });
      pendingRequest = schedule(step);
    };
    pendingRequest = schedule(step);
  }

  const screenCenter = (): Vec2 => ({ x: size.width / 2, y: size.height / 2 });

  /** Rectangle de la sélection dans la frame active (personnage, objet ou forme), ou `null`. */
  function selectionBounds(): { minX: number; minY: number; maxX: number; maxY: number } | null {
    const { project, session } = store.state;
    const shape = project.present.environment.shapes.find((s) => s.id === session.selectedShapeId);
    if (shape) {
      const points = shapeOutline(shape);
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
    }
    const object = project.present.objects.find((o) => o.id === session.selectedObjectId);
    const objectPose = object && activeFrame(store.state)?.frame.objects[object.id];
    if (object && objectPose) return objectBounds(object, objectPose);
    const character = project.present.characters.find((c) => c.id === session.selectedCharacterId);
    const pose = character ? activeFrame(store.state)?.frame.poses[character.id] : undefined;
    return character && pose ? characterBounds(character, pose, STROKE_WIDTH) : null;
  }

  const unsubscribers = [
    bus.on('canvas:resize', ({ width, height, pixelRatio }) => {
      size = { width: width / pixelRatio, height: height / pixelRatio };
    }),
    bus.on('view:zoom', ({ zoom, step, factor, at, animate = false }) => {
      const resolved = resolveView(current(), size, format());
      const level = zoom ?? (step ? nextZoomStep(resolved.zoom, step) : resolved.zoom * (factor ?? 1));
      go(zoomAt(current(), size, format(), at ?? screenCenter(), level), animate);
    }),
    bus.on('view:pan', ({ dx, dy }) => {
      stop();
      setView(panBy(current(), size, format(), dx, dy));
    }),
    bus.on('view:fit', ({ animate = false }) => go(FIT_VIEW, animate)),
    bus.on('view:selection', () => {
      const bounds = selectionBounds();
      if (bounds) go(zoomToRect(size, format(), bounds), true);
      else go(FIT_VIEW, true);
    }),
    bus.on('view:options', (options) =>
      store.update((s) => ({ session: { ...s.session, viewOptions: { ...s.session.viewOptions, ...options } } })),
    ),
    // Un autre projet ouvert dans l'éditeur (« Ouvrir ») : la vue repart en « Ajuster à l'écran ».
    store.watch(
      (s) => s.session.documentId,
      () => go(FIT_VIEW, false),
    ),
  ];

  return () => {
    stop();
    unsubscribers.forEach((unsubscribe) => unsubscribe());
  };
}
