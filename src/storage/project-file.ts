// Format de fichier d'un Projet : JSON versionné. Seules les images clés sont enregistrées
// (ADR 0002). À la lecture, un fichier ancien est d'abord migré (migrate.ts), puis sa structure
// est vérifiée ; les bornes des réglages sont ensuite appliquées par le module Projet (`createHistory`).

import {
  BUILTIN_BACKGROUND_IDS,
  BUILTIN_OBJECT_IDS,
  IMAGE_FITS,
  SHAPE_KINDS,
  SMOOTHING_CURVES,
  type Background,
  type BuiltinBackgroundId,
  type BuiltinObjectId,
  type Character,
  type ColorBand,
  type Environment,
  type FramePose,
  type ImageBackground,
  type ImageFit,
  type Keyframe,
  type LoopSettings,
  type ObjectPose,
  type ObjectSource,
  type Project,
  type SceneObject,
  type Shape,
  type ShapeKind,
  type SkeletonNode,
  type SmoothingCurve,
  type SmoothingSettings,
  type Vec2,
} from '../core/types';
import { normalizeFormat, type VideoFormat } from '../core/formats';
import { normalizeProjectUi, pruneProjectUi } from '../model/ai-groups';
import { normalizeHex } from '../model/color';
import { SkeletonError, sortSkeleton } from '../model/skeleton';
import { migrateProject } from './migrate';

export const PROJECT_FILE_FORMAT = 'stickflow-project';
export const PROJECT_FILE_VERSION = 6;

export interface ProjectFile {
  format: typeof PROJECT_FILE_FORMAT;
  version: number;
  project: Project;
}

export class ProjectFileError extends Error {
  override name = 'ProjectFileError';
}

export function toProjectFile(project: Project): ProjectFile {
  const { name, fps, format, characters, objects, keyframes, environment, recentColors, ai } = project;
  // L'état d'un groupe dont l'image clé a disparu (annulée, supprimée) n'est pas enregistré.
  const ui = pruneProjectUi(project.ui, keyframes.map((k) => k.id));
  return {
    format: PROJECT_FILE_FORMAT,
    version: PROJECT_FILE_VERSION,
    project: { name, fps, format, characters, objects, keyframes, environment, recentColors, ai, ui },
  };
}

/** Relit un fichier de Projet (objet JSON déjà parsé). Lève `ProjectFileError` s'il est invalide. */
export function fromProjectFile(data: unknown): Project {
  const file = record(data, 'fichier');
  if (file.format !== PROJECT_FILE_FORMAT) throw new ProjectFileError("Ce n'est pas un projet StickFlow");
  const version = number(file.version, 'version');
  if (version > PROJECT_FILE_VERSION) {
    throw new ProjectFileError(`Projet enregistré par une version plus récente (version ${version})`);
  }

  const project = record(migrateProject(version, file.project), 'projet');
  const ai = record(project.ai, 'réglages IA');
  return {
    name: string(project.name, 'nom'),
    fps: number(project.fps, 'IPS'),
    format: readFormat(project.format),
    characters: array(project.characters, 'personnages').map(readCharacter),
    objects: array(project.objects, 'objets').map(readObject),
    keyframes: array(project.keyframes, 'images clés').map(readKeyframe),
    environment: readEnvironment(project.environment),
    recentColors: array(project.recentColors, 'couleurs récentes').map((c) => color(c, 'couleur récente')),
    ai: { smoothing: readSmoothing(ai.smoothing), loop: readLoop(ai.loop) },
    // Affichage seulement : une valeur abîmée revient aux valeurs par défaut, sans refuser le fichier.
    ui: normalizeProjectUi(project.ui),
  };
}

// ---------- Lecture des parties ----------

function readCharacter(value: unknown): Character {
  const character = record(value, 'personnage');
  const skeleton = array(character.skeleton, 'squelette').map(readNode);
  try {
    sortSkeleton(skeleton);
  } catch (error) {
    if (error instanceof SkeletonError) throw new ProjectFileError(`Squelette invalide : ${error.message}`);
    throw error;
  }
  const appearance = record(character.appearance, 'apparence');
  const segmentColors: Record<string, string> = {};
  for (const [id, value] of Object.entries(record(appearance.segmentColors, 'couleurs des parties'))) {
    segmentColors[id] = color(value, `couleur de ${id}`);
  }
  // Absentes des fichiers v2 enregistrés avant la coloration partielle.
  const segmentBands: Record<string, ColorBand[]> = {};
  for (const [id, value] of Object.entries(appearance.segmentBands === undefined ? {} : record(appearance.segmentBands, 'zones de couleur'))) {
    segmentBands[id] = array(value, `zones de ${id}`).map((band) => {
      const zone = record(band, `zone de ${id}`);
      return { from: number(zone.from, 'début de zone'), to: number(zone.to, 'fin de zone'), color: color(zone.color, `couleur de zone de ${id}`) };
    });
  }
  return {
    id: string(character.id, 'id de personnage'),
    name: string(character.name, 'nom de personnage'),
    visible: boolean(character.visible, 'personnage visible'),
    locked: boolean(character.locked, 'personnage verrouillé'),
    skeleton,
    appearance: {
      scale: number(appearance.scale, 'taille'),
      defaultColor: appearance.defaultColor === null ? null : color(appearance.defaultColor, 'couleur du personnage'),
      segmentColors,
      segmentBands,
    },
  };
}

