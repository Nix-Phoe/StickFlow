// Taille de la scène (v2.3) : passer d'un format de vidéo à un autre avec un point d'ancrage, en
// gardant la taille du contenu en pixels (la scène s'agrandit ou rétrécit autour de lui), ou en
// l'adaptant à la nouvelle taille. Le cadre mesure toujours FRAME_WORLD_HEIGHT unités de haut :
// changer de taille revient donc à transformer le contenu dans le monde (échelle, puis décalage).
// Le calque de dessin (matriciel) est transformé à part, dans le navigateur. Pur.

import type { VideoFormat } from '../core/formats';
import { clamp, LIMITS, type Character, type FramePose, type ObjectPose, type Project, type Shape, type Vec2 } from '../core/types';
import { characterBounds, type Bounds } from './character';
import { FRAME_WORLD_HEIGHT } from './format-fit';
import { objectBounds } from './scene-object';
import { shapeOutline } from './shape';

/** Point d'ancrage : de quel côté la scène s'agrandit ou rétrécit (0 = gauche / haut, 1 = droite / bas). */
export interface StageAnchor {
  x: 0 | 0.5 | 1;
  y: 0 | 0.5 | 1;
}

/** Les 9 ancrages d'une grille de 3 × 3, ligne par ligne, de haut en bas. */
export const STAGE_ANCHORS: readonly StageAnchor[] = ([0, 0.5, 1] as const).flatMap((y) =>
  ([0, 0.5, 1] as const).map((x) => ({ x, y })),
);

/** Transformation du monde : chaque point p devient `scale` × p + `offset`. */
export interface StageTransform {
  scale: number;
  offset: Vec2;
}

export const IDENTITY_TRANSFORM: StageTransform = { scale: 1, offset: { x: 0, y: 0 } };
/** Épaisseur des traits d'un personnage à la taille 1, pour mesurer le contenu. */
const STROKE_WIDTH = 9;

/**
 * Transformation du contenu pour passer de `from` à `to`. Sans adaptation, une unité garde sa taille
 * en pixels de l'export ; avec, le contenu est mis à l'échelle (au plus juste pour tenir en largeur et
 * en hauteur). Le point d'ancrage de l'ancienne scène reste au même endroit de la nouvelle.
 */
export function stageTransform(from: VideoFormat, to: VideoFormat, anchor: StageAnchor, fitContent: boolean): StageTransform {
  // Échelle du contenu en pixels de l'export.
  const pixelScale = fitContent ? Math.min(to.width / from.width, to.height / from.height) : 1;
  const unitsPerPixel = FRAME_WORLD_HEIGHT / to.height;
  const scale = (pixelScale * from.height) / to.height;
  const offset = {
    x: unitsPerPixel * (anchor.x - 0.5) * (to.width - pixelScale * from.width),
    y: unitsPerPixel * (0.5 - anchor.y) * (to.height - pixelScale * from.height),
  };
  return { scale: round(scale), offset: { x: round(offset.x), y: round(offset.y) } };
}

export function transformPoint({ scale, offset }: StageTransform, point: Vec2): Vec2 {
  return { x: scale * point.x + offset.x, y: scale * point.y + offset.y };
}

export function isIdentity(transform: StageTransform): boolean {
  return transform.scale === 1 && transform.offset.x === 0 && transform.offset.y === 0;
}

/** Pose d'un personnage après la transformation (sa racine bouge ; ses angles ne changent pas). */
export function transformPose(transform: StageTransform, pose: FramePose): FramePose {
  return { ...pose, rootPosition: transformPoint(transform, pose.rootPosition) };
}

/** Pose d'un objet après la transformation : sa place et sa taille changent, pas son angle. */
export function transformObjectPose(transform: StageTransform, pose: ObjectPose): ObjectPose {
  const { min, max } = LIMITS.objectScale;
  return { ...pose, position: transformPoint(transform, pose.position), scale: clamp(pose.scale * transform.scale, min, max) };
}

/** Transforme toutes les poses d'une frame (personnages et objets). */
export function transformFramePoses<
  F extends { poses: Readonly<Record<string, FramePose>>; objects: Readonly<Record<string, ObjectPose>> },
>(transform: StageTransform, frame: F): F {
  return {
    ...frame,
    poses: Object.fromEntries(Object.entries(frame.poses).map(([id, pose]) => [id, transformPose(transform, pose)])),
    objects: Object.fromEntries(Object.entries(frame.objects).map(([id, pose]) => [id, transformObjectPose(transform, pose)])),
  };
}

/**
 * Applique la transformation aux personnages et aux objets (dans toutes les images clés) et aux
 * formes (position, taille, épaisseur). Même Projet sans transformation.
 */
export function applyStageTransform(project: Project, transform: StageTransform): Project {
  if (isIdentity(transform)) return project;
  const { scale } = transform;
  const characters = project.characters.map(
    (c): Character => ({ ...c, appearance: { ...c.appearance, scale: scaleOf(c.appearance.scale * scale) } }),
  );
  const keyframes = project.keyframes.map((keyframe) => transformFramePoses(transform, keyframe));
  const shapes = project.environment.shapes.map(
    (shape): Shape => ({
      ...shape,
      ...transformPoint(transform, shape),
      width: shape.width * scale,
      height: shape.height * scale,
      strokeWidth: clamp(shape.strokeWidth * scale, LIMITS.strokeWidth.min, LIMITS.strokeWidth.max),
    }),
  );
  return { ...project, characters, keyframes, environment: { ...project.environment, shapes } };
}

/** Rectangle du contenu (personnages et objets visibles dans toutes les images clés, formes) ; `null` si vide. */
export function contentBounds(project: Project): Bounds | null {
  const boxes: Bounds[] = [];
  for (const character of project.characters) {
    if (!character.visible) continue;
    for (const keyframe of project.keyframes) {
      const pose = keyframe.poses[character.id];
      if (pose) boxes.push(characterBounds(character, pose, STROKE_WIDTH));
    }
  }
  for (const object of project.objects) {
    if (!object.visible) continue;
    for (const keyframe of project.keyframes) {
      const pose = keyframe.objects[object.id];
      if (pose) boxes.push(objectBounds(object, pose));
    }
  }
  for (const shape of project.environment.shapes) {
    const points = shapeOutline(shape);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    boxes.push({ minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) });
  }
  if (boxes.length === 0) return null;
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
}

/** « Recentrer le contenu » : le déplace (sans le redimensionner) pour que son centre soit celui de la scène. */
export function recenterTransform(project: Project): StageTransform {
  const bounds = contentBounds(project);
  if (!bounds) return IDENTITY_TRANSFORM;
  return { scale: 1, offset: { x: round(-(bounds.minX + bounds.maxX) / 2), y: round(-(bounds.minY + bounds.maxY) / 2) } };
}

function scaleOf(value: number): number {
  const { min, max } = LIMITS.characterScaleRange;
  return clamp(Math.round(value * 1000) / 1000, min, max);
}

/** Arrondi qui efface les erreurs de calcul flottant (1,0000000002 → 1). */
function round(value: number): number {
  const rounded = Math.round(value * 1e9) / 1e9;
  return Object.is(rounded, -0) ? 0 : rounded;
}
