import { describe, expect, it } from 'vitest';

import { BUILTIN_OBJECT_IDS } from '../../core/types';
import { BUILTIN_OBJECTS, OBJECT_CATEGORIES } from '../../model/builtin-objects';
import { recordingContext } from '../../test/recording-context';
import { OBJECT_PAINTERS } from '.';

describe('objets intégrés', () => {
  it('are five per category', () => {
    for (const category of OBJECT_CATEGORIES) {
      expect(BUILTIN_OBJECT_IDS.filter((id) => BUILTIN_OBJECTS[id].category === category)).toHaveLength(5);
    }
  });

  it.each(BUILTIN_OBJECT_IDS)('%s is drawn by code, and leaves the context as it found it', (id) => {
    const { context, calls } = recordingContext(100, 100);
    OBJECT_PAINTERS[id](context);
    const names = calls();
    expect(names.some((name) => name === 'fill' || name === 'stroke')).toBe(true);
    expect(names).not.toContain('drawImage');
    expect(names.filter((n) => n === 'save')).toHaveLength(names.filter((n) => n === 'restore').length);
  });

  it.each(BUILTIN_OBJECT_IDS)('%s has grab zones that stay close to its box', (id) => {
    const { width, height, zones } = BUILTIN_OBJECTS[id];
    for (const { a, b, radius } of zones) {
      for (const p of [a, b]) {
        expect(Math.abs(p.x) + radius).toBeLessThanOrEqual(width / 2 + 1);
        expect(Math.abs(p.y) + radius).toBeLessThanOrEqual(height / 2 + 1);
      }
    }
  });
});
