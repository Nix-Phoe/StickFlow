import { describe, expect, it } from 'vitest';

import { createEventBus } from '../core/events';
import { connectIntents } from '../core/intents';
import { createInitialState, Store } from '../core/store';
import { FIT_VIEW } from '../core/types';
import { createDefaultSkeleton, sortSkeleton } from '../model/skeleton';
import { fitZoom, resolveView } from '../render/viewport';
import { connectViewNavigation } from './view-navigation';

const SIZE = { width: 1000, height: 600 };

function setup({ reducedMotion = true } = {}) {
  const bus = createEventBus();
  const store = new Store(createInitialState('Test', sortSkeleton(createDefaultSkeleton())));
  connectIntents(bus, store);
  let time = 0;
  const frames: Array<(t: number) => void> = [];
  connectViewNavigation({
    bus,
    store,
    schedule: (callback) => frames.push(callback),
    cancel: () => frames.splice(0),
    reducedMotion: () => reducedMotion,
  });
  bus.emit('canvas:resize', { width: SIZE.width * 2, height: SIZE.height * 2, pixelRatio: 2 });
  const format = () => store.state.project.present.format;
  return {
    bus,
    store,
    view: () => store.state.session.view,
    zoom: () => resolveView(store.state.session.view, SIZE, format()).zoom,
    /** Fait avancer l'animation de `ms` millisecondes. */
    advance: (ms: number) => {
      time += ms;
      const pending = frames.splice(0);
      for (const callback of pending) callback(time);
    },
  };
}

describe('connectViewNavigation', () => {
  it('starts on « Ajuster à l’écran »', () => {
    expect(setup().view()).toEqual(FIT_VIEW);
  });

  it('zooms to a level around a point of the screen', () => {
    const { bus, zoom, view } = setup();
    bus.emit('view:zoom', { zoom: 2, at: { x: 800, y: 300 } });
    expect(zoom()).toBe(2);
    expect(view().center.x).toBeGreaterThan(0);
  });

  it('steps through the zoom levels with − and +', () => {
    const { bus, zoom } = setup();
    bus.emit('view:zoom', { zoom: 1 });
    bus.emit('view:zoom', { step: 1 });
    expect(zoom()).toBe(1.5);
    bus.emit('view:zoom', { step: -1 });
    bus.emit('view:zoom', { step: -1 });
    expect(zoom()).toBe(0.75);
  });

  it('zooms continuously by a factor (wheel, pinch), within 10 % and 800 %', () => {
    const { bus, zoom } = setup();
    bus.emit('view:zoom', { zoom: 1 });
    bus.emit('view:zoom', { factor: 1.1, at: { x: 10, y: 10 } });
    expect(zoom()).toBeCloseTo(1.1, 6);
    bus.emit('view:zoom', { factor: 1000 });
    expect(zoom()).toBe(8);
  });

  it('pans the view', () => {
    const { bus, view } = setup();
    bus.emit('view:zoom', { zoom: 1 });
    bus.emit('view:pan', { dx: 27, dy: 0 });
    expect(view().center.x).toBeCloseTo(-10, 6);
  });

  it('goes back to « Ajuster à l’écran », which then follows the size of the stage', () => {
    const { bus, view } = setup();
    bus.emit('view:zoom', { zoom: 3 });
    bus.emit('view:fit', {});
    expect(view()).toEqual(FIT_VIEW);
  });

  it('animates the jumps, unless motion is reduced', () => {
    const { bus, zoom, view, advance } = setup({ reducedMotion: false });
    const start = fitZoom(SIZE, { preset: 'youtube', width: 1920, height: 1080 });
    bus.emit('view:zoom', { zoom: 2, animate: true });
    advance(0);
    advance(100);
    expect(zoom()).toBeGreaterThan(start);
    expect(zoom()).toBeLessThan(2);
    advance(200);
    expect(zoom()).toBe(2);
    bus.emit('view:fit', { animate: true });
    advance(0);
    advance(300);
    expect(view()).toEqual(FIT_VIEW);
  });

  it('zooms on the selected character, or fits the frame without a selection', () => {
    const { bus, store, view } = setup();
    bus.emit('character:select', { characterId: null });
    bus.emit('view:zoom', { zoom: 3 });
    bus.emit('view:selection');
    expect(view()).toEqual(FIT_VIEW);
    const id = store.state.project.present.characters[0]?.id ?? '';
    bus.emit('character:select', { characterId: id });
    bus.emit('view:selection');
    expect(view().zoom).not.toBeNull();
  });

  it('remembers the hand tool and the fit during playback option', () => {
    const { bus, store } = setup();
    bus.emit('view:options', { hand: true, fitDuringPlayback: true });
    expect(store.state.session.viewOptions).toEqual({ hand: true, fitDuringPlayback: true });
  });
});
