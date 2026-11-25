// Groupes d'images générées par l'IA (v2.3) : les frames générées qui se suivent entre deux images
// clés (ou la transition de Répétition après la dernière) forment un groupe, que la timeline replie
// en une puce. Le repli est purement visuel : la séquence jouée et exportée ne change pas.
// Un groupe est désigné par l'id de l'image clé qui le précède : il garde ainsi son état quand la
// Fluidité régénère ses frames (intensité, courbe). Pur.

import type { ProjectUi } from '../core/types';
import type { SequenceFrame } from './sequence';

export const DEFAULT_PROJECT_UI: ProjectUi = { aiGroupsDefault: 'collapsed', collapsedAiGroups: {} };

export interface AiGroup {
  /** Id de l'image clé qui précède le groupe. */
  id: string;
  /** Position de la première frame du groupe dans la séquence. */
  start: number;
  count: number;
}

/** Ce que montre la timeline : une frame, ou un groupe (replié en puce, ou déplié avec ses frames). */
export type TimelineItem = { kind: 'frame'; index: number } | { kind: 'group'; group: AiGroup; collapsed: boolean };

const groupsCache = new WeakMap<readonly SequenceFrame[], readonly AiGroup[]>();

/** Groupes de la séquence, dans l'ordre. Même tableau pour la même séquence (mémoïsé). */
export function aiGroupsOf(sequence: readonly SequenceFrame[]): readonly AiGroup[] {
  const cached = groupsCache.get(sequence);
  if (cached) return cached;
  const groups: AiGroup[] = [];
  let current: AiGroup | null = null;
  sequence.forEach((frame, index) => {
    if (frame.kind === 'keyframe') {
      current = null;
      return;
    }
    if (current && current.id === frame.from) {
      current.count += 1;
      return;
    }
    current = { id: frame.from, start: index, count: 1 };
    groups.push(current);
  });
  groupsCache.set(sequence, groups);
  return groups;
}

/** Groupe qui contient la frame à la position `index`, ou `null` (image clé). */
export function aiGroupOf(sequence: readonly SequenceFrame[], index: number): AiGroup | null {
  return aiGroupsOf(sequence).find((g) => index >= g.start && index < g.start + g.count) ?? null;
}

export function isGroupCollapsed(ui: ProjectUi, groupId: string): boolean {
  return ui.collapsedAiGroups[groupId] ?? ui.aiGroupsDefault === 'collapsed';
}

/** Replie ou déplie un groupe ; même objet si rien ne change. */
export function withGroupState(ui: ProjectUi, groupId: string, collapsed: boolean): ProjectUi {
  if (ui.collapsedAiGroups[groupId] === collapsed) return ui;
  return { ...ui, collapsedAiGroups: { ...ui.collapsedAiGroups, [groupId]: collapsed } };
}

/** Tout replier ou tout déplier : la valeur par défaut change, les états propres sont oubliés. */
export function withAllGroups(ui: ProjectUi, collapsed: boolean): ProjectUi {
  const aiGroupsDefault = collapsed ? 'collapsed' : 'expanded';
  if (ui.aiGroupsDefault === aiGroupsDefault && Object.keys(ui.collapsedAiGroups).length === 0) return ui;
  return { aiGroupsDefault, collapsedAiGroups: {} };
}

/** Oublie l'état des groupes dont l'image clé a disparu ; même objet si rien ne change. */
export function pruneProjectUi(ui: ProjectUi, keyframeIds: readonly string[]): ProjectUi {
  const known = new Set(keyframeIds);
  const entries = Object.entries(ui.collapsedAiGroups);
  const kept = entries.filter(([id]) => known.has(id));
  return kept.length === entries.length ? ui : { ...ui, collapsedAiGroups: Object.fromEntries(kept) };
}

/** État de repli lu d'un fichier : les valeurs invalides sont ignorées. */
export function normalizeProjectUi(value: unknown): ProjectUi {
  if (typeof value !== 'object' || value === null) return DEFAULT_PROJECT_UI;
  const raw = value as Record<string, unknown>;
  const collapsedAiGroups: Record<string, boolean> = {};
  if (typeof raw.collapsedAiGroups === 'object' && raw.collapsedAiGroups !== null) {
    for (const [id, state] of Object.entries(raw.collapsedAiGroups)) {
      if (typeof state === 'boolean') collapsedAiGroups[id] = state;
    }
  }
  return { aiGroupsDefault: raw.aiGroupsDefault === 'expanded' ? 'expanded' : 'collapsed', collapsedAiGroups };
}

/** Éléments de la timeline, dans l'ordre de la séquence. */
export function timelineItems(sequence: readonly SequenceFrame[], ui: ProjectUi): TimelineItem[] {
  const items: TimelineItem[] = [];
  const groups = aiGroupsOf(sequence);
  let next = 0;
  for (const group of groups) {
    for (let index = next; index < group.start; index += 1) items.push({ kind: 'frame', index });
    items.push({ kind: 'group', group, collapsed: isGroupCollapsed(ui, group.id) });
    next = group.start + group.count;
  }
  for (let index = next; index < sequence.length; index += 1) items.push({ kind: 'frame', index });
  return items;
}

/** Une frame est visible si elle n'est pas dans un groupe replié. */
function isVisible(sequence: readonly SequenceFrame[], ui: ProjectUi, index: number): boolean {
  const group = aiGroupOf(sequence, index);
  return group === null || !isGroupCollapsed(ui, group.id);
}

/**
 * Frame visible suivante (`direction` 1) ou précédente (-1) : les frames d'un groupe replié sont
 * sautées, on va alors d'image clé en image clé. Reste sur place au bout de la séquence.
 */
export function stepVisibleFrame(sequence: readonly SequenceFrame[], ui: ProjectUi, index: number, direction: 1 | -1): number {
  for (let i = index + direction; i >= 0 && i < sequence.length; i += direction) {
    if (isVisible(sequence, ui, i)) return i;
  }
  return index;
}

/**
 * Groupe visé par Alt + flèche depuis la frame `index` : celui qui la contient, sinon (image clé)
 * celui qui la suit (→, `direction` 1) ou qui la précède (←, -1), comme le repli d'un bloc de code.
 */
export function adjacentGroup(sequence: readonly SequenceFrame[], index: number, direction: 1 | -1): AiGroup | null {
  return aiGroupOf(sequence, index) ?? aiGroupOf(sequence, index + direction);
}

/** Déplie le groupe replié qui contient la frame `index` (frame visée par une action) ; même objet sinon. */
export function revealFrame(sequence: readonly SequenceFrame[], ui: ProjectUi, index: number): ProjectUi {
  const group = aiGroupOf(sequence, index);
  return group && isGroupCollapsed(ui, group.id) ? withGroupState(ui, group.id, false) : ui;
}

/**
 * Une frame générée du groupe `groupId` devient l'image clé `keyframeId` : le groupe se scinde en
 * deux, et la seconde moitié (désignée par la nouvelle image clé) garde l'état propre du groupe.
 */
export function splitGroupState(ui: ProjectUi, groupId: string, keyframeId: string): ProjectUi {
  const state = ui.collapsedAiGroups[groupId];
  return state === undefined ? ui : withGroupState(ui, keyframeId, state);
}

export function countFrames(sequence: readonly SequenceFrame[]): { total: number; keyframes: number; generated: number } {
  const keyframes = sequence.filter((frame) => frame.kind === 'keyframe').length;
  return { total: sequence.length, keyframes, generated: sequence.length - keyframes };
}
