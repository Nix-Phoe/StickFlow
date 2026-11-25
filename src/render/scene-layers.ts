// Ce que la scène dessine pour une frame, couche par couche, dans l'ordre :
// calque de dessin → formes → pelure d'oignon → contour des parties choisies → personnages
// → cadres de sélection → poignées. Le contexte inactif est atténué ; le rendu final
// (lecture, export) ne montre aucune aide d'édition. Pur.

import type { Session } from '../core/session';
import type { Character, EditorMode, FramePose, Project, Shape } from '../core/types';
import { characterBounds, posedCharacter, type Bounds } from '../model/character';
import type { SequenceFrame } from '../model/sequence';
import { shapeHandles, shapeOutline } from '../model/shape';
import { parseHexColor, type Rgba } from './color';
import {
  buildCapsules,
  buildHandles,
  DEFAULT_HANDLE_STYLE,
  DEFAULT_STICKMAN_STYLE,
  type Capsule,
  type ColoredCapsule,
  type ShapeInstance,
  type StickmanStyle,
} from './scene';

/** Opacité du contexte inactif (décor en mode Personnages, personnages en mode Environnement). */
export const DIMMED_OPACITY = 0.4;
const ONION_SKIN_OPACITY = 0.22;
const HALO_OPACITY = 0.25;
const JOINT_OPACITY = 0.85;
const FRAME_OPACITY = 0.55;
/** Épaisseur du contour d'accent d'une partie sélectionnée, et des cadres de sélection. */
const HIGHLIGHT_WIDTH = 3;
const FRAME_LINE_RADIUS = 0.75;
const FRAME_PADDING = 8;
const SHAPE_HANDLE_RADIUS = 5;

export type CapsuleRole = 'onion' | 'highlight' | 'characters' | 'frame' | 'handles';

export type SceneLayer =
  | { kind: 'drawing'; opacity: number }
  | { kind: 'shapes'; shapes: ShapeInstance[] }
  | { kind: 'capsules'; role: CapsuleRole; capsules: ColoredCapsule[] };

export interface SceneLayersInput {
  project: Project;
  frame: SequenceFrame | null;
  /** Frame précédente à montrer en pelure d'oignon. */
  onion: SequenceFrame | null;
  /** Contexte d'édition ; `null` = rendu final : rien d'atténué, aucune aide d'édition. */
  mode: EditorMode | null;
  selection: Pick<Session, 'selectedCharacterId' | 'selectedNodeId' | 'selectedParts' | 'selectedShapeId'>;
  palette: { stickman: Rgba; accent: Rgba };
  /** Épaisseur des membres (les vignettes les épaississent pour rester lisibles). */
  style?: StickmanStyle;
  /**
   * Facteur des aides d'édition (poignées, cadres, contours) : 1 en « Ajuster à l'écran », plus petit
   * quand la vue est zoomée, pour qu'elles gardent leur taille à l'écran (v2.3).
   */
  helperScale?: number;
}

export function buildSceneLayers({
  project,
  frame,
  onion,
  mode,
  selection,
  palette,
  style = DEFAULT_STICKMAN_STYLE,
  helperScale = 1,
}: SceneLayersInput): SceneLayer[] {
  const k = helperScale;
  const decorOpacity = mode === 'characters' ? DIMMED_OPACITY : 1;
  const characterOpacity = mode === 'environment' ? DIMMED_OPACITY : 1;
  const visible = project.characters.filter((c) => c.visible);
  const posesIn = (f: SequenceFrame | null) =>
    visible.flatMap((character) => {
      const pose = f?.poses[character.id];
      return pose ? [{ character, pose }] : [];
    });

  const layers: SceneLayer[] = [
    { kind: 'drawing', opacity: decorOpacity },
    { kind: 'shapes', shapes: project.environment.shapes.map((s) => shapeInstance(s, decorOpacity)) },
    {
      kind: 'capsules',
      role: 'onion',
      capsules: posesIn(onion).flatMap(({ character, pose }) =>
        characterCapsules(character, pose, style, () => withOpacity(palette.stickman, ONION_SKIN_OPACITY * characterOpacity), 0),
      ),
    },
  ];
  const characters: SceneLayer = {
    kind: 'capsules',
    role: 'characters',
    capsules: posesIn(frame).flatMap(({ character, pose }) =>
      characterCapsules(character, pose, style, (nodeId) => withOpacity(partRgba(character, nodeId, palette.stickman), characterOpacity), characterOpacity),
    ),
  };
  if (mode === null) return [...layers, characters];

  const highlight: ColoredCapsule[] = [];
  const frames: ColoredCapsule[] = [];
  const handles: ColoredCapsule[] = [];
  const accent = palette.accent;

  const selected = posesIn(frame).find(({ character }) => character.id === selection.selectedCharacterId && !character.locked);
  if (mode === 'characters' && selected) {
    const { character, pose } = selected;
    const posed = posedCharacter(character, pose);
    const scale = character.appearance.scale;
    for (const capsule of buildCapsules(character.skeleton, posed, style, scale)) {
      if (selection.selectedParts.includes(capsule.nodeId)) {
        highlight.push({ ...capsule, radius: capsule.radius + HIGHLIGHT_WIDTH * k, color: accent });
      }
    }
    const markers = buildHandles(character.skeleton, posed, selection.selectedNodeId, scaledHandleStyle(k));
    highlight.push(...colored(markers.halo, withOpacity(accent, HALO_OPACITY)));
    handles.push(
      ...colored(markers.joints, withOpacity(accent, JOINT_OPACITY)),
      ...colored(markers.root, accent),
      ...colored(markers.selected, accent),
    );
    frames.push(...boxLines(padded(characterBounds(character, pose, style.strokeWidth), FRAME_PADDING * k), withOpacity(accent, FRAME_OPACITY), k));
  }

  const shape = project.environment.shapes.find((s) => s.id === selection.selectedShapeId);
  if (mode === 'environment' && shape) {
    const color = withOpacity(accent, FRAME_OPACITY);
    const outline = shape.kind === 'line' ? [] : shapeOutline(shape);
    frames.push(...outline.map((a, i) => line(a, outline[(i + 1) % outline.length] ?? a, color, k)));
    const points = shapeHandles(shape, k);
    const rotate = points.find((p) => p.handle === 'rotate');
    if (rotate) frames.push(line({ x: shape.x, y: shape.y }, rotate.position, color, k));
    frames.push(...points.map(({ position }) => ({ a: position, b: position, radius: SHAPE_HANDLE_RADIUS * k, color: accent })));
  }

  return [
    ...layers,
    { kind: 'capsules', role: 'highlight', capsules: highlight },
    characters,
    { kind: 'capsules', role: 'frame', capsules: frames },
    { kind: 'capsules', role: 'handles', capsules: handles },
  ];
}