/** Format de la vidéo ; un préréglage inconnu devient une taille libre (normalizeFormat). */
function readFormat(value: unknown): VideoFormat {
  const format = record(value, 'format de la vidéo');
  return normalizeFormat({
    preset: string(format.preset, 'préréglage du format'),
    width: number(format.width, 'largeur du format'),
    height: number(format.height, 'hauteur du format'),
  });
}

function readNode(value: unknown): SkeletonNode {
  const node = record(value, 'nœud');
  const shape = node.shape;
  if (shape !== 'segment' && shape !== 'circle') throw new ProjectFileError(`Forme de nœud inconnue : ${String(shape)}`);
  return {
    id: string(node.id, 'id de nœud'),
    parentId: node.parentId === null ? null : string(node.parentId, 'parent de nœud'),
    length: number(node.length, 'longueur de nœud'),
    angle: number(node.angle, 'angle de nœud'),
    shape,
  };
}

function readKeyframe(value: unknown): Keyframe {
  const keyframe = record(value, 'image clé');
  const poses: Record<string, FramePose> = {};
  for (const [id, pose] of Object.entries(record(keyframe.poses, 'poses'))) poses[id] = readPose(pose);
  const objects: Record<string, ObjectPose> = {};
  for (const [id, pose] of Object.entries(record(keyframe.objects, "poses d'objets"))) objects[id] = readObjectPose(pose);
  const { at } = keyframe;
  // Une place invalide est ignorée : la frame retouchée devient une image clé ordinaire.
  const place = typeof at === 'number' && at > 0 && at < 1 ? { at } : {};
  return { id: string(keyframe.id, "id d'image clé"), poses, objects, ...place };
}

function readObjectPose(value: unknown): ObjectPose {
  const pose = record(value, "pose d'objet");
  return {
    position: readVec2(pose.position),
    rotation: number(pose.rotation, "angle d'objet"),
    scale: number(pose.scale, "taille d'objet"),
    flipped: boolean(pose.flipped, 'objet retourné'),
  };
}

/** Objet animable (v2.4) : structure vérifiée ici, bornes appliquées par le module Projet. */
function readObject(value: unknown): SceneObject {
  const object = record(value, 'objet');
  const { plane } = object;
  if (plane !== 'back' && plane !== 'front') throw new ProjectFileError(`Plan d'objet inconnu : ${String(plane)}`);
  return {
    id: string(object.id, "id d'objet"),
    name: string(object.name, "nom d'objet"),
    visible: boolean(object.visible, 'objet visible'),
    locked: boolean(object.locked, 'objet verrouillé'),
    plane,
    source: readObjectSource(object.source),
  };
}

function readObjectSource(value: unknown): ObjectSource {
  const source = record(value, "source d'objet");
  if (source.type === 'builtin') {
    const id = string(source.id, 'objet intégré');
    if (!(BUILTIN_OBJECT_IDS as readonly string[]).includes(id)) throw new ProjectFileError(`Objet inconnu : ${id}`);
    return { type: 'builtin', id: id as BuiltinObjectId };
  }
  if (source.type !== 'image') throw new ProjectFileError(`Source d'objet inconnue : ${String(source.type)}`);
  const width = number(source.width, "largeur d'image");
  const height = number(source.height, "hauteur d'image");
  if (width <= 0 || height <= 0) throw new ProjectFileError("Taille d'image invalide");
  return { type: 'image', assetId: string(source.assetId, "image d'objet"), width, height };
}

function readPose(value: unknown): FramePose {
  const frame = record(value, 'pose');
  const pose: Record<string, number> = {};
  for (const [id, angle] of Object.entries(record(frame.pose, 'angles'))) pose[id] = number(angle, `angle de ${id}`);
  return { pose, rootPosition: readVec2(frame.rootPosition) };
}

function readVec2(value: unknown): Vec2 {
  const point = record(value, 'position');
  return { x: number(point.x, 'x'), y: number(point.y, 'y') };
}

function readEnvironment(value: unknown): Environment {
  const environment = record(value, 'décor');
  const tiles: Record<string, string> = {};
  for (const [key, tile] of Object.entries(record(record(environment.drawing, 'calque de dessin').tiles, 'tuiles'))) {
    tiles[key] = string(tile, `tuile ${key}`);
  }
  return {
    background: environment.background === null ? null : readBackground(environment.background),
    shapes: array(environment.shapes, 'formes').map(readShape),
    drawing: { tiles },
  };
}

