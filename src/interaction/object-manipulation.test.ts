import { describe, expect, it } from 'vitest';

import { createEventBus } from '../core/events';
import { DEFAULT_FORMAT } from '../core/formats';
import { connectIntents } from '../core/intents';
import { activeFrame } from '../core/selectors';
import { createInitialState, Store } from '../core/store';
import type { ObjectSource, Vec2 } from '../core/types';
import { createDefaultSkeleton, sortSkeleton } from '../model/skeleton';
import { stageWorldHeight, worldToScreen } from '../render/camera';
import { connectCharacterManipulation } from './character-manipulation';

const VIEWPORT = { width: 1600, height: 880 };
const WORLD_HEIGHT = stageWorldHeight(VIEWPORT, DEFAULT_FORMAT);
/** Loin du personnage de départ, au centre de la scène. */
const FAR = { x: 250, y: 100 };

function setup(source: ObjectSource = { type: 'builtin', id: 'shield' }, position: Vec2 = FAR) {
  const bus = createEventBus();
  const store = new Store(createInitialState('Test', sortSkeleton(createDefaultSkeleton())));
  let now = 0;
  connectIntents(bus, store, { now: () => (now += 20) });
  connectCharacterManipulation({ bus, store });
  bus.emit('object:add', { source, name: 'Objet' });
  const id = store.state.project.present.objects[0]?.id ?? '';
  for (const { id: frameId } of store.state.project.present.keyframes) bus.emit('object:pose', { frameId, objectId: id, changes: { position } });
  const at = (p: Vec2, extra: { shiftKey?: boolean; pointerType?: 'mouse' | 'touch' } = {}) => ({ pointerId: 1, ...worldToScreen(p, VIEWPORT, WORLD_HEIGHT), ...VIEWPORT, ...extra });
  return {
    bus,
    id,
    project: () => store.state.project.present,
    session: () => store.state.session,
    pose: () => {
      const pose = activeFrame(store.state)?.frame.objects[id];
      if (!pose) throw new Error('missing pose');
      return pose;
    },
    drag: (from: Vec2, to: Vec2, extra = {}) => {
      bus.emit('stage:pointer:down', at(from, extra));
      const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      for (const p of [middle, to]) bus.emit('stage:pointer:move', at(p, extra));
      bus.emit('stage:pointer:up', at(to, extra));
    },
  };
}

describe('manipulation des objets', () => {
  it('selects an object by pressing on it, and moves it in one undo step', () => {
    const { bus, drag, pose, session, id } = setup();
    bus.emit('object:select', { objectId: null });
    drag(FAR, { x: 200, y: 60 });
    expect(session()).toMatchObject({ selectedObjectId: id, selectedCharacterId: null });
    expect(pose().position.x).toBeCloseTo(200);
    expect(pose().position.y).toBeCloseTo(60);
    bus.emit('history:undo');
    expect(pose().position).toEqual(FAR);
  });

  it('resizes from a corner, keeping the opposite one in place', () => {
    const { drag, pose } = setup();
    // Bouclier : 66 × 78, coin nord-est à (33, 39) du centre.
    drag({ x: FAR.x + 33, y: FAR.y + 39 }, { x: FAR.x + 99, y: FAR.y + 117 });
    expect(pose().scale).toBeCloseTo(2);
    expect(pose().position.x - 66).toBeCloseTo(FAR.x - 33);
  });

  it('rotates with the handle above, by steps of 15° with Maj', () => {
    const { drag, pose, project } = setup();
    const top = { x: FAR.x, y: FAR.y + 39 + 24 };
    drag(top, { x: FAR.x - 60, y: FAR.y + 2 }, { shiftKey: true });
    expect(pose().rotation).toBeCloseTo(Math.PI / 2);
    // L'autre image clé n'a pas bougé.
    expect(Object.values(project().keyframes[1]?.objects ?? {})[0]?.rotation).toBe(0);
  });

  it('can still move a small object with a finger, its handles close together', () => {
    const { drag, pose } = setup({ type: 'builtin', id: 'whistle' });
    drag(FAR, { x: FAR.x + 40, y: FAR.y }, { pointerType: 'touch' });
    expect(pose()).toMatchObject({ scale: 1, rotation: 0 });
    expect(pose().position.x).toBeCloseTo(FAR.x + 40);
  });

  it('gives the front object the priority over a character, and the character over a back object', () => {
    const { bus, drag, session, id } = setup(undefined, { x: 0, y: 0 });
    bus.emit('character:select', { characterId: null });
    drag({ x: 0, y: 0 }, { x: 0, y: 0 });
    expect(session().selectedObjectId).toBe(id);
    bus.emit('object:reorder', { objectId: id, direction: -1 });
    bus.emit('object:select', { objectId: null });
    drag({ x: 0, y: 0 }, { x: 0, y: 0 });
    expect(session().selectedObjectId).toBeNull();
    expect(session().selectedCharacterId).not.toBeNull();
  });

  it('ignores a hidden or locked object, and everything during playback', () => {
    const { bus, drag, session, id } = setup();
    bus.emit('object:lock', { objectId: id, locked: true });
    drag(FAR, FAR);
    expect(session().selectedObjectId).toBeNull();
    bus.emit('object:lock', { objectId: id, locked: false });
    bus.emit('playback:play');
    drag(FAR, FAR);
    expect(session().selectedObjectId).toBeNull();
  });

  it('moves the selected object with the arrows', () => {
    const { bus, pose } = setup();
    bus.emit('object:nudge', { dx: 4, dy: -1 });
    expect(pose().position).toEqual({ x: FAR.x + 4, y: FAR.y - 1 });
    bus.emit('playback:play');
    bus.emit('object:nudge', { dx: 4, dy: 0 });
    expect(pose().position.x).toBe(FAR.x + 4);
  });

  it('unselects it by pressing in empty space', () => {
    const { drag, session } = setup();
    drag({ x: -300, y: -150 }, { x: -300, y: -150 });
    expect(session().selectedObjectId).toBeNull();
  });
});
