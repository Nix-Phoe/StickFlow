// Gestes sur la scène (v2.3) : un seul doigt (ou la souris, le stylet) édite — nœuds, formes,
// dessin — ; deux doigts zooment (pincement, autour de son centre) et déplacent la vue ; un double
// tape à deux doigts revient à « Ajuster à l'écran ». En mode déplacement (Espace maintenu, clic
// molette, outil Main), un glisser déplace la vue. Un premier doigt est retenu un court instant :
// si un second le rejoint, c'est un pincement et rien n'est édité. Pur : le DOM fournit les pointeurs.

import type { Vec2 } from '../core/types';

/** Le doigt retenu commence l'édition après ce délai, ou dès qu'il bouge de plus de `SLOP_PX`. */
export const TOUCH_HOLD_MS = 90;
const SLOP_PX = 8;
/** Un tape à deux doigts : bref et presque immobile ; deux tapes assez proches = « Ajuster ». */
const TAP_MAX_MS = 250;
const TAP_MAX_TRAVEL_PX = 12;
const DOUBLE_TAP_MS = 350;

export interface GesturePointer {
  id: number;
  type: 'mouse' | 'pen' | 'touch';
  /** 0 = principal, 1 = molette. */
  button: number;
  x: number;
  y: number;
}

export interface StageGestureOptions<T> {
  editDown(payload: T): void;
  editMove(payload: T): void;
  editUp(payload: T): void;
  /** Déplace la vue comme on glisse la scène (pixels). */
  pan(dx: number, dy: number): void;
  /** Zoome d'un facteur autour d'un point de l'écran. */
  zoom(factor: number, at: Vec2): void;
  fit(): void;
  now?: () => number;
  /** Programme `callback` après `ms` ; renvoie de quoi l'annuler. */
  setTimer?: (callback: () => void, ms: number) => () => void;
}

export interface StageGestures<T> {
  /** `pan` : le glisser déplace la vue (Espace, clic molette, outil Main). */
  down(pointer: GesturePointer, payload: T, pan: boolean): void;
  move(pointer: GesturePointer, payload: T): void;
  up(pointer: GesturePointer, payload: T): void;
  /** La vue a été déplacée depuis le dernier appel (Espace maintenu puis relâché : pas de lecture). */
  panned(): boolean;
  reset(): void;
}

type State<T> =
  | { kind: 'idle' }
  | { kind: 'pending'; id: number; start: Vec2; payloads: T[]; cancelTimer: () => void }
  | { kind: 'edit'; id: number }
  | { kind: 'pan'; id: number; last: Vec2 }
  | { kind: 'pinch'; started: number; travel: number; centroid: Vec2; distance: number }
  /** Après un pincement : on attend que tous les doigts se lèvent. */
  | { kind: 'ignore' };

