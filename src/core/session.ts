// Session : l'état de travail du moment, ni sauvegardé ni annulable (voir GLOSSARY.md).

import { normalizeHex } from '../model/color';
import {
  clamp,
  type AssetErrorCode,
  type AssetSummary,
  type EditorMode,
  type ExportFormat,
  type FramePose,
  type ObjectPose,
  type ProjectSummary,
  type Notice,
  type PlaybackSpeed,
  type Project,
  type StockPhoto,
  type ToolId,
  type ToolSettings,
  type ViewState,
  FIT_VIEW,
} from './types';

/** Réglages de la fenêtre « Coloration partielle ». */
export interface PartialPaintSettings {
  open: boolean;
  /** Une zone posée sur un bras ou une jambe l'est aussi sur l'autre. */
  symmetric: boolean;
  /** Couleur des nouvelles zones et des tenues toutes faites. */
  color: string;
}

export const DEFAULT_PARTIAL_PAINT: PartialPaintSettings = { open: false, symmetric: true, color: '#9b1b30' };

/** Onglets de la sous-page « Arrière-plan » (v2.1). */
export const BACKGROUND_TABS = ['color', 'builtin', 'device', 'internet'] as const;
export type BackgroundTab = (typeof BACKGROUND_TABS)[number];

/** Onglets de la sous-page « Ajouter un objet » (v2.4). */
export const OBJECT_TABS = ['weapons', 'sport', 'accessories', 'images'] as const;
export type ObjectTab = (typeof OBJECT_TABS)[number];

/** Poses copiées d'une frame : personnages et objets. */
export interface CopiedPoses {
  poses: Readonly<Record<string, FramePose>>;
  objects: Readonly<Record<string, ObjectPose>>;
}

/** Import d'une image en cours, ou son erreur (annoncée aux lecteurs d'écran). */
export interface AssetImportState {
  status: 'idle' | 'busy' | 'error';
  error: AssetErrorCode | null;
  /** Image d'objet ajoutée malgré un défaut : aucun pixel transparent (v2.4). */
  warning?: 'opaque';
}

/** Recherche dans la banque d'images (onglet Internet). */
export interface StockState {
  query: string;
  photos: StockPhoto[];
  /** Dernière page chargée (défilement infini). */
  page: number;
  hasMore: boolean;
  status: 'idle' | 'loading' | 'done' | 'error';
  error: AssetErrorCode | null;
}

export const EMPTY_STOCK: StockState = { query: '', photos: [], page: 0, hasMore: false, status: 'idle', error: null };

export interface Session {
  /** Frame active de la séquence, désignée par son id (stable) ; `null` avant la première. */
  activeFrameId: string | null;
  /** Personnage sélectionné (liste de l'onglet Personnages et scène). */
  selectedCharacterId: string | null;
  /** Nœud du personnage sélectionné (poignée mise en évidence, rotation au clavier). */
  selectedNodeId: string | null;
  /** Parties du personnage sélectionné, colorées par l'inspecteur ; vide = personnage entier. */
  selectedParts: readonly string[];
  selectedShapeId: string | null;
  /** Objet sélectionné (v2.4) ; jamais en même temps qu'un personnage. */
  selectedObjectId: string | null;
  isPlaying: boolean;
  playbackSpeed: PlaybackSpeed;
  /** Contexte d'édition de la scène, choisi par l'onglet du panneau flottant (mémorisé). */
  editorMode: EditorMode;
  /** Panneau flottant « Personnages & Environnement » ouvert. */
  panelOpen: boolean;
  partialPaint: PartialPaintSettings;
  /** Outil de l'environnement. */
  tool: ToolId;
  toolSettings: ToolSettings;
  /** Pipette de secours : le prochain appui sur la scène lit la couleur d'un pixel. */
  eyedropper: boolean;
  exportFormat: ExportFormat;
  /** Tiroir du panneau gauche ouvert (petits écrans uniquement). */
  drawerOpen: boolean;
  /** Pelure d'oignon : frame précédente affichée en transparence. */
  onionSkin: boolean;
  /** Poses copiées (personnages et objets), prêtes à être collées sur une autre frame. */
  clipboard: CopiedPoses | null;
  /** Id du projet enregistré en cours d'édition ; `null` s'il n'a jamais été enregistré. */
  documentId: string | null;
  /** Projet tel qu'il a été enregistré ou ouvert, pour savoir s'il a changé depuis. */
  savedProject: Project | null;
  /** Liste des projets enregistrés quand le dialogue « Ouvrir » est affiché. */
  library: ProjectSummary[] | null;
  notice: Notice | null;
  /** Avancement de l'export en cours (0 à 1), `null` sans export. */
  exportProgress: number | null;
  /** Sous-page « Arrière-plan » du panneau Environnement (v2.1). */
  backgroundPage: { open: boolean; tab: BackgroundTab };
  /** Sous-page « Ajouter un objet » du panneau Personnages (v2.4). */
  objectPage: { open: boolean; tab: ObjectTab };
  /** Sous-page « Taille de la scène » du panneau Environnement (v2.3). */
  stageSizePage: boolean;
  assetImport: AssetImportState;
  /** Images récemment appliquées (magasin d'assets), les plus récentes d'abord. */
  recentAssets: AssetSummary[];
  /** Images d'objets récentes (v2.4). */
  recentObjectAssets: AssetSummary[];
  stock: StockState;
  /** Vue de l'éditeur (v2.3) : zoom et position ; jamais enregistrée, « Ajuster » à l'ouverture. */
  view: ViewState;
  viewOptions: ViewOptions;
}

