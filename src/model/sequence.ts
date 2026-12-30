// Séquence affichée et jouée : les images clés, entre elles les frames générées par la
// Fluidité, et après la dernière la transition de Répétition vers la première.
// Dérivée, jamais enregistrée (ADR 0002) : les images clés restent intactes.
// Chaque personnage et chaque objet est interpolé indépendamment.
// Pur et mémoïsé : tant que ses entrées ne changent pas, chaque frame garde le même objet.

import type {
  Character,
  FramePose,
  Keyframe,
  LoopSettings,
  ObjectPose,
  Project,
  SceneObject,
  SkeletonNode,
  SmoothingCurve,
  SmoothingSettings,
} from '../core/types';
import { interpolatePose, spanOf, type SegmentTiming } from './interpolation';
import { interpolateObjectPose, REST_OBJECT_POSE } from './scene-object';

interface SequenceFrameBase {
  /** Stable : id de l'image clé, ou « de → vers #rang » pour une frame générée. */
  id: string;
  /** Pose de chaque personnage, indexée par id de personnage. */
  poses: Readonly<Record<string, FramePose>>;
  /** Pose de chaque objet, indexée par id d'objet (v2.4). */
  objects: Readonly<Record<string, ObjectPose>>;
}

export type SequenceFrame =
  | (SequenceFrameBase & { kind: 'keyframe' })
  | (SequenceFrameBase & {
      kind: 'generated';
      /** Images clés qui encadrent la frame, et son rang entre elles (à partir de 1). */
      from: string;
      to: string;
      step: number;
      /** Place (0 à 1) entre les deux images clés ordinaires qui l'entourent ; voir `Keyframe.at`. */
      at: number;
    });

/**
 * Ce dont dépend l'interpolation : les personnages et leurs squelettes (pas leur apparence,
 * pour qu'un changement de couleur ou de nom ne recalcule rien), puis les objets (sans squelette).
 */
type Rig = ReadonlyArray<readonly [id: string, skeleton: readonly SkeletonNode[] | null]>;

const rigOf = (characters: readonly Character[], objects: readonly SceneObject[]): Rig => [
  ...characters.map((c) => [c.id, c.skeleton] as const),
  ...objects.map((o) => [o.id, null] as const),
];

function sameRig(a: Rig, b: Rig): boolean {
  return a.length === b.length && a.every(([id, skeleton], i) => b[i]?.[0] === id && b[i]?.[1] === skeleton);
}

/** Images clés autour d'un segment interpolé `from` → `to`. */
interface SegmentNeighbours {
  before: Keyframe;
  from: Keyframe;
  to: Keyframe;
  after: Keyframe;
}

/** Frames à générer après une image clé, et sa place dans son intervalle (en frames, sur `slots + 1`). */
interface Gap {
  count: number;
  slot: number;
  slots: number;
}

/**
 * Répartit les frames générées. Un intervalle va d'une image clé ordinaire à la suivante et compte
 * toujours `intensity` frames, frames retouchées comprises (davantage s'il y a plus de retouches).
 * Sans suite (fin d'une animation sans Répétition), il ne reste que les retouches.
 */
function gapsOf(keyframes: readonly Keyframe[], between: number, transition: number | null): Gap[] {
  const gaps: Gap[] = [];
  for (let start = 0; start < keyframes.length; ) {
    let end = start + 1;
    while (keyframes[end]?.at !== undefined) end += 1;
    const touched = keyframes.slice(start + 1, end);
    const isLast = end === keyframes.length;
    const slots = Math.max(isLast ? (transition ?? 0) : between, touched.length);
    let previous = 0;
    touched.forEach(({ at = 0 }, i) => {
      // Chaque retouche garde une place à elle, en laissant la leur aux suivantes.
      const slot = Math.min(Math.max(Math.round(at * (slots + 1)), previous + 1), slots - (touched.length - 1 - i));
      gaps.push({ count: slot - previous - 1, slot: previous, slots });
      previous = slot;
    });
    gaps.push({ count: isLast && transition === null ? 0 : slots - previous, slot: previous, slots });
    start = end;
  }
  return gaps;
}

let last: {
  keyframes: readonly Keyframe[];
  rig: Rig;
  smoothing: SmoothingSettings;
  loop: LoopSettings;
  sequence: readonly SequenceFrame[];
} | null = null;

/**
 * Calcule la séquence d'un Projet. Même tableau tant que images clés, personnages (et leurs
 * squelettes), Fluidité et Répétition sont inchangés.
 */
