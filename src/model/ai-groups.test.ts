import { describe, expect, it } from 'vitest';

import type { SequenceFrame } from './sequence';
import {
  adjacentGroup,
  aiGroupOf,
  aiGroupsOf,
  countFrames,
  DEFAULT_PROJECT_UI,
  isGroupCollapsed,
  normalizeProjectUi,
  pruneProjectUi,
  revealFrame,
  splitGroupState,
  stepVisibleFrame,
  timelineItems,
  withAllGroups,
  withGroupState,
} from './ai-groups';

const key = (id: string): SequenceFrame => ({ kind: 'keyframe', id, poses: {}, objects: {} });
const gen = (from: string, to: string, step: number): SequenceFrame => ({
  kind: 'generated',
  id: `${from}→${to}#${step}`,
  from,
  to,
  step,
  at: 0.5,
  poses: {},
  objects: {},
});

/** clé a → IA ×3 → clé b → IA ×2 → clé c → transition ×1 vers a. */
const sequence: SequenceFrame[] = [
  key('a'),
  gen('a', 'b', 1),
  gen('a', 'b', 2),
  gen('a', 'b', 3),
  key('b'),
  gen('b', 'c', 1),
  gen('b', 'c', 2),
  key('c'),
  gen('c', 'a', 1),
];

describe('aiGroupsOf', () => {
  it('groupe les images générées consécutives, désignées par l’image clé qui les précède', () => {
    expect(aiGroupsOf(sequence)).toEqual([
      { id: 'a', start: 1, count: 3 },
      { id: 'b', start: 5, count: 2 },
      { id: 'c', start: 8, count: 1 },
    ]);
  });

  it('ne trouve aucun groupe sans image générée', () => {
    expect(aiGroupsOf([key('a'), key('b')])).toEqual([]);
  });

  it('rend le même tableau pour la même séquence', () => {
    expect(aiGroupsOf(sequence)).toBe(aiGroupsOf(sequence));
  });

  it('trouve le groupe d’une image', () => {
    expect(aiGroupOf(sequence, 6)?.id).toBe('b');
    expect(aiGroupOf(sequence, 4)).toBeNull();
  });
});

describe('état de repli', () => {
  it('suit la valeur par défaut du projet, sauf état propre au groupe', () => {
    const ui = { aiGroupsDefault: 'collapsed' as const, collapsedAiGroups: { b: false } };
    expect(isGroupCollapsed(ui, 'a')).toBe(true);
    expect(isGroupCollapsed(ui, 'b')).toBe(false);
    expect(isGroupCollapsed({ ...ui, aiGroupsDefault: 'expanded' }, 'a')).toBe(false);
  });

  it('change un groupe sans toucher aux autres', () => {
    const ui = withGroupState(DEFAULT_PROJECT_UI, 'a', false);
    expect(ui.collapsedAiGroups).toEqual({ a: false });
    expect(withGroupState(ui, 'a', false)).toBe(ui);
  });

  it('replie ou déplie tout : nouvelle valeur par défaut, états propres oubliés', () => {
    const ui = withAllGroups({ aiGroupsDefault: 'collapsed', collapsedAiGroups: { a: false, b: true } }, false);
    expect(ui).toEqual({ aiGroupsDefault: 'expanded', collapsedAiGroups: {} });
  });

  it('oublie l’état des groupes dont l’image clé n’existe plus', () => {
    const ui = { aiGroupsDefault: 'collapsed' as const, collapsedAiGroups: { a: false, gone: true } };
    expect(pruneProjectUi(ui, ['a', 'b']).collapsedAiGroups).toEqual({ a: false });
    const clean = { aiGroupsDefault: 'collapsed' as const, collapsedAiGroups: { a: false } };
    expect(pruneProjectUi(clean, ['a'])).toBe(clean);
  });

  it('remplace les valeurs invalides par les valeurs par défaut', () => {
    expect(normalizeProjectUi(undefined)).toEqual(DEFAULT_PROJECT_UI);
    expect(normalizeProjectUi({ aiGroupsDefault: 'x', collapsedAiGroups: { a: 'oui', b: false } })).toEqual({
      aiGroupsDefault: 'collapsed',
      collapsedAiGroups: { b: false },
    });
  });
});

