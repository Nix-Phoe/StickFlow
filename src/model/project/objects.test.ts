import { describe, expect, it } from 'vitest';

import { LIMITS, type Project } from '../../core/types';
import { testFrame, testObject, testObjectPose, testProject } from '../../test/fixtures';
import { deriveSequence } from '../sequence';
import { contentBounds, stageTransform } from '../stage-resize';
import { outOfFrame } from '../format-fit';
import { presetFormat } from '../../core/formats';
import { applyChange, createHistory, undo, type ProjectChange, type ProjectHistory } from '.';

const pose = testObjectPose;
const source = { type: 'builtin', id: 'sword' } as const;
const run = (project: Project, ...changes: ProjectChange[]): ProjectHistory =>
  changes.reduce((h, change, i) => applyChange(h, change, i * 10_000), createHistory(project));

/** Projet avec les objets donnés, posés dans f1 et f2. */
const withObjects = (...objects: ReturnType<typeof testObject>[]): Project => {
  const poses = Object.fromEntries(objects.map((o) => [o.id, pose()]));
  return testProject({ objects, keyframes: [{ ...testFrame('f1'), objects: poses }, { ...testFrame('f2'), objects: poses }] });
};

describe('normalization', () => {
  it('gives each keyframe a pose of every object, and only of them', () => {
    const { present } = createHistory(testProject({ objects: [testObject('o')], keyframes: [testFrame('f1'), { ...testFrame('f2'), objects: { ghost: pose() } }] }));
    expect(present.keyframes.map((k) => Object.keys(k.objects))).toEqual([['o'], ['o']]);
  });

  it('brings a pose back within its limits', () => {
    const project = withObjects(testObject('o'));
    project.keyframes = project.keyframes.map((k) => ({ ...k, objects: { o: pose({ scale: 1000, rotation: 3 * Math.PI, position: { x: Number.NaN, y: 5 } }) } }));
    const result = createHistory(project).present.keyframes[0]?.objects.o;
    expect(result?.scale).toBe(LIMITS.objectScale.max);
    expect(result?.rotation).toBeCloseTo(Math.PI);
    expect(result?.position).toEqual({ x: 0, y: 5 });
  });
});

