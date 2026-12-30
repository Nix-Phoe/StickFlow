// Objets animables (v2.4, ADR 0008) : géométrie, interpolation, saisie et poignées. Pur, en unités
// du monde (y vers le haut). La boîte d'un objet est celle d'une forme : mêmes poignées, même rotation.

import { BUILTIN_OBJECT_IDS, clamp, LIMITS, type ObjectPose, type ObjectSource, type Project, type SceneObject, type SmoothingCurve, type Vec2 } from '../core/types';
import { normalizeAngle } from './angle';
import { BUILTIN_OBJECTS } from './builtin-objects';
import type { Bounds } from './character';
import { mixAngles, mixer, type SegmentTiming } from './interpolation';
import { CORNERS, rotateShape, shapeOutline, toLocal, toWorld, type ShapeGeometry, type ShapeHandle } from './shape';

/** Plus long côté d'une image importée à 100 %, en unités du monde. */
export const IMAGE_BASE_SIDE = 120;

export const REST_OBJECT_POSE: ObjectPose = { position: { x: 0, y: 0 }, rotation: 0, scale: 1, flipped: false };

export const newObjectPose = (position: Vec2 = REST_OBJECT_POSE.position): ObjectPose => ({ ...REST_OBJECT_POSE, position });

/** Taille d'un objet à 100 %. */
export function baseSize(source: ObjectSource): { width: number; height: number } {
  if (source.type === 'builtin') {
    const { width, height } = BUILTIN_OBJECTS[source.id];
    return { width, height };
  }
  const k = IMAGE_BASE_SIDE / Math.max(source.width, source.height);
  return { width: source.width * k, height: source.height * k };
}

/** Boîte tournée de l'objet posé. */
export function objectGeometry({ source }: Pick<SceneObject, 'source'>, { position, rotation, scale }: ObjectPose): ShapeGeometry {
  const { width, height } = baseSize(source);
  return { x: position.x, y: position.y, width: width * scale, height: height * scale, rotation };
}