/** Options de la vue (v2.3). */
export interface ViewOptions {
  /** Outil Main : un glisser sur la scène déplace la vue au lieu d'éditer. */
  hand: boolean;
  /** Pendant la lecture, la scène est montrée en « Ajuster à l'écran » (la vue est retrouvée ensuite). */
  fitDuringPlayback: boolean;
}

export const DEFAULT_TOOL_SETTINGS: ToolSettings = { color: '#1c1c1e', strokeWidth: 4, opacity: 1, filled: false };

export function createSession(): Session {
  return {
    activeFrameId: null,
    selectedCharacterId: null,
    selectedNodeId: null,
    selectedParts: [],
    selectedShapeId: null,
    selectedObjectId: null,
    isPlaying: false,
    playbackSpeed: 1,
    editorMode: 'characters',
    panelOpen: false,
    partialPaint: DEFAULT_PARTIAL_PAINT,
    tool: 'select',
    toolSettings: DEFAULT_TOOL_SETTINGS,
    eyedropper: false,
    exportFormat: 'gif',
    drawerOpen: false,
    onionSkin: true,
    clipboard: null,
    documentId: null,
    savedProject: null,
    library: null,
    notice: null,
    exportProgress: null,
    backgroundPage: { open: false, tab: 'color' },
    objectPage: { open: false, tab: 'weapons' },
    stageSizePage: false,
    assetImport: { status: 'idle', error: null },
    recentAssets: [],
    recentObjectAssets: [],
    stock: EMPTY_STOCK,
    view: FIT_VIEW,
    viewOptions: { hand: false, fitDuringPlayback: false },
  };
}

/**
 * Recale la Session quand le Projet ou la séquence change (`previous` → `next`) : si la frame
 * active a disparu, on garde sa place dans la séquence ; une sélection (personnage verrouillé,
 * masqué ou supprimé, nœud, partie, forme ou objet disparus) est effacée. Même objet si rien ne change.
 */
export function fitSessionToSequence(
  session: Session,
  previous: readonly { id: string }[],
  next: readonly { id: string }[],
  project: Project,
): Session {
  let { activeFrameId } = session;
  if (!next.some((frame) => frame.id === activeFrameId)) {
    const place = previous.findIndex((frame) => frame.id === activeFrameId);
    activeFrameId = next[clamp(place === -1 ? 0 : place, 0, next.length - 1)]?.id ?? null;
  }

  const character = project.characters.find((c) => c.id === session.selectedCharacterId && c.visible && !c.locked);
  const inSkeleton = (id: string): boolean => character?.skeleton.some((n) => n.id === id) ?? false;
  const selectedCharacterId = character?.id ?? null;
  const selectedNodeId = session.selectedNodeId !== null && inSkeleton(session.selectedNodeId) ? session.selectedNodeId : null;
  const parts = session.selectedParts.filter(inSkeleton);
  const selectedParts = parts.length === session.selectedParts.length ? session.selectedParts : parts;
  const selectedShapeId =
    session.selectedShapeId !== null && project.environment.shapes.some((s) => s.id === session.selectedShapeId)
      ? session.selectedShapeId
      : null;
  const selectedObjectId = project.objects.find((o) => o.id === session.selectedObjectId && o.visible && !o.locked)?.id ?? null;

  return activeFrameId === session.activeFrameId &&
    selectedObjectId === session.selectedObjectId &&
    selectedCharacterId === session.selectedCharacterId &&
    selectedNodeId === session.selectedNodeId &&
    selectedParts === session.selectedParts &&
    selectedShapeId === session.selectedShapeId
    ? session
    : { ...session, activeFrameId, selectedCharacterId, selectedNodeId, selectedParts, selectedShapeId, selectedObjectId };
}

/**
 * Sélectionne un personnage (`nodeId` à `null`) ou une de ses parties. Avec `additive` (Maj),
 * la partie s'ajoute à celles du même personnage, ou s'en retire si elle y était déjà.
 */
export function selectPart(session: Session, characterId: string, nodeId: string | null, additive: boolean): Session {
  const base = { ...session, selectedCharacterId: characterId, selectedShapeId: null, selectedObjectId: null };
  if (nodeId === null) return { ...base, selectedNodeId: null, selectedParts: [] };
  if (!additive || session.selectedCharacterId !== characterId) {
    return { ...base, selectedNodeId: nodeId, selectedParts: [nodeId] };
  }
  if (session.selectedParts.includes(nodeId)) {
    const selectedParts = session.selectedParts.filter((id) => id !== nodeId);
    return { ...base, selectedParts, selectedNodeId: selectedParts.at(-1) ?? null };
  }
  return { ...base, selectedNodeId: nodeId, selectedParts: [...session.selectedParts, nodeId] };
}

/** Plus rien de sélectionné (clic dans le vide). */
export function clearSelection(session: Session): Session {
  return { ...session, selectedCharacterId: null, selectedNodeId: null, selectedParts: [], selectedShapeId: null, selectedObjectId: null };
}

/** Met à jour les réglages de la coloration partielle ; une couleur invalide est ignorée. */
export function withPartialPaint(session: Session, changes: Partial<PartialPaintSettings>): Session {
  const color = changes.color === undefined ? session.partialPaint.color : (normalizeHex(changes.color) ?? session.partialPaint.color);
  return { ...session, partialPaint: { ...session.partialPaint, ...changes, color } };
}
