// Changements nommés du Projet et invariants. Fonctions pures : un changement sans effet
// renvoie le même objet Projet, ce qui permet de ne pas créer d'étape d'annulation.

import { DEFAULT_FORMAT, normalizeFormat, sameFormat, type VideoFormat } from '../../core/formats';
import { createId } from '../../core/id';
import {
  clamp,
  LIMITS,
  type Background,
  type Character,
  type ColorBand,
  type FramePose,
  type Keyframe,
  type LoopSettings,
  type ObjectPose,
  type ObjectSource,
  type Project,
  type SceneObject,
  type Shape,
  type SmoothingSettings,
  type Vec2,
} from '../../core/types';
import { normalizeProjectUi } from '../ai-groups';
import { mergeBackground, normalizeBackground, type BackgroundPatch } from '../background';
import { createCharacter, DUPLICATE_OFFSET, placeNewCharacter } from '../character';
import { newObjectPose, normalizeObjectPose, normalizeObjectSource, sameObjectPose, sortByPlane } from '../scene-object';
import { applyStageTransform, isIdentity, type StageTransform } from '../stage-resize';
import { normalizeBands } from '../color-bands';
import { normalizeHex } from '../color';

/** Liste fermée des modifications possibles d'un Projet. */
export type ProjectChange =
  | { type: 'rename'; name: string }
  | { type: 'setFps'; fps: number }
  /** Format de la vidéo (préréglage ou taille libre) : cadre de la scène et résolution de l'export. */
  | { type: 'setFormat'; format: VideoFormat }
  | { type: 'updateSmoothing'; changes: Partial<SmoothingSettings> }
  | { type: 'updateLoop'; changes: Partial<LoopSettings> }
  /**
   * Insère l'image clé `keyframeId` juste après `afterKeyframeId`, avec les poses données
   * (conversion d'une frame générée) ; les personnages sans pose donnée copient la précédente.
   */
  | {
      type: 'insertKeyframe';
      afterKeyframeId: string;
      keyframeId: string;
      poses?: Record<string, FramePose>;
      objects?: Record<string, ObjectPose>;
      /** Frame générée retouchée : elle garde sa place, sans ajouter de frame (`Keyframe.at`). */
      at?: number;
      gesture?: string;
    }
  | { type: 'deleteKeyframe'; keyframeId: string }
  /**
   * Change la pose des personnages et des objets donnés dans une image clé ; les autres ne bougent pas.
   * `gesture` : deux gestes sur la scène ne forment jamais une seule étape d'annulation.
   */
  | { type: 'poseKeyframe'; keyframeId: string; poses: Record<string, FramePose>; objects?: Record<string, ObjectPose>; gesture?: string }
  // ---------- Personnages ----------
  /**
   * Ajoute un stickman de base au-dessus des autres, dans sa pose de repos, à une place libre autour
   * de `near` (centre de la vue, v2.3 ; le centre de la scène par défaut).
   */
  | { type: 'addCharacter'; characterId: string; name: string; near?: Vec2 }
  /** Copie un personnage juste au-dessus de lui, avec son apparence et ses poses, légèrement décalé. */
  | { type: 'duplicateCharacter'; sourceId: string; characterId: string; name: string }
  | { type: 'removeCharacter'; characterId: string }
  | { type: 'renameCharacter'; characterId: string; name: string }
  /** Monte (1) ou descend (-1) un personnage dans l'ordre d'affichage. */
  | { type: 'moveCharacter'; characterId: string; direction: 1 | -1 }
  | { type: 'setCharacterVisibility'; characterId: string; visible: boolean }
  | { type: 'setCharacterLock'; characterId: string; locked: boolean }
  /** Colore les parties données, ou tout le personnage sans partie (`null` = couleur automatique). */
  | { type: 'setCharacterColor'; characterId: string; parts: readonly string[]; color: string | null }
  | { type: 'setCharacterScale'; characterId: string; scale: number }
  /** Remplace les zones de couleur des parties données (liste vide : plus de zone sur cette partie). */
  | { type: 'setPartBands'; characterId: string; bands: Record<string, readonly ColorBand[]> }
  // ---------- Objets (v2.4) ----------
  /** Ajoute un objet devant les personnages, dans toutes les images clés, à une place libre autour de `near`. */
  | { type: 'addObject'; objectId: string; name: string; source: ObjectSource; near?: Vec2 }
  | { type: 'duplicateObject'; sourceId: string; objectId: string; name: string }
  | { type: 'removeObject'; objectId: string }
  | { type: 'renameObject'; objectId: string; name: string }
  /** Monte (1) ou descend (-1) d'un rang ; au bord de son plan, l'objet passe de l'autre côté des personnages. */
  | { type: 'moveObject'; objectId: string; direction: 1 | -1 }
  | { type: 'setObjectVisibility'; objectId: string; visible: boolean }
  | { type: 'setObjectLock'; objectId: string; locked: boolean }
  // ---------- Décor ----------
  /** `gesture` : jeton d'un geste sur la scène, pour qu'un geste forme une étape d'annulation, et pas plus. */
  | { type: 'addShape'; shape: Shape; gesture?: string }
  | { type: 'updateShape'; shapeId: string; changes: Partial<Omit<Shape, 'id'>>; gesture?: string }
  | { type: 'removeShape'; shapeId: string }
  /** Remplace les tuiles peintes par un trait ; `null` = tuile redevenue transparente. */
  | { type: 'paintDrawing'; tiles: Record<string, string | null> }
  /** Arrière-plan (v2.1) ; `null` = celui du thème. `gesture` : un glisser de slider forme une seule étape. */
  | { type: 'setBackground'; background: Background | null; gesture?: string }
  /** Réglages de l'arrière-plan actuel (angle du dégradé, cadrage et effets de l'image…). */
  | { type: 'updateBackground'; changes: BackgroundPatch; gesture?: string }
  /**
   * Taille de la scène (v2.3) : nouveau format, contenu déplacé et mis à l'échelle (`transform`), et
   * calque de dessin transformé de même (`tiles` : toutes ses tuiles ; absent = calque inchangé).
   * Aussi « Recentrer le contenu » (même format, simple déplacement).
   */
  | { type: 'transformStage'; format: VideoFormat; transform: StageTransform; tiles?: Record<string, string> };

