// Catalogue des objets intégrés (v2.4) : catégorie, taille de base et zones de saisie. Leur dessin
// est dans src/objects/builtin/, dans le même repère : origine au centre, y vers le BAS, unités du monde.

import type { BuiltinObjectId, Vec2 } from '../core/types';

export const OBJECT_CATEGORIES = ['weapons', 'sport', 'accessories'] as const;
export type ObjectCategory = (typeof OBJECT_CATEGORIES)[number];

/** Zone de saisie : une capsule (trait épais) qui suit le dessin, pour ne pas capter les clics dans son vide. */
export interface GrabZone {
  a: Vec2;
  b: Vec2;
  radius: number;
}

export interface BuiltinObject {
  category: ObjectCategory;
  /** Taille à 100 %, en unités du monde (le cadre en mesure 400 de haut). */
  width: number;
  height: number;
  zones: readonly GrabZone[];
}

const zone = (ax: number, ay: number, bx: number, by: number, radius: number): GrabZone => ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, radius });

export const BUILTIN_OBJECTS: Record<BuiltinObjectId, BuiltinObject> = {
  sword: { category: 'weapons', width: 32, height: 116, zones: [zone(0, -50, 0, 50, 7), zone(-11, 26, 11, 26, 4)] },
  dagger: { category: 'weapons', width: 24, height: 58, zones: [zone(0, -23, 0, 23, 6), zone(-8, 7, 8, 7, 4)] },
  axe: { category: 'weapons', width: 50, height: 108, zones: [zone(-8, -48, -8, 48, 5), zone(2, -32, 8, -32, 16)] },
  bow: {
    category: 'weapons',
    width: 40,
    height: 124,
    zones: [zone(-13, -56, 9, -30, 5), zone(9, -30, 14, 0, 5), zone(14, 0, 9, 30, 5), zone(9, 30, -13, 56, 5), zone(-14, -54, -14, 54, 4)],
  },
  shield: { category: 'weapons', width: 66, height: 78, zones: [zone(0, -8, 0, 4, 31)] },
  'soccer-ball': { category: 'sport', width: 40, height: 40, zones: [zone(0, 0, 0, 0, 20)] },
  basketball: { category: 'sport', width: 44, height: 44, zones: [zone(0, 0, 0, 0, 22)] },
  'tennis-racket': { category: 'sport', width: 44, height: 112, zones: [zone(0, -34, 0, -26, 21), zone(0, 0, 0, 50, 5)] },
  'hockey-stick': { category: 'sport', width: 52, height: 140, zones: [zone(-19, -63, 6, 58, 5), zone(6, 62, 20, 62, 6)] },
  'baseball-bat': { category: 'sport', width: 20, height: 104, zones: [zone(0, -42, 0, -8, 9), zone(0, -8, 0, 46, 5)] },
  bottle: { category: 'accessories', width: 28, height: 64, zones: [zone(0, -12, 0, 18, 13), zone(0, -24, 0, -20, 7)] },
  whistle: { category: 'accessories', width: 44, height: 30, zones: [zone(-7, 2, -7, 2, 13), zone(-4, -5, 15, -5, 6)] },
  dumbbell: { category: 'accessories', width: 76, height: 34, zones: [zone(-28, 0, 28, 0, 8), zone(-26, -7, -26, 7, 9), zone(26, -7, 26, 7, 9)] },
  cone: { category: 'accessories', width: 46, height: 50, zones: [zone(0, -18, 0, 12, 7), zone(-15, 18, 15, 18, 7), zone(-6, 8, 6, 8, 8)] },
  stopwatch: { category: 'accessories', width: 42, height: 52, zones: [zone(0, 5, 0, 5, 20), zone(0, -20, 0, -16, 6)] },
};