/** Arrière-plan (v2.1) : structure vérifiée ici, bornes appliquées par le module Projet. */
function readBackground(value: unknown): Background {
  const background = record(value, 'arrière-plan');
  switch (background.type) {
    case 'color':
      return { type: 'color', color: color(background.color, "couleur d'arrière-plan") };
    case 'gradient':
      return {
        type: 'gradient',
        from: color(background.from, 'début du dégradé'),
        to: color(background.to, 'fin du dégradé'),
        angle: number(background.angle, 'angle du dégradé'),
      };
    case 'builtin': {
      const id = string(background.id, 'arrière-plan intégré');
      if (!(BUILTIN_BACKGROUND_IDS as readonly string[]).includes(id)) throw new ProjectFileError(`Arrière-plan inconnu : ${id}`);
      return { type: 'builtin', id: id as BuiltinBackgroundId };
    }
    case 'image':
      return readImageBackground(background);
    default:
      throw new ProjectFileError(`Arrière-plan inconnu : ${String(background.type)}`);
  }
}

function readImageBackground(background: Record<string, unknown>): ImageBackground {
  const fit = string(background.fit, "ajustement de l'image");
  if (!(IMAGE_FITS as readonly string[]).includes(fit)) throw new ProjectFileError(`Ajustement inconnu : ${fit}`);
  const focus = record(background.focus, 'point focal');
  const image: ImageBackground = {
    type: 'image',
    assetId: string(background.assetId, "image d'arrière-plan"),
    fit: fit as ImageFit,
    focus: { x: number(focus.x, 'point focal x'), y: number(focus.y, 'point focal y') },
    zoom: number(background.zoom, 'zoom'),
    blur: number(background.blur, 'flou'),
    brightness: number(background.brightness, 'luminosité'),
    opacity: number(background.opacity, 'opacité'),
    tint: null,
  };
  if (background.tint !== null && background.tint !== undefined) {
    const tint = record(background.tint, 'voile');
    image.tint = { color: color(tint.color, 'couleur du voile'), amount: number(tint.amount, 'force du voile') };
  }
  if (background.credit !== undefined) {
    const credit = record(background.credit, 'crédit');
    image.credit = { author: string(credit.author, 'auteur'), url: string(credit.url, 'lien du crédit'), provider: string(credit.provider, 'fournisseur') };
  }
  return image;
}

function readShape(value: unknown): Shape {
  const shape = record(value, 'forme');
  if (!SHAPE_KINDS.includes(shape.kind as ShapeKind)) throw new ProjectFileError(`Forme inconnue : ${String(shape.kind)}`);
  return {
    id: string(shape.id, 'id de forme'),
    kind: shape.kind as ShapeKind,
    x: number(shape.x, 'x de forme'),
    y: number(shape.y, 'y de forme'),
    width: number(shape.width, 'largeur de forme'),
    height: number(shape.height, 'hauteur de forme'),
    rotation: number(shape.rotation, 'rotation de forme'),
    stroke: color(shape.stroke, 'contour de forme'),
    fill: shape.fill === null ? null : color(shape.fill, 'remplissage de forme'),
    strokeWidth: number(shape.strokeWidth, 'épaisseur de forme'),
    opacity: number(shape.opacity, 'opacité de forme'),
  };
}

function readSmoothing(value: unknown): SmoothingSettings {
  const smoothing = record(value, 'Fluidité');
  if (!SMOOTHING_CURVES.includes(smoothing.curve as SmoothingCurve)) {
    throw new ProjectFileError(`Courbe inconnue : ${String(smoothing.curve)}`);
  }
  return {
    enabled: boolean(smoothing.enabled, 'Fluidité activée'),
    intensity: number(smoothing.intensity, 'intensité'),
    curve: smoothing.curve as SmoothingCurve,
  };
}

function readLoop(value: unknown): LoopSettings {
  const loop = record(value, 'Répétition');
  return {
    enabled: boolean(loop.enabled, 'Répétition activée'),
    repeatCount: number(loop.repeatCount, 'nombre de répétitions'),
    infinite: boolean(loop.infinite, 'répétition infinie'),
    transitionFrames: number(loop.transitionFrames, 'transition'),
  };
}

// ---------- Vérifications élémentaires ----------

function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new ProjectFileError(`${what} manquant ou invalide`);
  return value as Record<string, unknown>;
}

function array(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw new ProjectFileError(`${what} : liste attendue`);
  return value;
}

function string(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new ProjectFileError(`${what} : texte attendu`);
  return value;
}

function number(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ProjectFileError(`${what} : nombre attendu`);
  return value;
}

function boolean(value: unknown, what: string): boolean {
  if (typeof value !== 'boolean') throw new ProjectFileError(`${what} : vrai / faux attendu`);
  return value;
}

/** Couleur HEX, normalisée en « #rrggbb ». */
function color(value: unknown, what: string): string {
  const hex = normalizeHex(string(value, what));
  if (!hex) throw new ProjectFileError(`${what} : couleur HEX attendue`);
  return hex;
}