export function objectBounds(object: SceneObject, pose: ObjectPose): Bounds {
  const corners = shapeOutline(objectGeometry(object, pose));
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

// ---------- Bornes ----------

export function normalizeObjectPose({ position, rotation, scale, flipped }: ObjectPose): ObjectPose {
  const finite = (value: number, fallback = 0): number => (Number.isFinite(value) ? value : fallback);
  const angle = finite(rotation);
  return {
    position: { x: finite(position.x), y: finite(position.y) },
    // Un angle déjà dans ses bornes n'est pas recalculé : il garderait une erreur d'arrondi.
    rotation: angle > -Math.PI && angle <= Math.PI ? angle : normalizeAngle(angle),
    scale: boundedScale(finite(scale, 1)),
    flipped: flipped === true,
  };
}

const boundedScale = (scale: number): number => clamp(scale, LIMITS.objectScale.min, LIMITS.objectScale.max);

export function sameObjectPose(a: ObjectPose, b: ObjectPose | undefined): boolean {
  return (
    b !== undefined &&
    a.position.x === b.position.x &&
    a.position.y === b.position.y &&
    a.rotation === b.rotation &&
    a.scale === b.scale &&
    a.flipped === b.flipped
  );
}

/** Source valide, sans champ inconnu ; `null` si on ne peut pas la montrer. */
export function normalizeObjectSource(source: ObjectSource): ObjectSource | null {
  if (source.type === 'builtin') return BUILTIN_OBJECT_IDS.includes(source.id) ? { type: 'builtin', id: source.id } : null;
  const { assetId, width, height } = source;
  return assetId !== '' && width > 0 && height > 0 && Number.isFinite(width / height) ? { type: 'image', assetId, width, height } : null;
}

/** Objets de derrière d'abord ; l'ordre est gardé dans chaque plan. */
export function sortByPlane(objects: readonly SceneObject[]): SceneObject[] {
  return [...objects.filter((o) => o.plane === 'back'), ...objects.filter((o) => o.plane === 'front')];
}

/** Images du magasin d'assets montrées par les objets du projet. */
export function objectAssetIds(project: Pick<Project, 'objects'>): string[] {
  return [...new Set(project.objects.flatMap(({ source }) => (source.type === 'image' ? [source.assetId] : [])))];
}

// ---------- Interpolation ----------

export interface ObjectPoseNeighbours {
  before: ObjectPose;
  from: ObjectPose;
  to: ObjectPose;
  after: ObjectPose;
}

/**
 * Pose à la fraction `t` du segment, comme celle d'un personnage (angle par le plus court chemin).
 * Le retournement ne s'interpole pas : il garde celui de l'image clé qui précède.
 */
export function interpolateObjectPose(
  { before, from, to, after }: ObjectPoseNeighbours,
  t: number,
  curve: SmoothingCurve,
  timing?: SegmentTiming,
): ObjectPose {
  const mix = mixer(t, curve, timing);
  const value = (read: (pose: ObjectPose) => number): number => mix(read(before), read(from), read(to), read(after));
  return {
    position: { x: value((p) => p.position.x), y: value((p) => p.position.y) },
    rotation: mixAngles(mix, before.rotation, from.rotation, to.rotation, after.rotation),
    // Une spline peut dépasser ses points : la taille reste dans ses bornes.
    scale: boundedScale(value((p) => p.scale)),
    flipped: from.flipped,
  };
}

/** Image miroir, telle qu'on la voit : l'angle change de sens avec le dessin. */
export function flipPose(pose: ObjectPose): ObjectPose {
  return { ...pose, flipped: !pose.flipped, rotation: pose.rotation === 0 ? 0 : -pose.rotation };
}

// ---------- Saisie ----------

/** L'objet est-il sous `point`, à `tolerance` près ? Zones du dessin, ou boîte d'une image importée. */
export function hitObject(object: SceneObject, pose: ObjectPose, point: Vec2, tolerance: number): boolean {
  const geometry = objectGeometry(object, pose);
  const local = toLocal(geometry, point);
  const { source } = object;
  if (source.type === 'image') {
    return Math.abs(local.x) <= geometry.width / 2 + tolerance && Math.abs(local.y) <= geometry.height / 2 + tolerance;
  }
  // Repère du dessin : à 100 %, non retourné, y vers le bas.
  const p = { x: (pose.flipped ? -local.x : local.x) / pose.scale, y: -local.y / pose.scale };
  return BUILTIN_OBJECTS[source.id].zones.some(({ a, b, radius }) => distanceToSegment(p, a, b) <= radius + tolerance / pose.scale);
}

function distanceToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / (abx * abx + aby * aby || 1), 0, 1);
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
}

/** Objet visible et déverrouillé le plus au-dessus sous `point`. */
export function pickObject(objects: readonly SceneObject[], poses: Readonly<Record<string, ObjectPose>>, point: Vec2, tolerance: number): string | null {
  const hit = objects.toReversed().find((object) => {
    const pose = poses[object.id];
    return object.visible && !object.locked && pose && hitObject(object, pose, point, tolerance);
  });
  return hit?.id ?? null;
}

// ---------- Poignées ----------

/** Tire un coin jusqu'à `point` : le coin opposé reste en place et les proportions sont gardées. */
export function resizeObjectPose(object: SceneObject, pose: ObjectPose, handle: ShapeHandle, point: Vec2): Partial<ObjectPose> {
  const corner = CORNERS.find(([name]) => name === handle);
  if (!corner) return {};
  const [, sx, sy] = corner;
  const box = objectGeometry(object, pose);
  const anchor = { x: (-sx * box.width) / 2, y: (-sy * box.height) / 2 };
  const local = toLocal(box, point);
  // Projection du pointeur sur la diagonale : la taille suit le geste sans à-coup.
  const along = ((local.x - anchor.x) * sx * box.width + (local.y - anchor.y) * sy * box.height) / (box.width ** 2 + box.height ** 2);
  const scale = boundedScale(pose.scale * Math.max(0, along));
  const k = scale / pose.scale;
  return { scale, position: toWorld(box, { x: anchor.x * (1 - k), y: anchor.y * (1 - k) }) };
}

/** Oriente la poignée de rotation (au-dessus de l'objet) vers `point` ; Maj : par pas de 15°. */
export function rotateObjectPose(pose: ObjectPose, point: Vec2, constrain: boolean): Pick<ObjectPose, 'rotation'> {
  return { rotation: rotateShape({ ...pose.position, width: 0, height: 0, rotation: pose.rotation }, point, constrain) };
}