export function createStageGestures<T>(options: StageGestureOptions<T>): StageGestures<T> {
  const now = options.now ?? (() => performance.now());
  const setTimer =
    options.setTimer ??
    ((callback: () => void, ms: number) => {
      const id = window.setTimeout(callback, ms);
      return () => window.clearTimeout(id);
    });
  const touches = new Map<number, Vec2>();
  let state: State<T> = { kind: 'idle' };
  let lastTwoFingerTap = Number.NEGATIVE_INFINITY;
  let didPan = false;

  function flush(): void {
    if (state.kind !== 'pending') return;
    const { id, payloads, cancelTimer } = state;
    cancelTimer();
    state = { kind: 'edit', id };
    const [first, ...moves] = payloads;
    if (first !== undefined) options.editDown(first);
    for (const payload of moves) options.editMove(payload);
  }

  function pinchMetrics(): { centroid: Vec2; distance: number } {
    const [a, b] = [...touches.values()];
    if (!a || !b) return { centroid: { x: 0, y: 0 }, distance: 1 };
    return { centroid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  function startPinch(): void {
    if (state.kind === 'pending') state.cancelTimer();
    state = { kind: 'pinch', started: now(), travel: 0, ...pinchMetrics() };
  }

  return {
    down(pointer, payload, pan) {
      if (pointer.type === 'touch') touches.set(pointer.id, { x: pointer.x, y: pointer.y });
      if (state.kind === 'pending' && pointer.type === 'touch' && touches.size === 2) {
        startPinch();
        return;
      }
      // Un geste est déjà en cours : le nouveau pointeur est ignoré (un seul doigt édite).
      if (state.kind !== 'idle') return;
      if (pan || pointer.button === 1) {
        state = { kind: 'pan', id: pointer.id, last: { x: pointer.x, y: pointer.y } };
        return;
      }
      if (pointer.button !== 0) return;
      if (pointer.type !== 'touch') {
        state = { kind: 'edit', id: pointer.id };
        options.editDown(payload);
        return;
      }
      const cancelTimer = setTimer(flush, TOUCH_HOLD_MS);
      state = { kind: 'pending', id: pointer.id, start: { x: pointer.x, y: pointer.y }, payloads: [payload], cancelTimer };
    },

    move(pointer, payload) {
      if (pointer.type === 'touch' && touches.has(pointer.id)) touches.set(pointer.id, { x: pointer.x, y: pointer.y });
      switch (state.kind) {
        case 'pending':
          if (pointer.id !== state.id) return;
          state.payloads.push(payload);
          if (Math.hypot(pointer.x - state.start.x, pointer.y - state.start.y) > SLOP_PX) flush();
          return;
        case 'edit':
          if (pointer.id === state.id) options.editMove(payload);
          return;
        case 'pan': {
          if (pointer.id !== state.id) return;
          const dx = pointer.x - state.last.x;
          const dy = pointer.y - state.last.y;
          state.last = { x: pointer.x, y: pointer.y };
          if (dx !== 0 || dy !== 0) {
            didPan = true;
            options.pan(dx, dy);
          }
          return;
        }
        case 'pinch': {
          if (!touches.has(pointer.id) || touches.size < 2) return;
          const { centroid, distance } = pinchMetrics();
          const factor = distance / state.distance;
          const dx = centroid.x - state.centroid.x;
          const dy = centroid.y - state.centroid.y;
          state.travel += Math.abs(distance - state.distance) + Math.hypot(dx, dy);
          if (factor !== 1) options.zoom(factor, centroid);
          if (dx !== 0 || dy !== 0) options.pan(dx, dy);
          state.centroid = centroid;
          state.distance = distance;
          return;
        }
        default:
          return;
      }
    },

    up(pointer, payload) {
      touches.delete(pointer.id);
      switch (state.kind) {
        case 'pending':
          if (pointer.id !== state.id) return;
          flush();
          options.editUp(payload);
          state = { kind: 'idle' };
          return;
        case 'edit':
          if (pointer.id !== state.id) return;
          options.editUp(payload);
          state = { kind: 'idle' };
          return;
        case 'pan':
          if (pointer.id === state.id) state = { kind: 'idle' };
          return;
        case 'pinch': {
          const isTap = now() - state.started <= TAP_MAX_MS && state.travel <= TAP_MAX_TRAVEL_PX;
          if (isTap) {
            if (now() - lastTwoFingerTap <= DOUBLE_TAP_MS) {
              lastTwoFingerTap = Number.NEGATIVE_INFINITY;
              options.fit();
            } else lastTwoFingerTap = now();
          }
          state = touches.size === 0 ? { kind: 'idle' } : { kind: 'ignore' };
          return;
        }
        case 'ignore':
          if (touches.size === 0) state = { kind: 'idle' };
          return;
        default:
          return;
      }
    },

    panned() {
      const value = didPan;
      didPan = false;
      return value;
    },

    reset() {
      if (state.kind === 'pending') state.cancelTimer();
      state = { kind: 'idle' };
      touches.clear();
    },
  };
}