/** Réglages qui basculent : chaque bascule est une étape d'annulation à part. */
const TOGGLES: ReadonlySet<string> = new Set(['enabled', 'curve', 'infinite']);

/**
 * Clé de regroupement : deux changements consécutifs de même clé, assez rapprochés,
 * forment une seule étape d'annulation. `null` = jamais regroupé.
 */
export function coalesceKey(change: ProjectChange): string | null {
  switch (change.type) {
    case 'rename':
    case 'setFps':
      return change.type;
    case 'updateSmoothing':
    case 'updateLoop': {
      const fields = Object.keys(change.changes).sort();
      return fields.some((field) => TOGGLES.has(field)) ? null : `${change.type}:${fields.join(',')}`;
    }
    case 'poseKeyframe':
      return poseKey(change);
    // Insérer avec une pose, c'est déjà poser : les poses qui suivent rejoignent la même étape.
    case 'insertKeyframe':
      return change.poses ? poseKey(change) : null;
    case 'renameObject':
      return `renameObject:${change.objectId}`;
    case 'renameCharacter':
    case 'setCharacterScale':
      return `${change.type}:${change.characterId}`;
    case 'setCharacterColor':
      return `setCharacterColor:${change.characterId}:${[...change.parts].sort().join(',')}`;
    case 'setPartBands':
      return `setPartBands:${change.characterId}:${Object.keys(change.bands).sort().join(',')}`;
    // Une forme tracée par glisser (créée, puis agrandie) ou déplacée forme une seule étape.
    case 'addShape':
      return `shape:${change.shape.id}:${change.gesture ?? ''}`;
    case 'updateShape':
      return `shape:${change.shapeId}:${change.gesture ?? ''}`;
    case 'setBackground':
    case 'updateBackground':
      return change.gesture ? `background:${change.gesture}` : null;
    case 'setFormat':
    case 'transformStage':
    case 'deleteKeyframe':
    case 'addCharacter':
    case 'duplicateCharacter':
    case 'removeCharacter':
    case 'moveCharacter':
    case 'setCharacterVisibility':
    case 'setCharacterLock':
    case 'addObject':
    case 'duplicateObject':
    case 'removeObject':
    case 'moveObject':
    case 'setObjectVisibility':
    case 'setObjectLock':
    case 'removeShape':
    case 'paintDrawing':
      return null;
  }
}

/**
 * Retire une image clé. Après une image clé ordinaire, la première frame retouchée prend sa place :
 * les retouches suivantes sont resituées par rapport à elle.
 */
