import { describe, expect, it } from 'vitest';

import { BUILTIN_OBJECT_IDS, LIMITS } from '../core/types';
import { testObject, testObjectPose } from '../test/fixtures';
import { BUILTIN_OBJECTS, OBJECT_CATEGORIES } from './builtin-objects';
import { baseSize, flipPose, hitObject, IMAGE_BASE_SIDE, interpolateObjectPose, objectBounds, objectGeometry, pickObject, resizeObjectPose, rotateObjectPose, sortByPlane } from './scene-object';

const pose = testObjectPose;
const still = (p: ReturnType<typeof pose>) => ({ before: p, from: p, to: p, after: p });

describe('catalogue', () => {
  it('has five built-in objects in each of the three categories', () => {
    for (const category of OBJECT_CATEGORIES) {
      expect(BUILTIN_OBJECT_IDS.filter((id) => BUILTIN_OBJECTS[id].category === category)).toHaveLength(5);
    }
    expect(BUILTIN_OBJECT_IDS).toHaveLength(15);
  });

  it('keeps every grab zone inside the box of its object', () => {
    for (const id of BUILTIN_OBJECT_IDS) {
      const { width, height, zones } = BUILTIN_OBJECTS[id];
      expect(zones.length).toBeGreaterThan(0);
      for (const { a, b, radius } of zones) {
        for (const p of [a, b]) {
          expect(Math.abs(p.x) + radius).toBeLessThanOrEqual(width / 2 + 2);
          expect(Math.abs(p.y) + radius).toBeLessThanOrEqual(height / 2 + 2);
        }
      }
    }
  });
});

describe('baseSize and objectGeometry', () => {
  it('fits an image in the base size, keeping its proportions', () => {
    expect(baseSize({ type: 'image', assetId: 'a', width: 1000, height: 500 })).toEqual({ width: IMAGE_BASE_SIDE, height: IMAGE_BASE_SIDE / 2 });
    expect(baseSize({ type: 'image', assetId: 'a', width: 10, height: 40 })).toEqual({ width: IMAGE_BASE_SIDE / 4, height: IMAGE_BASE_SIDE });
  });

  it('multiplies the base size by the scale of the pose', () => {
    const { width, height } = BUILTIN_OBJECTS.sword;
    expect(objectGeometry(testObject('o'), pose({ position: { x: 3, y: 4 }, scale: 2, rotation: 1 }))).toEqual({ x: 3, y: 4, width: 2 * width, height: 2 * height, rotation: 1 });
  });

  it('bounds the rotated object', () => {
    const { width, height } = BUILTIN_OBJECTS.sword;
    const b = objectBounds(testObject('o'), pose({ rotation: Math.PI / 2 }));
    expect(b.maxX - b.minX).toBeCloseTo(height);
    expect(b.maxY - b.minY).toBeCloseTo(width);
  });
});

describe('interpolateObjectPose', () => {
  it('moves, scales and turns along the shortest way', () => {
    const from = pose({ position: { x: 0, y: 0 }, rotation: Math.PI - 0.1, scale: 1 });
    const to = pose({ position: { x: 10, y: 20 }, rotation: -Math.PI + 0.1, scale: 3 });
    const mid = interpolateObjectPose({ before: from, from, to, after: to }, 0.5, 'linear');
    expect(mid.position).toEqual({ x: 5, y: 10 });
    expect(mid.scale).toBeCloseTo(2);
    expect(Math.abs(mid.rotation)).toBeCloseTo(Math.PI);
  });

  it('keeps the flip of the keyframe before it', () => {
    const from = pose({ flipped: true });
    const to = pose({ flipped: false });
    expect(interpolateObjectPose({ before: from, from, to, after: to }, 0.9, 'smooth').flipped).toBe(true);
  });

  it('never lets a spline overshoot below the smallest scale', () => {
    const big = pose({ scale: 10 });
    const small = pose({ scale: LIMITS.objectScale.min });
    const mid = interpolateObjectPose({ before: big, from: small, to: small, after: big }, 0.5, 'smooth');
    expect(mid.scale).toBe(LIMITS.objectScale.min);
  });

  it('does not move a still object', () => {
    const p = pose({ position: { x: 7, y: 8 }, rotation: 1, scale: 1.5 });
    const mid = interpolateObjectPose(still(p), 0.3, 'ease-in-out');
    expect(mid.position.x).toBeCloseTo(7);
    expect(mid.rotation).toBeCloseTo(1);
    expect(mid.scale).toBeCloseTo(1.5);
  });
});