// ---------- Aides ----------

/**
 * Capsules d'un personnage : chaque partie de sa couleur, suivie de ses zones de couleur, découpées
 * le long de la partie (pour la tête : du cou au sommet) ; `bandOpacity` 0 = sans zones (pelure d'oignon).
 */
function characterCapsules(
  character: Character,
  pose: FramePose,
  style: StickmanStyle,
  colorOf: (nodeId: string) => Rgba,
  bandOpacity: number,
): ColoredCapsule[] {
  const posed = posedCharacter(character, pose);
  const axes = new Map(posed.map((p) => [p.id, p]));
  const capsules = buildCapsules(character.skeleton, posed, style, character.appearance.scale);
  return capsules.flatMap(({ nodeId, ...capsule }) => {
    const axis = axes.get(nodeId);
    const bands = bandOpacity > 0 && axis ? (character.appearance.segmentBands[nodeId] ?? []) : [];
    return [
      { ...capsule, color: colorOf(nodeId) },
      ...bands.map(({ from, to, color }) => ({
        ...capsule,
        color: withOpacity(parseHexColor(color), bandOpacity),
        clip: { start: axis?.start ?? capsule.a, end: axis?.end ?? capsule.b, from, to },
      })),
    ];
  });
}

function partRgba(character: Character, nodeId: string, fallback: Rgba): Rgba {
  const hex = character.appearance.segmentColors[nodeId] ?? character.appearance.defaultColor;
  return hex ? parseHexColor(hex) : fallback;
}

function shapeInstance(shape: Shape, opacity: number): ShapeInstance {
  const alpha = shape.opacity * opacity;
  return {
    kind: shape.kind,
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
    rotation: shape.rotation,
    strokeWidth: shape.strokeWidth,
    fill: shape.fill === null || shape.kind === 'line' ? null : withOpacity(parseHexColor(shape.fill), alpha),
    stroke: withOpacity(parseHexColor(shape.stroke), alpha),
  };
}

function colored(capsules: readonly Capsule[], color: Rgba): ColoredCapsule[] {
  return capsules.map((c) => ({ ...c, color }));
}

function line(a: { x: number; y: number }, b: { x: number; y: number }, color: Rgba, k = 1): ColoredCapsule {
  return { a, b, radius: FRAME_LINE_RADIUS * k, color };
}

function padded(b: Bounds, padding: number): Bounds {
  return { minX: b.minX - padding, minY: b.minY - padding, maxX: b.maxX + padding, maxY: b.maxY + padding };
}

/** Poignées des nœuds à la taille voulue à l'écran. */
function scaledHandleStyle(k: number): typeof DEFAULT_HANDLE_STYLE {
  if (k === 1) return DEFAULT_HANDLE_STYLE;
  const { jointRadius, rootRadius, selectedRadius, haloRadius } = DEFAULT_HANDLE_STYLE;
  return { jointRadius: jointRadius * k, rootRadius: rootRadius * k, selectedRadius: selectedRadius * k, haloRadius: haloRadius * k };
}

function boxLines({ minX, minY, maxX, maxY }: Bounds, color: Rgba, k: number): ColoredCapsule[] {
  const corners = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
  return corners.map((a, i) => line(a, corners[(i + 1) % 4] ?? a, color, k));
}

export function withOpacity([r, g, b, a]: Rgba, opacity: number): Rgba {
  return [r, g, b, a * opacity];
}