describe('timelineItems', () => {
  it('remplace un groupe replié par une puce, et garde les images d’un groupe déplié', () => {
    const ui = { aiGroupsDefault: 'collapsed' as const, collapsedAiGroups: { b: false } };
    const items = timelineItems(sequence, ui);
    expect(items.map((item) => (item.kind === 'frame' ? item.index : `${item.group.id}:${item.collapsed}`))).toEqual([
      0,
      'a:true',
      4,
      'b:false',
      7,
      'c:true',
    ]);
  });
});

describe('stepVisibleFrame', () => {
  const ui = { aiGroupsDefault: 'collapsed' as const, collapsedAiGroups: { b: false } };

  it('saute les groupes repliés : d’image clé en image clé', () => {
    expect(stepVisibleFrame(sequence, ui, 0, 1)).toBe(4);
    expect(stepVisibleFrame(sequence, ui, 4, -1)).toBe(0);
  });

  it('parcourt les images d’un groupe déplié', () => {
    expect(stepVisibleFrame(sequence, ui, 4, 1)).toBe(5);
    expect(stepVisibleFrame(sequence, ui, 7, -1)).toBe(6);
  });

  it('reste sur place aux bouts de la séquence', () => {
    expect(stepVisibleFrame(sequence, ui, 7, 1)).toBe(7);
    expect(stepVisibleFrame(sequence, ui, 0, -1)).toBe(0);
  });

  it('sort d’un groupe replié par sa première image visible', () => {
    expect(stepVisibleFrame(sequence, ui, 2, 1)).toBe(4);
    expect(stepVisibleFrame(sequence, ui, 2, -1)).toBe(0);
  });
});

describe('countFrames', () => {
  it('compte les images clés et les images IA', () => {
    expect(countFrames(sequence)).toEqual({ total: 9, keyframes: 3, generated: 6 });
  });
});

describe('adjacentGroup', () => {
  it('vise le groupe qui contient l’image', () => {
    expect(adjacentGroup(sequence, 2, 1)?.id).toBe('a');
    expect(adjacentGroup(sequence, 2, -1)?.id).toBe('a');
  });

  it('depuis une image clé, vise le groupe qui la suit (→) ou qui la précède (←)', () => {
    expect(adjacentGroup(sequence, 4, 1)?.id).toBe('b');
    expect(adjacentGroup(sequence, 4, -1)?.id).toBe('a');
    expect(adjacentGroup([key('a'), key('b')], 0, 1)).toBeNull();
  });
});

describe('revealFrame', () => {
  it('déplie le groupe replié qui contient l’image', () => {
    const ui = { aiGroupsDefault: 'collapsed' as const, collapsedAiGroups: {} };
    expect(revealFrame(sequence, ui, 6).collapsedAiGroups).toEqual({ b: false });
  });

  it('ne change rien pour une image visible', () => {
    const ui = { aiGroupsDefault: 'collapsed' as const, collapsedAiGroups: { b: false } };
    expect(revealFrame(sequence, ui, 6)).toBe(ui);
    expect(revealFrame(sequence, ui, 0)).toBe(ui);
  });
});

describe('splitGroupState', () => {
  it('donne à la nouvelle image clé l’état du groupe d’où elle vient', () => {
    const ui = { aiGroupsDefault: 'collapsed' as const, collapsedAiGroups: { a: false } };
    expect(splitGroupState(ui, 'a', 'k').collapsedAiGroups).toEqual({ a: false, k: false });
  });

  it('ne note rien quand le groupe suit la valeur par défaut', () => {
    const ui = { aiGroupsDefault: 'collapsed' as const, collapsedAiGroups: {} };
    expect(splitGroupState(ui, 'a', 'k')).toBe(ui);
  });
});