function withoutKeyframe(keyframes: readonly Keyframe[], index: number): Keyframe[] {
  const rest = keyframes.toSpliced(index, 1);
  const heir = rest[index];
  if (keyframes[index]?.at !== undefined || heir?.at === undefined) return rest;
  const { at: start, ...promoted } = heir;
  rest[index] = promoted;
  for (let i = index + 1; i < rest.length; i += 1) {
    const next = rest[i];
    if (next?.at === undefined) break;
    rest[i] = { ...next, at: (next.at - start) / (1 - start) };
  }
  return rest;
}

/** Poses d'une même image clé (et d'un même geste, s'il est donné). */
function poseKey({ keyframeId, gesture }: { keyframeId: string; gesture?: string }): string {
  return gesture ? `poseKeyframe:${keyframeId}:${gesture}` : `poseKeyframe:${keyframeId}`;
}

export function applyToProject(project: Project, change: ProjectChange): Project {
  switch (change.type) {
    case 'rename': {
      const name = cleanName(change.name, LIMITS.projectNameLength);
      return name === null || name === project.name ? project : { ...project, name };
    }
    case 'setFps': {
      const fps = toLimit(change.fps, LIMITS.fps, project.fps);
      return fps === project.fps ? project : { ...project, fps };
    }
    case 'setFormat': {
      const format = normalizeFormat(change.format);
      return sameFormat(format, project.format) ? project : { ...project, format };
    }
    case 'updateSmoothing': {
      const smoothing = normalizeSmoothing({ ...project.ai.smoothing, ...change.changes });
      return sameFields(smoothing, project.ai.smoothing)
        ? project
        : { ...project, ai: { ...project.ai, smoothing } };
    }
    case 'updateLoop': {
      const loop = normalizeLoop({ ...project.ai.loop, ...change.changes });
      return sameFields(loop, project.ai.loop) ? project : { ...project, ai: { ...project.ai, loop } };
    }
    case 'insertKeyframe': {
      const index = project.keyframes.findIndex((k) => k.id === change.afterKeyframeId);
      const source = project.keyframes[index];
      if (!source || project.keyframes.some((k) => k.id === change.keyframeId)) return project;
      const poses: Record<string, FramePose> = {};
      for (const { id } of project.characters) {
        const pose = change.poses?.[id] ?? source.poses[id];
        if (pose) poses[id] = copyPose(pose);
      }
      const objects: Record<string, ObjectPose> = {};
      for (const { id } of project.objects) {
        const pose = change.objects?.[id] ?? source.objects[id];
        if (pose) objects[id] = normalizeObjectPose(pose);
      }
      const inserted: Keyframe = { id: change.keyframeId, poses, objects, ...(change.at === undefined ? {} : { at: change.at }) };
      return { ...project, keyframes: project.keyframes.toSpliced(index + 1, 0, inserted) };
    }
    case 'deleteKeyframe': {
      const index = project.keyframes.findIndex((k) => k.id === change.keyframeId);
      // Un Projet garde toujours au moins une image clé.
      if (index === -1 || project.keyframes.length <= 1) return project;
      return { ...project, keyframes: withoutKeyframe(project.keyframes, index) };
    }
    case 'poseKeyframe': {
      const index = project.keyframes.findIndex((k) => k.id === change.keyframeId);
      const keyframe = project.keyframes[index];
      const known = Object.entries(change.poses).filter(([id]) => hasCharacter(project, id));
      const moved = Object.entries(change.objects ?? {}).flatMap(([id, pose]) => {
        const next = normalizeObjectPose(pose);
        return hasObject(project, id) && !sameObjectPose(next, keyframe?.objects[id]) ? [[id, next] as const] : [];
      });
      if (!keyframe || (known.length === 0 && moved.length === 0)) return project;
      const poses = { ...keyframe.poses };
      for (const [id, pose] of known) poses[id] = copyPose(pose);
      const objects = moved.length > 0 ? { ...keyframe.objects, ...Object.fromEntries(moved) } : keyframe.objects;
      return { ...project, keyframes: project.keyframes.with(index, { ...keyframe, poses, objects }) };
    }

    case 'addCharacter': {
      if (hasCharacter(project, change.characterId)) return project;
      const character = createCharacter(change.characterId, cleanName(change.name, LIMITS.characterNameLength) ?? '');
      const occupied = Object.values(project.keyframes[0]?.poses ?? {}).map((p) => p.rootPosition);
      const rootPosition = placeNewCharacter(occupied, change.near);
      return {
        ...project,
        characters: [...project.characters, character],
        keyframes: project.keyframes.map((k) => ({ ...k, poses: { ...k.poses, [character.id]: { pose: {}, rootPosition } } })),
      };
    }
    case 'duplicateCharacter': {
      const index = project.characters.findIndex((c) => c.id === change.sourceId);
      const source = project.characters[index];
      if (!source || hasCharacter(project, change.characterId)) return project;
      const copy: Character = {
        ...source,
        id: change.characterId,
        name: cleanName(change.name, LIMITS.characterNameLength) ?? source.name,
        appearance: { ...source.appearance, segmentColors: { ...source.appearance.segmentColors } },
      };
      return {
        ...project,
        characters: project.characters.toSpliced(index + 1, 0, copy),
        keyframes: project.keyframes.map((k) => {
          const pose = k.poses[source.id];
          if (!pose) return k;
          const rootPosition = { x: pose.rootPosition.x + DUPLICATE_OFFSET.x, y: pose.rootPosition.y + DUPLICATE_OFFSET.y };
          return { ...k, poses: { ...k.poses, [copy.id]: { pose: { ...pose.pose }, rootPosition } } };
        }),
      };
    }
    case 'removeCharacter': {
      // Un Projet garde toujours au moins un personnage.
      if (!hasCharacter(project, change.characterId) || project.characters.length <= 1) return project;
      return {
        ...project,
        characters: project.characters.filter((c) => c.id !== change.characterId),
        keyframes: project.keyframes.map((k) => {
          const { [change.characterId]: _removed, ...poses } = k.poses;
          return { ...k, poses };
        }),
      };
    }
    case 'renameCharacter': {
      const name = cleanName(change.name, LIMITS.characterNameLength);
      return name === null ? project : updateCharacter(project, change.characterId, (c) => (c.name === name ? c : { ...c, name }));
    }
    case 'moveCharacter': {
      const index = project.characters.findIndex((c) => c.id === change.characterId);
      const target = index + change.direction;
      const character = project.characters[index];
      const other = project.characters[target];
      if (!character || !other) return project;
      return { ...project, characters: project.characters.with(index, other).with(target, character) };
    }
    case 'setCharacterVisibility':
      return updateCharacter(project, change.characterId, (c) =>
        c.visible === change.visible ? c : { ...c, visible: change.visible },
      );
    case 'setCharacterLock':
      return updateCharacter(project, change.characterId, (c) => (c.locked === change.locked ? c : { ...c, locked: change.locked }));
    case 'setCharacterColor': {
      const color = change.color === null ? null : normalizeHex(change.color);
      if (change.color !== null && color === null) return project;
      return updateCharacter(project, change.characterId, (c) => {
        if (change.parts.length === 0) {
          // Tout le personnage : sa couleur, sans couleur propre de partie.
          if (c.appearance.defaultColor === color && Object.keys(c.appearance.segmentColors).length === 0) return c;
          return { ...c, appearance: { ...c.appearance, defaultColor: color, segmentColors: {} } };
        }
        const parts = change.parts.filter((id) => c.skeleton.some((n) => n.id === id));
        if (parts.length === 0) return c;
        const segmentColors = { ...c.appearance.segmentColors };
        for (const id of parts) {
          if (color === null) delete segmentColors[id];
          else segmentColors[id] = color;
        }
        return sameFields(segmentColors, c.appearance.segmentColors)
          ? c
          : { ...c, appearance: { ...c.appearance, segmentColors } };
      });
    }
    case 'setPartBands':
      return updateCharacter(project, change.characterId, (c) => {
        const segmentBands = { ...c.appearance.segmentBands };
        for (const [nodeId, bands] of Object.entries(change.bands)) {
          if (!c.skeleton.some((n) => n.id === nodeId)) continue;
          const normal = normalizeBands(bands);
          if (normal.length === 0) delete segmentBands[nodeId];
          else if (!sameBands(normal, segmentBands[nodeId] ?? [])) segmentBands[nodeId] = normal;
        }
        return sameBandMap(segmentBands, c.appearance.segmentBands) ? c : { ...c, appearance: { ...c.appearance, segmentBands } };
      });
    case 'setCharacterScale': {
      const scale = toScale(change.scale, Number.NaN);
      if (Number.isNaN(scale)) return project;
      return updateCharacter(project, change.characterId, (c) =>
        c.appearance.scale === scale ? c : { ...c, appearance: { ...c.appearance, scale } },
      );
    }

    case 'addObject': {
      const source = normalizeObjectSource(change.source);
      if (!source || hasObject(project, change.objectId)) return project;
      const name = cleanName(change.name, LIMITS.characterNameLength) ?? '';
      const object: SceneObject = { id: change.objectId, name, visible: true, locked: false, plane: 'front', source };
      const occupied = Object.values(project.keyframes[0]?.objects ?? {}).map((p) => p.position);
      const pose = newObjectPose(placeNewCharacter(occupied, change.near));
      return {
        ...project,
        objects: [...project.objects, object],
        keyframes: project.keyframes.map((k) => ({ ...k, objects: { ...k.objects, [object.id]: pose } })),
      };
    }
    case 'duplicateObject': {
      const index = project.objects.findIndex((o) => o.id === change.sourceId);
      const source = project.objects[index];
      if (!source || hasObject(project, change.objectId)) return project;
      const copy: SceneObject = { ...source, id: change.objectId, name: cleanName(change.name, LIMITS.characterNameLength) ?? source.name };
      return {
        ...project,
        objects: project.objects.toSpliced(index + 1, 0, copy),
        keyframes: project.keyframes.map((k) => {
          const pose = k.objects[source.id];
          if (!pose) return k;
          const position = { x: pose.position.x + DUPLICATE_OFFSET.x, y: pose.position.y + DUPLICATE_OFFSET.y };
          return { ...k, objects: { ...k.objects, [copy.id]: { ...pose, position } } };
        }),
      };
    }
    case 'removeObject':
      if (!hasObject(project, change.objectId)) return project;
      return {
        ...project,
        objects: project.objects.filter((o) => o.id !== change.objectId),
        keyframes: project.keyframes.map((k) => {
          const { [change.objectId]: _removed, ...objects } = k.objects;
          return { ...k, objects };
        }),
      };
    case 'renameObject': {
      const name = cleanName(change.name, LIMITS.characterNameLength);
      return name === null ? project : updateObject(project, change.objectId, (o) => (o.name === name ? o : { ...o, name }));
    }
    case 'moveObject': {
      const index = project.objects.findIndex((o) => o.id === change.objectId);
      const object = project.objects[index];
      if (!object) return project;
      const other = project.objects[index + change.direction];
      if (other?.plane === object.plane) {
        return { ...project, objects: project.objects.with(index, other).with(index + change.direction, object) };
      }
      // Au bord de son plan : il passe de l'autre côté des personnages, sans changer de rang.
      const plane = change.direction === 1 ? 'front' : 'back';
      return updateObject(project, object.id, (o) => (o.plane === plane ? o : { ...o, plane }));
    }
    case 'setObjectVisibility':
      return updateObject(project, change.objectId, (o) => (o.visible === change.visible ? o : { ...o, visible: change.visible }));
    case 'setObjectLock':
      return updateObject(project, change.objectId, (o) => (o.locked === change.locked ? o : { ...o, locked: change.locked }));

    case 'addShape': {
      if (project.environment.shapes.some((s) => s.id === change.shape.id)) return project;
      const shape = normalizeShape(change.shape);
      return shape ? withShapes(project, [...project.environment.shapes, shape]) : project;
    }
    case 'updateShape': {
      const index = project.environment.shapes.findIndex((s) => s.id === change.shapeId);
      const current = project.environment.shapes[index];
      if (!current) return project;
      const shape = normalizeShape({ ...current, ...change.changes, id: current.id });
      if (!shape || sameFields(shape, current)) return project;
      return withShapes(project, project.environment.shapes.with(index, shape));
    }
    case 'removeShape': {
      const shapes = project.environment.shapes.filter((s) => s.id !== change.shapeId);
      return shapes.length === project.environment.shapes.length ? project : withShapes(project, shapes);
    }
    case 'paintDrawing': {
      const entries = Object.entries(change.tiles);
      if (entries.length === 0) return project;
      const tiles = { ...project.environment.drawing.tiles };
      for (const [key, tile] of entries) {
        if (tile === null) delete tiles[key];
        else tiles[key] = tile;
      }
      return { ...project, environment: { ...project.environment, drawing: { tiles } } };
    }
    case 'setBackground': {
      const background = change.background === null ? null : normalizeBackground(change.background);
      if (change.background !== null && background === null) return project;
      return withBackground(project, background);
    }
    case 'updateBackground': {
      const merged = mergeBackground(project.environment.background, change.changes);
      const background = merged ? normalizeBackground(merged) : null;
      return background ? withBackground(project, background) : project;
    }
    case 'transformStage': {
      const format = normalizeFormat(change.format);
      const sameSize = sameFormat(format, project.format);
      if (sameSize && isIdentity(change.transform) && !change.tiles) return project;
      const moved = applyStageTransform(project, change.transform);
      const drawing = change.tiles ? { tiles: { ...change.tiles } } : moved.environment.drawing;
      return { ...moved, format: sameSize ? project.format : format, environment: { ...moved.environment, drawing } };
    }
  }
}

