import { describe, expect, it } from 'vitest';

import { deriveSequence } from '../model/sequence';
import { createDefaultSkeleton, sortSkeleton } from '../model/skeleton';
import { createEventBus } from './events';
import { connectIntents } from './intents';
import { activeFrame } from './selectors';
import { createInitialState, Store } from './store';

const sword = { type: 'builtin', id: 'sword' } as const;

function setup() {
  const bus = createEventBus();
  const store = new Store(createInitialState('Test', sortSkeleton(createDefaultSkeleton())));
  let now = 0;
  connectIntents(bus, store, { now: () => (now += 5000) });
  bus.emit('object:add', { source: sword, name: 'Épée' });
  const project = () => store.state.project.present;
  const objectId = project().objects[0]?.id ?? '';
  return { bus, store, project, session: () => store.state.session, objectId, frame: () => activeFrame(store.state)?.frame };
}

describe('connectIntents: objets', () => {
  it('adds an object at the centre of the view, selects it, and lets undo remove it', () => {
    const { bus, store, project, session } = setup();
    expect(project().objects).toHaveLength(1);
    expect(session().selectedObjectId).toBe(project().objects[0]?.id);
    store.update((s) => ({ session: { ...s.session, view: { zoom: 2, center: { x: 300, y: 50 } } } }));
    bus.emit('object:add', { source: sword, name: 'Épée 2' });
    const id = session().selectedObjectId ?? '';
    expect(project().keyframes.map((k) => k.objects[id]?.position)).toEqual([{ x: 300, y: 50 }, { x: 300, y: 50 }]);
    bus.emit('history:undo');
    expect(project().objects).toHaveLength(1);
    expect(session().selectedObjectId).toBeNull();
  });

  it('selects either an object or a character, never both', () => {
    const { bus, session, project, objectId } = setup();
    bus.emit('character:select', { characterId: project().characters[0]?.id ?? '' });
    expect(session().selectedObjectId).toBeNull();
    bus.emit('object:select', { objectId });
    expect(session()).toMatchObject({ selectedObjectId: objectId, selectedCharacterId: null, selectedParts: [] });
    bus.emit('editMode:change', { mode: 'environment' });
    expect(session().selectedObjectId).toBeNull();
  });

  it('unselects an object that gets hidden or locked', () => {
    const { bus, session, objectId } = setup();
    bus.emit('object:lock', { objectId, locked: true });
    expect(session().selectedObjectId).toBeNull();
  });

  it('changes the pose of the active keyframe only', () => {
    const { bus, project, objectId } = setup();
    bus.emit('object:pose', { frameId: project().keyframes[0]?.id ?? '', objectId, changes: { scale: 2 } });
    expect(project().keyframes.map((k) => k.objects[objectId]?.scale)).toEqual([2, 1]);
  });

  it('turns a generated frame into a keyframe when an object is changed on it, in one undo step', () => {
    const { bus, store, project, frame, objectId } = setup();
    const before = project();
    const generated = deriveSequence(before)[1];
    bus.emit('frame:select', { index: 1 });
    bus.emit('object:pose', { frameId: generated?.id ?? '', objectId, changes: { scale: 3 }, gesture: 'g' });
    expect(project().keyframes).toHaveLength(3);
    expect(frame()).toMatchObject({ kind: 'keyframe' });
    expect(frame()?.objects[objectId]?.scale).toBe(3);
    // Les personnages gardent leur pose générée.
    expect(frame()?.poses).toEqual(generated?.poses);
    store.update({});
    bus.emit('history:undo');
    expect(project()).toEqual(before);
  });

  it('flips an object on the active frame', () => {
    const { bus, frame, objectId } = setup();
    bus.emit('object:pose', { frameId: frame()?.id ?? '', objectId, changes: { rotation: 0.4 } });
    bus.emit('object:flip', { objectId });
    expect(frame()?.objects[objectId]).toMatchObject({ flipped: true, rotation: -0.4 });
  });

  it('copies and pastes the objects of a frame with its characters', () => {
    const { bus, project, objectId } = setup();
    bus.emit('object:pose', { frameId: project().keyframes[0]?.id ?? '', objectId, changes: { scale: 4 } });
    bus.emit('frame:copy');
    bus.emit('frame:select', { index: 4 });
    bus.emit('frame:paste');
    expect(project().keyframes[1]?.objects[objectId]?.scale).toBe(4);
  });

  it('duplicates, renames, hides, reorders and removes', () => {
    const { bus, project, session, objectId } = setup();
    bus.emit('object:duplicate', { objectId, name: 'Copie' });
    const copy = session().selectedObjectId ?? '';
    expect(copy).not.toBe(objectId);
    bus.emit('object:rename', { objectId: copy, name: 'Lame' });
    bus.emit('object:reorder', { objectId: copy, direction: -1 });
    bus.emit('object:visibility', { objectId, visible: false });
    expect(project().objects).toMatchObject([{ id: copy, name: 'Lame' }, { id: objectId, visible: false }]);
    bus.emit('object:remove', { objectId: copy });
    expect(project().objects.map((o) => o.id)).toEqual([objectId]);
  });

  it('opens the « add an object » page on a tab', () => {
    const { bus, session } = setup();
    bus.emit('objects:open', { open: true, tab: 'images' });
    expect(session().objectPage).toEqual({ open: true, tab: 'images' });
    bus.emit('objects:open', { open: false });
    expect(session().objectPage).toEqual({ open: false, tab: 'images' });
  });
});