describe('flipPose', () => {
  it('mirrors what is seen: the angle changes sign too', () => {
    expect(flipPose(pose({ rotation: 0.5 }))).toMatchObject({ flipped: true, rotation: -0.5 });
    expect(flipPose(flipPose(pose({ rotation: 0.5 })))).toEqual(pose({ rotation: 0.5 }));
  });
});

describe('picking', () => {
  it('grabs an object by its drawing, not by the empty part of its box', () => {
    const bow = testObject('bow', { source: { type: 'builtin', id: 'bow' } });
    const { width, height } = BUILTIN_OBJECTS.bow;
    expect(hitObject(bow, pose(), { x: -width / 2 + 1, y: height / 2 - 1 }, 0) && hitObject(bow, pose(), { x: width / 2 - 1, y: height / 2 - 1 }, 0)).toBe(false);
  });

  it('follows position, rotation, scale and flip', () => {
    const stick = testObject('h', { source: { type: 'builtin', id: 'hockey-stick' } });
    const tip = BUILTIN_OBJECTS['hockey-stick'].zones.at(-1)?.b ?? { x: 0, y: 0 };
    // Les zones ont y vers le bas, comme le dessin ; le monde l'a vers le haut.
    expect(hitObject(stick, pose({ scale: 2 }), { x: 2 * tip.x, y: -2 * tip.y }, 0)).toBe(true);
    expect(hitObject(stick, pose({ flipped: true }), { x: -tip.x, y: -tip.y }, 0)).toBe(true);
    expect(hitObject(stick, pose({ flipped: true }), { x: tip.x, y: -tip.y }, 0)).toBe(false);
  });

  it('takes the topmost visible and unlocked object', () => {
    const objects = [testObject('a'), testObject('b'), testObject('c', { locked: true }), testObject('d', { visible: false })];
    const poses = Object.fromEntries(objects.map((o) => [o.id, pose()]));
    expect(pickObject(objects, poses, { x: 0, y: 0 }, 2)).toBe('b');
    expect(pickObject(objects, poses, { x: 500, y: 0 }, 2)).toBeNull();
  });
});

describe('handles', () => {
  it('resizes from the opposite corner, keeping proportions', () => {
    const object = testObject('o');
    const { width, height } = BUILTIN_OBJECTS.sword;
    const next = resizeObjectPose(object, pose(), 'ne', { x: width * 1.5, y: height * 1.5 });
    expect(next.scale).toBeCloseTo(2);
    // Le coin sud-ouest reste en place.
    expect((next.position?.x ?? 0) - (width * (next.scale ?? 0)) / 2).toBeCloseTo(-width / 2);
    expect((next.position?.y ?? 0) - (height * (next.scale ?? 0)) / 2).toBeCloseTo(-height / 2);
  });

  it('stops at the smallest size without drifting', () => {
    const next = resizeObjectPose(testObject('o'), pose(), 'ne', { x: -500, y: -500 });
    expect(next.scale).toBe(LIMITS.objectScale.min);
  });

  it('turns towards the pointer, by 15° steps when constrained', () => {
    expect(rotateObjectPose(pose(), { x: 10, y: 0 }, false).rotation).toBeCloseTo(-Math.PI / 2);
    expect(rotateObjectPose(pose(), { x: 1, y: 10 }, true).rotation).toBeCloseTo(-0);
  });
});

describe('sortByPlane', () => {
  it('puts back objects first and keeps the order in each plane', () => {
    const objects = [testObject('a'), testObject('b', { plane: 'back' }), testObject('c'), testObject('d', { plane: 'back' })];
    expect(sortByPlane(objects).map((o) => o.id)).toEqual(['b', 'd', 'a', 'c']);
  });
});
