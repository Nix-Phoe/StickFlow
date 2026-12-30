// Interpolation de la pose d'un personnage entre deux images clés (Fluidité V1) : linéaire,
// ou spline Catmull-Rom à travers les images clés voisines, avec un rythme éventuellement
// adouci (easing). Chaque personnage est interpolé indépendamment. Pur.

import type { FramePose, SkeletonNode, SmoothingCurve } from '../core/types';
import { normalizeAngle } from './angle';

/** Poses d'un personnage dans les images clés autour du segment interpolé `from` → `to`. */
export interface PoseNeighbours {
  before: FramePose;
  from: FramePose;
  to: FramePose;
  after: FramePose;
}

/** Ease-in-out cubique : lent au départ et à l'arrivée. */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** Spline de Catmull-Rom uniforme entre `p1` (t = 0) et `p2` (t = 1). */
export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3);
}

/** Mélange de quatre valeurs voisines (avant, départ, arrivée, après). */
export type Mix = (p0: number, p1: number, p2: number, p3: number) => number;

/**
 * Partie d'un intervalle (entre deux images clés ordinaires) couverte par un segment. Une frame
 * retouchée coupe l'intervalle en segments inégaux : le rythme de la courbe reste celui de
 * l'intervalle entier, et la spline tient compte des durées pour rester continue.
 */
export interface SegmentSpan {
  /** Début et fin du segment dans l'intervalle, de 0 à 1. */
  start: number;
  end: number;
  /** Durée une fois la courbe appliquée (1 = intervalle entier). */
  length: number;
}

export interface SegmentTiming extends SegmentSpan {
  /** Durées des segments voisins. */
  before: number;
  after: number;
}

const ease = (t: number, curve: SmoothingCurve): number => (curve === 'ease-in-out' ? easeInOutCubic(t) : t);

export const spanOf = (start: number, end: number, curve: SmoothingCurve): SegmentSpan => ({
  start,
  end,
  length: ease(end, curve) - ease(start, curve),
});

const WHOLE: SegmentTiming = { start: 0, end: 1, length: 1, before: 1, after: 1 };

/** Mélange à la fraction `t` du segment, selon la courbe. */
export function mixer(t: number, curve: SmoothingCurve, { start, end, length, before, after }: SegmentTiming = WHOLE): Mix {
  if (curve === 'linear') return (_p0, p1, p2) => p1 + (p2 - p1) * t;
  const time = (ease(start + (end - start) * t, curve) - ease(start, curve)) / length;
  // Voisines ramenées à la durée du segment (1 si toutes les durées sont égales).
  const k0 = (2 * length) / (before + length);
  const k3 = (2 * length) / (length + after);
  return (p0, p1, p2, p3) => catmullRom(p2 - (p2 - p0) * k0, p1, p2, p1 + (p3 - p1) * k3, time);
}

/** Mélange d'angles, déroulés autour du départ pour que la spline ne fasse pas de tour complet. */
export function mixAngles(mix: Mix, before: number, from: number, to: number, after: number): number {
  const p0 = from + normalizeAngle(before - from);
  const p2 = from + normalizeAngle(to - from);
  const p3 = p2 + normalizeAngle(after - to);
  return mix(p0, from, p2, p3);
}

/**
 * Pose à la fraction `t` (0 → 1) du segment `from` → `to`.
 * - `linear` : droite entre les deux images clés ;
 * - `smooth` : spline passant par les images clés, continue de l'une à l'autre ;
 * - `ease-in-out` : même spline, ralentie près des images clés.
 * Les angles tournent toujours par le plus court chemin ; un nœud non posé part de son angle de repos.
 */
export function interpolatePose(
  { before, from, to, after }: PoseNeighbours,
  t: number,
  curve: SmoothingCurve,
  skeleton: readonly SkeletonNode[],
  timing?: SegmentTiming,
): FramePose {
  const mix = mixer(t, curve, timing);
  const pose: Record<string, number> = {};
  for (const id of new Set([...Object.keys(from.pose), ...Object.keys(to.pose)])) {
    const rest = skeleton.find((n) => n.id === id)?.angle ?? 0;
    const angle = (frame: FramePose): number => frame.pose[id] ?? rest;
    pose[id] = mixAngles(mix, angle(before), angle(from), angle(to), angle(after));
  }

  const axis = (read: (frame: FramePose) => number): number => mix(read(before), read(from), read(to), read(after));
  return {
    pose,
    rootPosition: { x: axis((k) => k.rootPosition.x), y: axis((k) => k.rootPosition.y) },
  };
}