describe('objects', () => {
  it('adds an object in front, in every keyframe, near the given point', () => {
    const { present } = run(testProject(), { type: 'addObject', objectId: 'o', name: ' Épée ', source, near: { x: 30, y: -10 } });
    expect(present.objects).toEqual([{ id: 'o', name: 'Épée', visible: true, locked: false, plane: 'front', source }]);
    for (const k of present.keyframes) expect(k.objects.o).toEqual(pose({ position: { x: 30, y: -10 } }));
  });

  it('refuses an id that is already used', () => {
    const history = createHistory(withObjects(testObject('o')));
    expect(applyChange(history, { type: 'addObject', objectId: 'o', name: 'x', source }, 0)).toBe(history);
  });

  it('duplicates an object just above it, slightly shifted, with its poses', () => {
    const { present } = run(withObjects(testObject('a'), testObject('b')), { type: 'duplicateObject', sourceId: 'a', objectId: 'c', name: 'copie' });
    expect(present.objects.map((o) => o.id)).toEqual(['a', 'c', 'b']);
    expect(present.keyframes[1]?.objects.c?.position).not.toEqual(present.keyframes[1]?.objects.a?.position);
  });

  it('removes an object and its poses, and undo brings them back', () => {
    const history = run(withObjects(testObject('o')), { type: 'removeObject', objectId: 'o' });
    expect(history.present.objects).toEqual([]);
    expect(history.present.keyframes[0]?.objects).toEqual({});
    expect(undo(history).present.keyframes[0]?.objects.o).toBeDefined();
  });

  it('renames, hides and locks', () => {
    const { present } = run(
      withObjects(testObject('o')),
      { type: 'renameObject', objectId: 'o', name: 'Lame' },
      { type: 'setObjectVisibility', objectId: 'o', visible: false },
      { type: 'setObjectLock', objectId: 'o', locked: true },
      { type: 'renameObject', objectId: 'o', name: '  ' },
    );
    expect(present.objects[0]).toMatchObject({ name: 'Lame', visible: false, locked: true });
  });

  it('moves through its plane, then past the characters', () => {
    const start = createHistory(withObjects(testObject('a', { plane: 'back' }), testObject('b')));
    const state = (h: ProjectHistory) => h.present.objects.map((o) => `${o.id}:${o.plane}`);
    const up1 = applyChange(start, { type: 'moveObject', objectId: 'a', direction: 1 }, 0);
    expect(state(up1)).toEqual(['a:front', 'b:front']);
    const up2 = applyChange(up1, { type: 'moveObject', objectId: 'a', direction: 1 }, 1);
    expect(state(up2)).toEqual(['b:front', 'a:front']);
    expect(applyChange(up2, { type: 'moveObject', objectId: 'a', direction: 1 }, 2)).toBe(up2);
    const down = applyChange(start, { type: 'moveObject', objectId: 'b', direction: -1 }, 0);
    expect(state(down)).toEqual(['a:back', 'b:back']);
    expect(applyChange(start, { type: 'moveObject', objectId: 'a', direction: -1 }, 0)).toBe(start);
  });

  it('poses an object in one keyframe only', () => {
    const { present } = run(withObjects(testObject('o')), { type: 'poseKeyframe', keyframeId: 'f2', poses: {}, objects: { o: pose({ scale: 2 }), ghost: pose() } });
    expect(present.keyframes[0]?.objects.o?.scale).toBe(1);
    expect(present.keyframes[1]?.objects).toEqual({ o: pose({ scale: 2 }) });
  });

  it('makes one undo step per gesture', () => {
    const start = createHistory(withObjects(testObject('o')));
    const move = (x: number, gesture: string): ProjectChange => ({ type: 'poseKeyframe', keyframeId: 'f1', poses: {}, objects: { o: pose({ position: { x, y: 0 } }) }, gesture });
    let h = applyChange(start, move(1, 'g1'), 0);
    h = applyChange(h, move(2, 'g1'), 10);
    h = applyChange(h, move(3, 'g2'), 20);
    expect(h.past).toHaveLength(2);
  });

  it('copies the objects of the previous keyframe into a new one', () => {
    const { present } = run(
      withObjects(testObject('o')),
      { type: 'poseKeyframe', keyframeId: 'f1', poses: {}, objects: { o: pose({ scale: 3 }) } },
      { type: 'insertKeyframe', afterKeyframeId: 'f1', keyframeId: 'n' },
    );
    expect(present.keyframes[1]?.objects.o?.scale).toBe(3);
  });

  it('keeps objects in place in pixels when the stage changes size', () => {
    const to = presetFormat('square');
    const project = withObjects(testObject('o'));
    const transform = stageTransform(project.format, to, { x: 0.5, y: 0.5 }, true);
    const { present } = run(project, { type: 'transformStage', format: to, transform });
    expect(present.keyframes[0]?.objects.o?.scale).toBeCloseTo(transform.scale);
  });
});

describe('content of the scene', () => {
  it('counts visible objects in the bounds and out of the frame', () => {
    const project = withObjects(testObject('o'));
    project.keyframes = [{ ...testFrame('f1'), objects: { o: pose({ position: { x: 2000, y: 0 } }) } }];
    expect(contentBounds(project)?.maxX).toBeGreaterThan(2000);
    expect(outOfFrame(project, project.format).objects).toEqual(['o']);
    expect(outOfFrame({ ...project, objects: [testObject('o', { visible: false })] }, project.format).objects).toEqual([]);
  });
});

describe('sequence', () => {
  it('interpolates objects with Smoothing and Loop', () => {
    const project = withObjects(testObject('o'));
    const keyframes = [
      { ...testFrame('f1'), objects: { o: pose() } },
      { ...testFrame('f2'), objects: { o: pose({ position: { x: 100, y: 0 } }) } },
    ];
    const sequence = deriveSequence({
      ...project,
      keyframes,
      ai: { smoothing: { enabled: true, intensity: 1, curve: 'linear' }, loop: { ...project.ai.loop, enabled: true, transitionFrames: 1 } },
    });
    expect(sequence.map((f) => f.objects.o?.position.x)).toEqual([0, 50, 100, 50]);
  });

  it('is not recomputed when only the name of an object changes', () => {
    const project = withObjects(testObject('o'));
    expect(deriveSequence({ ...project, objects: [testObject('o', { name: 'autre' })] })).toBe(deriveSequence(project));
  });
});
