import { describe, expect, it } from 'vitest';

import { recordingContext } from '../test/recording-context';
import { paintScene } from './canvas2d';
import type { SpriteInstance } from './sprites';

const sprite = (changes: Partial<SpriteInstance> = {}): SpriteInstance => ({
  source: { type: 'image', assetId: 'a1', width: 40, height: 20 },
  x: 100,
  y: 50,
  width: 80,
  height: 40,
  rotation: 0.5,
  flipped: false,
  opacity: 1,
  ...changes,
});
const viewport = { width: 800, height: 800, worldHeight: 400 };
const bitmap = { width: 40, height: 20 } as ImageBitmap;

function paint(instance: SpriteInstance, ready = true) {
  const { context, log, calls } = recordingContext(800, 800);
  paintScene(context, viewport, [{ kind: 'sprites', role: 'back', sprites: [instance] }], { asset: () => (ready ? bitmap : null) });
  const args = (name: string): unknown[] | undefined => log.flatMap((e) => (e.kind === 'call' && e.name === name ? [e.args] : []))[0];
  return { args, calls };
}

describe('paintScene: objets', () => {
  it('draws an imported image at its place, size and angle (y goes down on screen)', () => {
    const { args } = paint(sprite());
    expect(args('translate')).toEqual([600, 300]);
    expect(args('rotate')).toEqual([-0.5]);
    expect(args('scale')).toBeUndefined();
    expect(args('drawImage')).toEqual([bitmap, -80, -40, 160, 80]);
  });

  it('mirrors a flipped object', () => {
    expect(paint(sprite({ flipped: true })).args('scale')).toEqual([-1, 1]);
  });

  it('draws nothing while the image is not ready', () => {
    expect(paint(sprite(), false).calls()).not.toContain('drawImage');
  });

  it('draws a built-in object with vectors, not an image', () => {
    const { calls } = paint(sprite({ source: { type: 'builtin', id: 'sword' } }));
    expect(calls()).toContain('fill');
    expect(calls()).not.toContain('drawImage');
  });
});