/** Nouvel arrière-plan ; le même Projet s'il ne change rien. */
function withBackground(project: Project, background: Background | null): Project {
  if (JSON.stringify(background) === JSON.stringify(project.environment.background)) return project;
  return { ...project, environment: { ...project.environment, background } };
}

/**
 * Ramène toutes les valeurs dans leurs bornes et garantit au moins un personnage, au moins
 * une image clé, et une pose de chaque personnage et de chaque objet (et d'eux seuls) dans chacune.
 */
export function normalizeProject(project: Project): Project {
  const characters = (project.characters.length > 0 ? project.characters : [createCharacter(createId(), '')]).map(
    (c) => ({
      ...c,
      appearance: {
        ...c.appearance,
        scale: toStoredScale(c.appearance.scale, 1),
        segmentBands: normalizeBandMap(c, c.appearance.segmentBands ?? {}),
      },
    }),
  );
  const objects = sortByPlane(
    (project.objects ?? []).flatMap((o) => {
      const source = normalizeObjectSource(o.source);
      return source ? [{ ...o, source }] : [];
    }),
  );
  const keyframes = project.keyframes.length > 0 ? project.keyframes : [{ id: createId(), poses: {}, objects: {} }];
  return {
    ...project,
    fps: toLimit(project.fps, LIMITS.fps, LIMITS.fps.min),
    format: project.format ? normalizeFormat(project.format) : DEFAULT_FORMAT,
    characters,
    objects,
    keyframes: keyframes.map((k) => {
      const poses: Record<string, FramePose> = {};
      for (const { id } of characters) poses[id] = k.poses[id] ?? { pose: {}, rootPosition: { x: 0, y: 0 } };
      const objectPoses: Record<string, ObjectPose> = {};
      for (const { id } of objects) objectPoses[id] = normalizeObjectPose(k.objects?.[id] ?? newObjectPose());
      return { ...k, poses, objects: objectPoses };
    }),
    environment: {
      ...project.environment,
      background: project.environment.background ? normalizeBackground(project.environment.background) : null,
      shapes: project.environment.shapes.flatMap((s) => normalizeShape(s) ?? []),
    },
    recentColors: project.recentColors.slice(0, LIMITS.recentColors),
    ai: {
      smoothing: normalizeSmoothing(project.ai.smoothing),
      loop: normalizeLoop(project.ai.loop),
    },
    ui: normalizeProjectUi(project.ui),
  };
}

