import { describe, expect, it } from 'vitest';

import { createStageGestures, type GesturePointer } from './stage-gestures';

function setup() {
  const log: string[] = [];
  let time = 0;
  let timer: (() => void) | null = null;
  const gestures = createStageGestures<string>({
    now: () => time,
    setTimer: (callback) => {
      timer = callback;
      return () => (timer = null);
    },
    editDown: (payload) => log.push(`down ${payload}`),
    editMove: (payload) => log.push(`move ${payload}`),
    editUp: (payload) => log.push(`up ${payload}`),
    pan: (dx, dy) => log.push(`pan ${Math.round(dx)},${Math.round(dy)}`),
    zoom: (factor, at) => log.push(`zoom ${factor.toFixed(2)} @${Math.round(at.x)},${Math.round(at.y)}`),
    fit: () => log.push('fit'),
  });
  const p = (id: number, x: number, y: number, type: GesturePointer['type'] = 'touch', button = 0): GesturePointer => ({ id, type, button, x, y });
  return {
    gestures,
    log,
    p,
    wait: (ms: number) => (time += ms),
    fireTimer: () => {
      const callback = timer;
      timer = null;
      callback?.();
    },
  };
}

describe('createStageGestures', () => {
  it('la souris édite tout de suite', () => {
    const { gestures, log, p } = setup();
    gestures.down(p(1, 0, 0, 'mouse'), 'a', false);
    gestures.move(p(1, 5, 0, 'mouse'), 'b');
    gestures.up(p(1, 5, 0, 'mouse'), 'c');
    expect(log).toEqual(['down a', 'move b', 'up c']);
  });

  it('un toucher bref édite au relâchement (sélection d’un nœud)', () => {
    const { gestures, log, p } = setup();
    gestures.down(p(1, 0, 0), 'a', false);
    expect(log).toEqual([]);
    gestures.up(p(1, 0, 0), 'b');
    expect(log).toEqual(['down a', 'up b']);
  });

  it('un doigt qui bouge commence l’édition, avec les mouvements déjà faits', () => {
    const { gestures, log, p } = setup();
    gestures.down(p(1, 0, 0), 'a', false);
    gestures.move(p(1, 2, 0), 'b');
    gestures.move(p(1, 20, 0), 'c');
    gestures.move(p(1, 30, 0), 'd');
    expect(log).toEqual(['down a', 'move b', 'move c', 'move d']);
  });

  it('un doigt posé sans bouger commence l’édition après un court délai', () => {
    const { gestures, log, p, fireTimer } = setup();
    gestures.down(p(1, 0, 0), 'a', false);
    fireTimer();
    expect(log).toEqual(['down a']);
  });

  it('deux doigts posés ensemble zooment et déplacent la vue, sans rien éditer', () => {
    const { gestures, log, p } = setup();
    gestures.down(p(1, 100, 100), 'a', false);
    gestures.down(p(2, 200, 100), 'b', false);
    gestures.move(p(2, 300, 100), 'c');
    expect(log).toEqual(['zoom 2.00 @200,100', 'pan 50,0']);
    gestures.up(p(1, 100, 100), 'd');
    gestures.up(p(2, 300, 100), 'e');
    expect(log.some((line) => line.startsWith('down') || line.startsWith('up'))).toBe(false);
  });

  it('un second doigt pendant une édition est ignoré', () => {
    const { gestures, log, p } = setup();
    gestures.down(p(1, 0, 0), 'a', false);
    gestures.move(p(1, 30, 0), 'b');
    gestures.down(p(2, 100, 0), 'x', false);
    gestures.move(p(2, 150, 0), 'y');
    gestures.move(p(1, 40, 0), 'c');
    expect(log).toEqual(['down a', 'move b', 'move c']);
  });

  it('en mode déplacement (Espace, clic molette, outil Main), le glisser déplace la vue', () => {
    const { gestures, log, p } = setup();
    gestures.down(p(1, 0, 0, 'mouse', 1), 'a', true);
    gestures.move(p(1, 10, -5, 'mouse', 1), 'b');
    gestures.up(p(1, 10, -5, 'mouse', 1), 'c');
    expect(log).toEqual(['pan 10,-5']);
    expect(gestures.panned()).toBe(true);
  });

  it('deux tapes rapides à deux doigts reviennent à « Ajuster à l’écran »', () => {
    const { gestures, log, p, wait } = setup();
    const tap = (): void => {
      gestures.down(p(1, 100, 100), 'a', false);
      gestures.down(p(2, 200, 100), 'b', false);
      wait(80);
      gestures.up(p(1, 100, 100), 'c');
      gestures.up(p(2, 200, 100), 'd');
    };
    tap();
    wait(150);
    tap();
    expect(log).toEqual(['fit']);
  });
});
