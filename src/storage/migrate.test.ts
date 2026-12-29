import { describe, expect, it } from 'vitest';

import { DEFAULT_FORMAT } from '../core/formats';
import { migrateProject, MIGRATED_CHARACTER } from './migrate';
import { DEFAULT_PROJECT_UI } from '../model/ai-groups';

/** Ce qu'ajoute la version 6 à un projet sans image clé lisible. */
const V6 = { objects: [] };

const v1Project = {
  name: 'Ancien',
  fps: 12,
  skeleton: [{ id: 'hip', parentId: null, length: 0, angle: 0, shape: 'segment' }],
  keyframes: [
    { id: 'k1', pose: { hip: 1 }, rootPosition: { x: 3, y: 4 } },
    { id: 'k2', pose: {}, rootPosition: { x: 0, y: 0 } },
  ],
  ai: { smoothing: {}, loop: {} },
};

describe('migrateProject', () => {
  it('turns the single skeleton of version 1 into one visible, unlocked character', () => {
    const migrated = migrateProject(1, v1Project) as Record<string, unknown>;
    expect(migrated.characters).toEqual([
      {
        id: MIGRATED_CHARACTER.id,
        name: MIGRATED_CHARACTER.name,
        visible: true,
        locked: false,
        skeleton: v1Project.skeleton,
        appearance: { scale: 1, defaultColor: null, segmentColors: {}, segmentBands: {} },
      },
    ]);
    expect(migrated).not.toHaveProperty('skeleton');
  });

  it('moves each keyframe pose under that character', () => {
    const migrated = migrateProject(1, v1Project) as { keyframes: unknown[] };
    expect(migrated.keyframes[0]).toEqual({
      id: 'k1',
      poses: { [MIGRATED_CHARACTER.id]: { pose: { hip: 1 }, rootPosition: { x: 3, y: 4 } } },
      objects: {},
    });
  });

  it('adds an empty environment and no recent colours', () => {
    expect(migrateProject(1, v1Project)).toMatchObject({
      environment: { background: null, shapes: [], drawing: { tiles: {} } },
      recentColors: [],
    });
  });

  it('gives a version 2 project the YouTube 16:9 format', () => {
    expect(migrateProject(2, { name: 'x' })).toEqual({ name: 'x', format: DEFAULT_FORMAT, ui: DEFAULT_PROJECT_UI, ...V6 });
  });

  it('takes a version 1 project all the way to version 3', () => {
    expect(migrateProject(1, v1Project)).toMatchObject({ format: DEFAULT_FORMAT });
  });

  it('turns the colour background of version 3 into a colour background (version 4)', () => {
    const v3 = { name: 'x', environment: { background: '#112233', shapes: [], drawing: { tiles: {} } } };
    expect(migrateProject(3, v3)).toEqual({
      name: 'x',
      environment: { background: { type: 'color', color: '#112233' }, shapes: [], drawing: { tiles: {} } },
      ui: DEFAULT_PROJECT_UI,
      ...V6,
    });
    const none = { name: 'y', environment: { background: null, shapes: [], drawing: { tiles: {} } } };
    expect(migrateProject(3, none)).toEqual({ ...none, ui: DEFAULT_PROJECT_UI, ...V6 });
  });

  it('takes a version 1 project all the way to version 4 (no background)', () => {
    expect(migrateProject(1, v1Project)).toMatchObject({ environment: { background: null } });
  });

  it('gives a version 4 project the default display state (AI frame groups collapsed)', () => {
    expect(migrateProject(4, { name: 'x' })).toEqual({ name: 'x', ui: DEFAULT_PROJECT_UI, ...V6 });
    expect(migrateProject(1, v1Project)).toMatchObject({ ui: DEFAULT_PROJECT_UI });
  });

  it('gives a version 5 project no object, and no object pose in its keyframes', () => {
    const v5 = { name: 'x', keyframes: [{ id: 'k1', poses: {} }], ui: { kept: true } };
    expect(migrateProject(5, v5)).toEqual({ name: 'x', objects: [], keyframes: [{ id: 'k1', poses: {}, objects: {} }], ui: { kept: true } });
  });

  it('takes every older version to version 6', () => {
    for (const version of [1, 2, 3, 4, 5]) {
      expect(migrateProject(version, version === 1 ? v1Project : { name: 'x' })).toMatchObject({ objects: [] });
    }
  });

  it('leaves a version 6 project as it is', () => {
    const v6 = { name: 'x' };
    expect(migrateProject(6, v6)).toBe(v6);
  });

  it('leaves malformed data for the reader to reject', () => {
    expect(migrateProject(1, 'oops')).toBe('oops');
    expect(migrateProject(1, { keyframes: 'oops' })).toMatchObject({ keyframes: 'oops' });
  });
});