/** Zones de couleur valides des parties du squelette ; une partie sans zone n'apparaît pas. */
function normalizeBandMap(character: Character, map: Record<string, readonly ColorBand[]>): Record<string, ColorBand[]> {
  const result: Record<string, ColorBand[]> = {};
  for (const [nodeId, bands] of Object.entries(map)) {
    const normal = character.skeleton.some((n) => n.id === nodeId) ? normalizeBands(bands) : [];
    if (normal.length > 0) result[nodeId] = normal;
  }
  return result;
}

function sameBands(a: readonly ColorBand[], b: readonly ColorBand[]): boolean {
  return a.length === b.length && a.every((band, i) => b[i] !== undefined && sameFields(band, b[i]));
}

function sameBandMap(a: Record<string, readonly ColorBand[]>, b: Record<string, readonly ColorBand[]>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/** Ajoute `color` en tête des couleurs récentes, sans doublon ; même Projet si rien ne change. */
export function withRecentColor(project: Project, color: string): Project {
  const hex = normalizeHex(color);
  if (!hex || project.recentColors[0] === hex) return project;
  const recentColors = [hex, ...project.recentColors.filter((c) => c !== hex)].slice(0, LIMITS.recentColors);
  return { ...project, recentColors };
}

// ---------- Aides ----------

function hasCharacter(project: Project, id: string): boolean {
  return project.characters.some((c) => c.id === id);
}

function hasObject(project: Project, id: string): boolean {
  return project.objects.some((o) => o.id === id);
}

function updateObject(project: Project, id: string, update: (object: SceneObject) => SceneObject): Project {
  const index = project.objects.findIndex((o) => o.id === id);
  const current = project.objects[index];
  if (!current) return project;
  const next = update(current);
  return next === current ? project : { ...project, objects: project.objects.with(index, next) };
}

function updateCharacter(project: Project, id: string, update: (character: Character) => Character): Project {
  const index = project.characters.findIndex((c) => c.id === id);
  const current = project.characters[index];
  if (!current) return project;
  const next = update(current);
  return next === current ? project : { ...project, characters: project.characters.with(index, next) };
}

function withShapes(project: Project, shapes: Shape[]): Project {
  return { ...project, environment: { ...project.environment, shapes } };
}

/** Forme ramenée dans ses bornes (couleurs normalisées) ; `null` si une couleur est invalide. */
function normalizeShape(shape: Shape): Shape | null {
  const stroke = normalizeHex(shape.stroke);
  const fill = shape.fill === null ? null : normalizeHex(shape.fill);
  if (!stroke || (shape.fill !== null && !fill)) return null;
  const finite = (value: number, fallback = 0): number => (Number.isFinite(value) ? value : fallback);
  return {
    ...shape,
    x: finite(shape.x),
    y: finite(shape.y),
    width: Math.max(0, finite(shape.width)),
    height: Math.max(0, finite(shape.height)),
    rotation: finite(shape.rotation),
    stroke,
    fill,
    strokeWidth: clamp(finite(shape.strokeWidth, LIMITS.strokeWidth.min), LIMITS.strokeWidth.min, LIMITS.strokeWidth.max),
    opacity: clamp(finite(shape.opacity, 1), 0, 1),
  };
}

function copyPose({ pose, rootPosition }: FramePose): FramePose {
  return { pose: { ...pose }, rootPosition: { ...rootPosition } };
}

/** Nom sans espaces autour, coupé à `maxLength` ; `null` s'il est vide (on garde alors l'ancien). */
function cleanName(name: string, maxLength: number): string | null {
  const trimmed = name.trim().slice(0, maxLength);
  return trimmed === '' ? null : trimmed;
}

function normalizeSmoothing(settings: SmoothingSettings): SmoothingSettings {
  return {
    ...settings,
    intensity: toLimit(settings.intensity, LIMITS.smoothingIntensity, LIMITS.smoothingIntensity.min),
  };
}

function normalizeLoop(settings: LoopSettings): LoopSettings {
  return {
    ...settings,
    repeatCount: toLimit(settings.repeatCount, LIMITS.loopRepeat, LIMITS.loopRepeat.min),
    transitionFrames: toLimit(settings.transitionFrames, LIMITS.loopTransitionFrames, LIMITS.loopTransitionFrames.min),
  };
}

/** Entier ramené dans les bornes ; `fallback` si la valeur n'est pas un nombre. */
function toLimit(value: number, limit: { min: number; max: number }, fallback: number): number {
  return Number.isFinite(value) ? clamp(Math.round(value), limit.min, limit.max) : fallback;
}

/** Taille ramenée entre 50 et 200 % (curseur), au centième. */
function toScale(value: number, fallback: number): number {
  const { min, max } = LIMITS.characterScale;
  return Number.isFinite(value) ? clamp(Math.round(value * 100) / 100, min, max) : fallback;
}

/** Taille d'un projet relu : celle qu'un changement de taille de la scène peut donner (10 à 800 %, v2.3). */
function toStoredScale(value: number, fallback: number): number {
  const { min, max } = LIMITS.characterScaleRange;
  return Number.isFinite(value) ? clamp(Math.round(value * 1000) / 1000, min, max) : fallback;
}

/** Mêmes clés et mêmes valeurs (comparaison superficielle). */
function sameFields<T extends object>(a: T, b: T): boolean {
  const keys = Object.keys(a) as Array<keyof T>;
  return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key], b[key]));
}
