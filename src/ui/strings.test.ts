import { afterEach, describe, expect, it } from 'vitest';

import { formatBytes } from './format';
import { en } from './locales/en';
import { fr } from './locales/fr';
import { relativeTime } from './relative-time';
import { setLanguage, strings } from './strings';

afterEach(() => setLanguage('fr'));

/** Chemin de chaque texte : « panel.save », avec le nombre de paramètres d'une fonction. */
const paths = (tree: object, prefix = ''): string[] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null
      ? paths(value, `${prefix}${key}.`)
      : [`${prefix}${key}${typeof value === 'function' ? `(${value.length})` : ''}`],
  );

const texts = (tree: object): string[] =>
  Object.values(tree).flatMap((value) =>
    typeof value === 'object' && value !== null ? texts(value) : [typeof value === 'function' ? String(value) : value],
  );

describe('strings', () => {
  it('has exactly the same texts in every language', () => {
    expect(paths(en).sort()).toEqual(paths(fr).sort());
  });

  it('leaves no French in the English texts', () => {
    expect(texts(en).filter((text) => /[«»àâçéèêëîïôùûœ]|\b(le|la|les|des|une|pour|avec)\b/i.test(text))).toEqual([]);
  });

  it('switches language in place, so that a kept section shows the new texts', () => {
    const section = strings.toolbar;
    expect(section.undo).toBe('Annuler');
    setLanguage('en');
    expect(section.undo).toBe('Undo');
    expect(strings.stageSize.anchors).toHaveLength(9);
    expect(strings.appearance.part('head')).toBe('Head');
    expect(strings.panel.modeIndicator('characters')).toBe('Mode: Characters');
    setLanguage('fr');
    expect(section.undo).toBe('Annuler');
    expect(fr.toolbar.undo).toBe('Annuler');
  });

  it('writes sizes and dates in the chosen language', () => {
    setLanguage('en');
    const now = Date.UTC(2026, 9, 29, 12);
    expect(formatBytes(12.4 * 1024 * 1024)).toBe('12.4\u00a0MB');
    expect(relativeTime(now, now)).toBe('just now');
    expect(relativeTime(now - 2 * 3_600_000, now)).toBe('2 hr. ago');
    expect(relativeTime(Date.UTC(2026, 0, 15, 12), now)).toBe('Jan 15, 2026');
  });

  it('agrees plurals in English', () => {
    expect(en.timeline.counts(1, 1, 0)).toBe('1 frame · 1 key');
    expect(en.timeline.counts(5, 2, 3)).toBe('5 frames · 2 keys · 3 AI');
    expect(en.formats.outOfFrame(1, 0)).toBe('1 character is outside the frame.');
    expect(en.formats.outOfFrame(2, 1)).toBe('2 characters and 1 shape are outside the frame.');
  });
});
