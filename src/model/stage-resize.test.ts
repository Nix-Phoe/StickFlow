import { describe, expect, it } from 'vitest';

import { presetFormat } from '../core/formats';
import { testCharacter, testFrame, testProject, testShape } from '../test/fixtures';
import {
  applyStageTransform,
  contentBounds,
  IDENTITY_TRANSFORM,
  recenterTransform,
  STAGE_ANCHORS,
  stageTransform,
  transformPoint,
} from './stage-resize';

const center = { x: 0.5, y: 0.5 } as const;
const topLeft = { x: 0, y: 0 } as const;
const youtube = presetFormat('youtube'); // 1920 × 1080
const custom = (width: number, height: number) => ({ preset: 'custom' as const, width, height });

/** Point du monde → pixel du format (origine en haut à gauche). */
const toPixel = (format: { width: number; height: number }, p: { x: number; y: number }) => {
  const perUnit = format.height / 400;
  return { x: format.width / 2 + p.x * perUnit, y: format.height / 2 - p.y * perUnit };
};

describe('STAGE_ANCHORS', () => {
  it('propose les 9 points d’une grille de 3 × 3, de haut en bas', () => {
    expect(STAGE_ANCHORS).toHaveLength(9);
    expect(STAGE_ANCHORS[0]).toEqual({ x: 0, y: 0 });
    expect(STAGE_ANCHORS[4]).toEqual(center);
    expect(STAGE_ANCHORS[8]).toEqual({ x: 1, y: 1 });
  });
});

describe('stageTransform', () => {
  it('ne change rien à taille égale', () => {
    expect(stageTransform(youtube, youtube, center, false)).toEqual(IDENTITY_TRANSFORM);
  });

  it('sans adaptation, le contenu garde sa taille en pixels : la scène s’agrandit autour de lui', () => {
    const big = custom(3840, 2160);
    const t = stageTransform(youtube, big, center, false);
    // 100 unités de monde = 270 px en 1080p ; elles doivent rester 270 px en 2160p.
    const a = toPixel(big, transformPoint(t, { x: 0, y: 0 }));
    const b = toPixel(big, transformPoint(t, { x: 100, y: 0 }));
    expect(b.x - a.x).toBeCloseTo(270, 6);
    // Ancrée au centre : le centre reste au centre.
    expect(a).toEqual({ x: 1920, y: 1080 });
  });

  it('suit le point d’ancrage : en haut à gauche, le coin haut-gauche reste en place', () => {
    const big = custom(3840, 2160);
    const t = stageTransform(youtube, big, topLeft, false);
    const corner = { x: -400 * (1920 / 1080) / 2, y: 200 };
    const pixel = toPixel(big, transformPoint(t, corner));
    expect(pixel.x).toBeCloseTo(0, 6);
    expect(pixel.y).toBeCloseTo(0, 6);
  });

  it('avec adaptation, tout est mis à l’échelle pour garder la même taille relative', () => {
    const t = stageTransform(youtube, custom(3840, 2160), center, true);
    expect(t.scale).toBeCloseTo(1, 6);
    expect(t.offset.x).toBeCloseTo(0, 6);
    // Vers un format plus étroit, le contenu rétrécit pour tenir en largeur.
    const narrow = stageTransform(youtube, presetFormat('vertical'), center, true);
    expect(narrow.scale).toBeCloseTo(1080 / 1920 / (1920 / 1080), 6);
  });
});

describe('applyStageTransform', () => {
  it('déplace et met à l’échelle personnages (toutes les images clés) et formes', () => {
    const project = testProject({
      characters: [testCharacter('c1')],
      keyframes: [testFrame('f1', {}, { x: 10, y: 0 }), testFrame('f2', {}, { x: -10, y: 5 })],
      environment: { background: null, shapes: [testShape('s', { x: 20, y: 10, width: 40, height: 20, strokeWidth: 4 })], drawing: { tiles: {} } },
    });
    const next = applyStageTransform(project, { scale: 0.5, offset: { x: 100, y: -50 } });
    expect(next.keyframes.map((k) => k.poses.c1?.rootPosition)).toEqual([
      { x: 105, y: -50 },
      { x: 95, y: -47.5 },
    ]);
    expect(next.characters[0]?.appearance.scale).toBe(0.5);
    expect(next.environment.shapes[0]).toMatchObject({ x: 110, y: -45, width: 20, height: 10, strokeWidth: 2 });
  });

  it('rend le même Projet sans transformation', () => {
    const project = testProject();
    expect(applyStageTransform(project, IDENTITY_TRANSFORM)).toBe(project);
  });
});

describe('recentrage', () => {
  it('ramène le centre du contenu au centre de la scène', () => {
    const project = testProject({
      keyframes: [testFrame('f1', {}, { x: 300, y: 0 })],
      environment: { background: null, shapes: [testShape('s', { x: 340, y: 0, width: 20, height: 20 })], drawing: { tiles: {} } },
    });
    const bounds = contentBounds(project);
    expect(bounds).not.toBeNull();
    const t = recenterTransform(project);
    expect(t.scale).toBe(1);
    const moved = contentBounds(applyStageTransform(project, t));
    expect(((moved?.minX ?? 0) + (moved?.maxX ?? 0)) / 2).toBeCloseTo(0, 6);
    expect(((moved?.minY ?? 0) + (moved?.maxY ?? 0)) / 2).toBeCloseTo(0, 6);
  });
});
