import { describe, expect, it } from 'vitest';

import { createEventBus } from '../core/events';
import { DEFAULT_FORMAT, presetFormat } from '../core/formats';
import { connectIntents } from '../core/intents';
import { createInitialState, Store } from '../core/store';
import { canUndo } from '../model/project';
import { createDefaultSkeleton, sortSkeleton } from '../model/skeleton';
import { connectStageResizer } from './stage-resizer';

function setup(tiles: Record<string, string> = {}) {
  const bus = createEventBus();
  const initial = createInitialState('Test', sortSkeleton(createDefaultSkeleton()));
  const project = { ...initial.project.present, environment: { ...initial.project.present.environment, drawing: { tiles } } };
  const store = new Store({ ...initial, project: { ...initial.project, present: project } });
  connectIntents(bus, store);
  const drawn: unknown[] = [];
  connectStageResizer({
    bus,
    store,
    transformDrawing: (transform) => {
      drawn.push(transform);
      return { '1,1': 'data:moved' };
    },
  });
  return { bus, store, drawn, project: () => store.state.project.present };
}

describe('connectStageResizer', () => {
  it('changes the size of the stage in a single undoable step', () => {
    const { bus, store, project, drawn } = setup();
    bus.emit('stage:resize', { format: presetFormat('square'), anchor: { x: 0.5, y: 0.5 }, fitContent: true });
    expect(project().format).toEqual(presetFormat('square'));
    expect(canUndo(store.state.project)).toBe(true);
    // Sans dessin, le calque n'est pas touché.
    expect(drawn).toEqual([]);
    bus.emit('history:undo');
    expect(project().format).toEqual(DEFAULT_FORMAT);
  });

  it('transforms a painted drawing layer with the content', () => {
    const { bus, project, drawn } = setup({ '0,0': 'data:a' });
    bus.emit('stage:resize', { format: { preset: 'custom', width: 3840, height: 2160 }, anchor: { x: 0, y: 0 }, fitContent: false });
    expect(drawn).toHaveLength(1);
    expect(project().environment.drawing.tiles).toEqual({ '1,1': 'data:moved' });
  });

  it('recentres the content', () => {
    const { bus, store, project } = setup();
    const id = project().characters[0]?.id ?? '';
    const keyframe = project().keyframes[0]?.id ?? '';
    bus.emit('frame:pose:change', { frameId: keyframe, characterId: id, pose: {}, rootPosition: { x: 250, y: 0 } });
    bus.emit('stage:recenter');
    const roots = project().keyframes.map((k) => k.poses[id]?.rootPosition.x ?? 0);
    expect(Math.abs(Math.min(...roots) + Math.max(...roots))).toBeLessThan(1);
    expect(canUndo(store.state.project)).toBe(true);
  });
});
