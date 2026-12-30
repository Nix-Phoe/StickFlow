// Nouveau projet : un stickman au repos, ou la copie d'un modèle de départ. Pur.

import type { VideoFormat } from '../core/formats';
import { createId } from '../core/id';
import { clamp, LIMITS, type Project, type ProjectUi } from '../core/types';
import { createCharacter } from './character';
import { DEFAULT_PROJECT_UI } from './ai-groups';

export interface NewProjectOptions {
  name: string;
  format: VideoFormat;
  /** IPS choisi ; sans valeur, celui du modèle (12 sans modèle). */
  fps?: number;
  /** Nom du personnage de départ, dans la langue de l'interface (v2.5 : aussi celui d'un modèle à un personnage). */
  characterName: string;
  /** Projet de départ, copié : il n'est jamais modifié. */
  template?: Project;
  /** Images IA dans la timeline (préférence des Réglages, v2.3) ; repliées sans valeur. */
  aiGroups?: ProjectUi['aiGroupsDefault'];
}

const DEFAULT_FPS = 12;

export function createProject({ name, format, fps, characterName, template, aiGroups = 'collapsed' }: NewProjectOptions): Project {
  const base = template ? structuredClone(template) : blankProject(characterName);
  const chosenFps = fps ?? base.fps;
  const [character, ...others] = base.characters;
  return {
    ...base,
    characters: character && others.length === 0 ? [{ ...character, name: characterName }] : base.characters,
    name,
    format,
    fps: clamp(Math.round(chosenFps), LIMITS.fps.min, LIMITS.fps.max),
    ui: { aiGroupsDefault: aiGroups, collapsedAiGroups: {} },
  };
}

function blankProject(characterName: string): Project {
  const character = createCharacter(createId(), characterName);
  return {
    name: '',
    fps: DEFAULT_FPS,
    format: { preset: 'youtube', width: 1920, height: 1080 },
    characters: [character],
    objects: [],
    keyframes: [{ id: createId(), poses: { [character.id]: { pose: {}, rootPosition: { x: 0, y: 0 } } }, objects: {} }],
    environment: { background: null, shapes: [], drawing: { tiles: {} } },
    recentColors: [],
    ui: DEFAULT_PROJECT_UI,
    ai: {
      smoothing: { enabled: true, intensity: 3, curve: 'smooth' },
      loop: { enabled: false, repeatCount: 3, infinite: true, transitionFrames: 4 },
    },
  };
}

/**
 * Nom d'un nouveau projet : celui demandé (ou `fallback` s'il est vide), numéroté s'il est déjà
 * pris (« Projet sans titre 2 »).
 */
export function uniqueName(wanted: string, taken: readonly string[], fallback = wanted): string {
  const base = (wanted.trim() || fallback.trim()).slice(0, LIMITS.projectNameLength);
  const names = new Set(taken);
  if (!names.has(base)) return base;
  let n = 2;
  while (names.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}
