import { describe, expect, it } from 'vitest';

import { DEFAULT_FORMAT, presetFormat } from '../core/formats';
import { stageWorldHeight } from './camera';
import {
  clampView,
  FIT_VIEW,
  fitZoom,
  gridSpacing,
  helperScale,
  nextZoomStep,
  panBy,
  resolveView,
  sceneToScreen,
  screenToScene,
  zoomAt,
  zoomToRect,
  ZOOM_LIMITS,
} from './viewport';

const size = { width: 1000, height: 600 };
const format = DEFAULT_FORMAT; // 1920 × 1080 : le cadre mesure 711 × 400 unités

const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('resolveView', () => {
  it('en « Ajuster à l’écran », montre le cadre centré avec sa marge, comme avant le zoom', () => {
    const view = resolveView(FIT_VIEW, size, format);
    expect(view.fit).toBe(true);
    expect(view.center).toEqual({ x: 0, y: 0 });
    expect(view.worldHeight).toBeCloseTo(stageWorldHeight(size, format), 6);
    expect(view.zoom).toBeCloseTo(fitZoom(size, format), 6);
  });

  it('à 100 %, un pixel de l’export occupe un pixel de l’écran', () => {
    const view = resolveView({ zoom: 1, center: { x: 0, y: 0 } }, size, format);
    // 400 unités de monde = 1080 pixels de l'export.
    expect(view.pixelsPerUnit).toBeCloseTo(1080 / 400, 6);
    expect(view.worldHeight).toBeCloseTo(600 / (1080 / 400), 6);
  });
});

describe('screenToScene / sceneToScreen', () => {
  it('sont réciproques, quels que soient le zoom et le centre', () => {
    const view = { zoom: 2.5, center: { x: 40, y: -25 } };
    const point = { x: 123, y: 456 };
    close(sceneToScreen(screenToScene(point, size, view, format), size, view, format), point);
  });

  it('le centre de l’écran montre le centre de la vue', () => {
    const view = { zoom: 2, center: { x: 40, y: -25 } };
    close(screenToScene({ x: 500, y: 300 }, size, view, format), { x: 40, y: -25 });
  });

  it('en « Ajuster », reproduit la conversion d’avant le zoom', () => {
    const world = screenToScene({ x: 0, y: 0 }, size, FIT_VIEW, format);
    const height = stageWorldHeight(size, format);
    close(world, { x: (-500 * height) / 600, y: (300 * height) / 600 });
  });
});

describe('zoomAt', () => {
  it('garde le point sous le curseur à la même place', () => {
    const cursor = { x: 800, y: 150 };
    const before = screenToScene(cursor, size, FIT_VIEW, format);
    const view = zoomAt(FIT_VIEW, size, format, cursor, 4);
    expect(view.zoom).toBe(4);
    close(screenToScene(cursor, size, view, format), before);
  });

  it('reste entre 10 % et 800 %', () => {
    expect(zoomAt(FIT_VIEW, size, format, { x: 0, y: 0 }, 50).zoom).toBe(ZOOM_LIMITS.max);
    expect(zoomAt(FIT_VIEW, size, format, { x: 0, y: 0 }, 0.001).zoom).toBe(ZOOM_LIMITS.min);
  });
});

describe('panBy et clampView', () => {
  it('déplace la vue comme on glisse la scène', () => {
    const view = panBy({ zoom: 1, center: { x: 0, y: 0 } }, size, format, 27, -27);
    // 27 px à 100 % (2,7 px par unité) = 10 unités ; glisser vers la droite montre la gauche.
    close(view.center, { x: -10, y: -10 });
  });

  it('garde toujours une partie du cadre à l’écran', () => {
    const view = clampView({ zoom: 1, center: { x: 100_000, y: -100_000 } }, size, format);
    const frame = resolveView(view, size, format);
    const topLeft = sceneToScreen({ x: -frame.frameWidth / 2, y: frame.frameHeight / 2 }, size, view, format);
    expect(topLeft.x).toBeLessThan(size.width);
    expect(topLeft.y).toBeLessThan(size.height);
  });
});

describe('zoomToRect', () => {
  it('cadre un rectangle de la scène au centre de l’écran', () => {
    const view = zoomToRect(size, format, { minX: 100, minY: 0, maxX: 140, maxY: 80 });
    close(view.center, { x: 120, y: 40 });
    const top = sceneToScreen({ x: 120, y: 80 }, size, view, format);
    const bottom = sceneToScreen({ x: 120, y: 0 }, size, view, format);
    // Le rectangle remplit la hauteur, avec une marge.
    expect(bottom.y - top.y).toBeLessThan(size.height);
    expect(bottom.y - top.y).toBeGreaterThan(size.height * 0.6);
  });
});

describe('nextZoomStep', () => {
  it('passe au palier suivant ou précédent', () => {
    expect(nextZoomStep(1, 1)).toBe(1.5);
    expect(nextZoomStep(1, -1)).toBe(0.75);
    expect(nextZoomStep(0.8, 1)).toBe(1);
    expect(nextZoomStep(ZOOM_LIMITS.max, 1)).toBe(ZOOM_LIMITS.max);
  });
});

describe('helperScale', () => {
  it('garde la taille des poignées à l’écran : 1 en « Ajuster », plus petite dans la scène quand on zoome', () => {
    expect(helperScale(FIT_VIEW, size, format)).toBeCloseTo(1, 6);
    const fit = fitZoom(size, format);
    expect(helperScale({ zoom: fit * 4, center: { x: 0, y: 0 } }, size, format)).toBeCloseTo(0.25, 6);
  });
});

describe('gridSpacing', () => {
  it('se densifie dans la scène quand on zoome, en gardant un écart lisible à l’écran', () => {
    const near = gridSpacing(resolveView({ zoom: 8, center: { x: 0, y: 0 } }, size, presetFormat('square')));
    const far = gridSpacing(resolveView({ zoom: 0.5, center: { x: 0, y: 0 } }, size, presetFormat('square')));
    expect(near.worldStep).toBeLessThan(far.worldStep);
    for (const grid of [near, far]) {
      expect(grid.size).toBeGreaterThanOrEqual(16);
      expect(grid.size).toBeLessThan(48);
    }
  });
});
