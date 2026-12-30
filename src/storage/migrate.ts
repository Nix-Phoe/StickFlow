// Migration des fichiers de Projet vers la version actuelle (6), avant validation.
// Ne valide rien : des données abîmées sont laissées telles quelles pour que la lecture les refuse.

import { DEFAULT_FORMAT } from '../core/formats';
import { DEFAULT_PROJECT_UI } from '../model/ai-groups';

/** Personnage créé à partir du squelette unique d'un projet de version 1. */
export const MIGRATED_CHARACTER = { id: 'character-1', name: 'Personnage 1' } as const;

/** Convertit le contenu `project` d'un fichier de `version` donnée au format de la version 6. */
export function migrateProject(version: number, project: unknown): unknown {
  if (version >= 6 || !isRecord(project)) return project;
  let migrated = project;
  if (version < 2) migrated = fromVersion1(migrated);
  if (version < 3) migrated = fromVersion2(migrated);
  if (version < 4) migrated = fromVersion3(migrated);
  if (version < 5) migrated = fromVersion4(migrated);
  return fromVersion5(migrated);
}

/** Version 5 : pas d'objets animables. */
function fromVersion5(project: Record<string, unknown>): Record<string, unknown> {
  const { keyframes } = project;
  const migrated = { ...project, objects: [] };
  if (!Array.isArray(keyframes)) return migrated;
  return { ...migrated, keyframes: keyframes.map((keyframe: unknown) => (isRecord(keyframe) ? { ...keyframe, objects: {} } : keyframe)) };
}

/** Version 4 : pas d'état d'affichage ; les groupes d'images IA sont repliés (valeur par défaut). */
function fromVersion4(project: Record<string, unknown>): Record<string, unknown> {
  return { ...project, ui: DEFAULT_PROJECT_UI };
}

/** Version 3 : l'arrière-plan était une simple couleur HEX (ou `null`). */
function fromVersion3(project: Record<string, unknown>): Record<string, unknown> {
  const { environment } = project;
  if (!isRecord(environment) || typeof environment.background !== 'string') return project;
  return { ...project, environment: { ...environment, background: { type: 'color', color: environment.background.toLowerCase() } } };
}

/** Version 2 : pas de format de vidéo ; l'export était en 16:9, comme YouTube. */
function fromVersion2(project: Record<string, unknown>): Record<string, unknown> {
  return { ...project, format: DEFAULT_FORMAT };
}

/** Version 1 : un seul squelette, une pose par image clé, pas de décor. */
function fromVersion1({ skeleton, keyframes, ...rest }: Record<string, unknown>): Record<string, unknown> {
  return {
    ...rest,
    characters: [
      {
        ...MIGRATED_CHARACTER,
        visible: true,
        locked: false,
        skeleton,
        appearance: { scale: 1, defaultColor: null, segmentColors: {}, segmentBands: {} },
      },
    ],
    keyframes: Array.isArray(keyframes)
      ? keyframes.map((keyframe: unknown) => {
          if (!isRecord(keyframe)) return keyframe;
          const { pose, rootPosition, ...other } = keyframe;
          return { ...other, poses: { [MIGRATED_CHARACTER.id]: { pose, rootPosition } } };
        })
      : keyframes,
    environment: { background: null, shapes: [], drawing: { tiles: {} } },
    recentColors: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