export function deriveSequence(project: Project): readonly SequenceFrame[] {
  const { keyframes } = project;
  const { smoothing, loop } = project.ai;
  const rig = rigOf(project.characters, project.objects);
  if (last && last.keyframes === keyframes && sameRig(last.rig, rig) && last.smoothing === smoothing && last.loop === loop) {
    return last.sequence;
  }

  // Avec la Répétition, l'animation est une boucle : la première image clé suit la dernière.
  const cyclic = loop.enabled && keyframes.length > 1;
  const neighbour = (index: number): Keyframe => {
    const wrapped = cyclic
      ? (index + keyframes.length) % keyframes.length
      : Math.min(Math.max(index, 0), keyframes.length - 1);
    const keyframe = keyframes[wrapped];
    if (!keyframe) throw new Error('Séquence sans image clé');
    return keyframe;
  };
  const neighboursOf = (i: number): SegmentNeighbours => ({
    before: neighbour(i - 1),
    from: neighbour(i),
    to: neighbour(i + 1),
    after: neighbour(i + 2),
  });

  // La transition suit la courbe de la Fluidité, ou une courbe douce si la Fluidité est coupée.
  const curve = smoothing.enabled ? smoothing.curve : 'smooth';
  const gaps = gapsOf(keyframes, smoothing.enabled ? smoothing.intensity : 0, cyclic ? loop.transitionFrames : null);
  const spans = gaps.map(({ slot, slots, count }) => spanOf(slot / (slots + 1), (slot + count + 1) / (slots + 1), curve));
  const lengthAt = (i: number, fallback: number): number =>
    (cyclic ? spans[(i + spans.length) % spans.length] : i < spans.length - 1 ? spans[i] : undefined)?.length ?? fallback;

  const sequence: SequenceFrame[] = [];
  keyframes.forEach((keyframe, i) => {
    sequence.push(keyframeFrame(keyframe));
    const gap = gaps[i];
    const span = spans[i];
    if (!gap || !span || gap.count === 0) return;
    const timing: SegmentTiming = { ...span, before: lengthAt(i - 1, span.length), after: lengthAt(i + 1, span.length) };
    sequence.push(...segment(neighboursOf(i), gap.count, curve, rig, timing));
  });

  last = { keyframes, rig, smoothing, loop, sequence };
  return sequence;
}

// ---------- Mémoïsation par image clé et par segment ----------

const keyframeFrames = new WeakMap<Keyframe, SequenceFrame>();

function keyframeFrame(keyframe: Keyframe): SequenceFrame {
  let frame = keyframeFrames.get(keyframe);
  if (!frame) {
    frame = { kind: 'keyframe', id: keyframe.id, poses: keyframe.poses, objects: keyframe.objects };
    keyframeFrames.set(keyframe, frame);
  }
  return frame;
}

interface Segment {
  neighbours: SegmentNeighbours;
  count: number;
  curve: SmoothingCurve;
  rig: Rig;
  timing: SegmentTiming;
  frames: SequenceFrame[];
}

/** Frames générées par segment, indexées par leur image clé de départ. */
const segments = new WeakMap<Keyframe, Segment>();

function isReusable(
  cached: Segment | undefined,
  n: SegmentNeighbours,
  count: number,
  curve: SmoothingCurve,
  rig: Rig,
  timing: SegmentTiming,
): cached is Segment {
  if (!cached || cached.count !== count || cached.curve !== curve || !sameRig(cached.rig, rig)) return false;
  if (cached.timing.start !== timing.start || cached.timing.end !== timing.end) return false;
  if (curve !== 'linear' && (cached.timing.before !== timing.before || cached.timing.after !== timing.after)) return false;
  if (cached.neighbours.to !== n.to) return false;
  // En linéaire, seules les deux images clés du segment comptent ; la spline regarde aussi leurs voisines.
  return curve === 'linear' || (cached.neighbours.before === n.before && cached.neighbours.after === n.after);
}

const REST: FramePose = { pose: {}, rootPosition: { x: 0, y: 0 } };

function segment(neighbours: SegmentNeighbours, count: number, curve: SmoothingCurve, rig: Rig, timing: SegmentTiming): SequenceFrame[] {
  const { before, from, to, after } = neighbours;
  const cached = segments.get(from);
  if (isReusable(cached, neighbours, count, curve, rig, timing)) return cached.frames;

  const frames: SequenceFrame[] = [];
  for (let step = 1; step <= count; step += 1) {
    const t = step / (count + 1);
    const poses: Record<string, FramePose> = {};
    const objects: Record<string, ObjectPose> = {};
    for (const [id, skeleton] of rig) {
      if (!skeleton) {
        const at = (keyframe: Keyframe): ObjectPose => keyframe.objects[id] ?? REST_OBJECT_POSE;
        objects[id] = interpolateObjectPose({ before: at(before), from: at(from), to: at(to), after: at(after) }, t, curve, timing);
        continue;
      }
      // Un personnage sans pose dans une image clé (projet en cours de réparation) part du repos.
      const at = (keyframe: Keyframe): FramePose => keyframe.poses[id] ?? REST;
      poses[id] = interpolatePose({ before: at(before), from: at(from), to: at(to), after: at(after) }, t, curve, skeleton, timing);
    }
    const place = timing.start + (timing.end - timing.start) * t;
    frames.push({ kind: 'generated', id: `${from.id}→${to.id}#${step}`, from: from.id, to: to.id, step, at: place, poses, objects });
  }
  segments.set(from, { neighbours, count, curve, rig, timing, frames });
  return frames;
}
