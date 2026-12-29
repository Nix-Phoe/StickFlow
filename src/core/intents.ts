// Aiguillage sans règle : chaque événement de l'interface devient soit un changement nommé
// du Projet (avec l'heure, pour regrouper les gestes), soit une mise à jour de la Session.
// Les règles vivent dans le module Projet, dans la séquence dérivée et dans session.ts.

import { aiGroupOf, isGroupCollapsed, splitGroupState, withAllGroups, withGroupState } from '../model/ai-groups';
import { applyChange, recordRecentColor, redo, undo, updateUi, type ProjectChange, type ProjectHistory } from '../model/project';
import { flipPose } from '../model/scene-object';
import { deriveSequence, type SequenceFrame } from '../model/sequence';
import type { AppEventBus } from './events';
import { createId } from './id';
import { activeFrame, sequenceOf } from './selectors';
import { clearSelection, fitSessionToSequence, selectPart, withPartialPaint, type CopiedPoses, type Session } from './session';
import type { Store } from './store';
import { clamp, type ObjectPose } from './types';

export interface IntentOptions {
  /** Horloge en millisecondes (injectable pour les tests). */
  now?: () => number;
}

export function connectIntents(bus: AppEventBus, store: Store, { now = Date.now }: IntentOptions = {}): () => void {
  /** Remplace l'historique du Projet puis recale la Session sur le nouveau Projet. */
  function setProject(next: ProjectHistory, patch: Partial<Session> = {}): void {
    const { project, session } = store.state;
    if (next === project) return;
    const fitted = fitSessionToSequence(
      { ...session, ...patch },
      deriveSequence(project.present),
      deriveSequence(next.present),
      next.present,
    );
    store.update({ project: next, session: fitted });
  }

  const change = (projectChange: ProjectChange, patch?: Partial<Session>): void =>
    setProject(applyChange(store.state.project, projectChange, now()), patch);

  const setSession = (patch: Partial<Session> | ((session: Session) => Session)): void =>
    store.update((s) => ({ session: typeof patch === 'function' ? patch(s.session) : { ...s.session, ...patch } }));

  const current = (): SequenceFrame | undefined => activeFrame(store.state)?.frame;

  /** Frame de la séquence à une position donnée (ramenée dans la séquence). */
  const frameAt = (index: number): SequenceFrame | undefined => {
    const sequence = sequenceOf(store.state);
    return sequence[clamp(index, 0, sequence.length - 1)];
  };

  /**
   * Donne des poses à une frame. Une image clé est posée directement ; une frame générée
   * devient une nouvelle image clé entre ses voisines (avec les poses de tous les personnages et
   * objets à cet instant), qui devient la frame active. Elle garde sa place parmi les frames
   * générées, dont le nombre total ne change pas ; seul « + » (`add`) en ajoute.
   */
  function poseFrame(frame: SequenceFrame, { poses = {}, objects = {} }: Partial<CopiedPoses>, gesture?: string, add = false): void {
    if (frame.kind === 'keyframe') {
      change({ type: 'poseKeyframe', keyframeId: frame.id, poses: { ...poses }, objects: { ...objects }, gesture });
      return;
    }
    const keyframeId = createId();
    change(
      {
        type: 'insertKeyframe',
        afterKeyframeId: frame.from,
        keyframeId,
        poses: { ...frame.poses, ...poses },
        objects: { ...frame.objects, ...objects },
        ...(add ? {} : { at: frame.at }),
        gesture,
      },
      { activeFrameId: keyframeId },
    );
    // Le groupe d'images IA se scinde : la seconde moitié garde son état replié ou déplié.
    setProject(updateUi(store.state.project, splitGroupState(store.state.project.present.ui, frame.from, keyframeId)));
  }

  /** Change la pose d'un objet dans une frame. */
  function poseObject(frame: SequenceFrame | undefined, objectId: string, next: (pose: ObjectPose) => ObjectPose, gesture?: string): void {
    const pose = frame?.objects[objectId];
    if (frame && pose) poseFrame(frame, { objects: { [objectId]: next(pose) } }, gesture);
  }

  /** Point où apparaît un nouvel élément : le centre de la vue zoomée ou déplacée (v2.3), sinon celui de la scène. */
  function viewCenter(): { x: number; y: number } | undefined {
    const { view } = store.state.session;
    return view.zoom === null ? undefined : view.center;
  }

  const selectObject = (objectId: string | null): Session => ({ ...clearSelection(store.state.session), selectedObjectId: objectId });

  /**
   * Repli des images IA (hors historique). Si la frame active se retrouve dans un groupe replié, elle
   * passe à l'image clé qui le précède, pour rester visible.
   */
  function fold(next: (ui: ProjectHistory['present']['ui']) => ProjectHistory['present']['ui']): void {
    const ui = next(store.state.project.present.ui);
    const active = activeFrame(store.state);
    const group = active ? aiGroupOf(sequenceOf(store.state), active.index) : null;
    const hidden = group !== null && isGroupCollapsed(ui, group.id);
    setProject(updateUi(store.state.project, ui), hidden && group ? { activeFrameId: group.id } : {});
  }

  const unsubscribers = [
    // ---------- Projet ----------
    bus.on('history:undo', () => setProject(undo(store.state.project))),
    bus.on('history:redo', () => setProject(redo(store.state.project))),

    bus.on('project:rename', ({ name }) => change({ type: 'rename', name })),
    bus.on('animation:fps:change', ({ fps }) => change({ type: 'setFps', fps })),
    bus.on('project:format:change', ({ format }) => change({ type: 'setFormat', format })),
    bus.on('ai:smoothing:change', (changes) => change({ type: 'updateSmoothing', changes })),
    bus.on('ai:loop:change', (changes) => change({ type: 'updateLoop', changes })),

    // « + » : copie de la frame active juste après elle (une frame générée devient image clé).
    bus.on('frame:add', () => {
      const frame = current();
      if (!frame) return;
      if (frame.kind === 'generated') return poseFrame(frame, {}, undefined, true);
      const keyframeId = createId();
      change({ type: 'insertKeyframe', afterKeyframeId: frame.id, keyframeId }, { activeFrameId: keyframeId });
    }),
    bus.on('frame:pose:change', ({ frameId, characterId, pose, rootPosition }) => {
      const frame = sequenceOf(store.state).find((f) => f.id === frameId);
      if (frame) poseFrame(frame, { poses: { [characterId]: { pose, rootPosition } } });
    }),
    // Seules les images clés se suppriment : une frame générée découle de ses voisines.
    bus.on('frame:delete', () => {
      const frame = current();
      if (frame?.kind === 'keyframe') change({ type: 'deleteKeyframe', keyframeId: frame.id });
    }),
    bus.on('frame:paste', () => {
      const frame = current();
      const { clipboard } = store.state.session;
      if (frame && clipboard) poseFrame(frame, clipboard);
    }),

    // ---------- Personnages ----------
    bus.on('character:add', ({ name }) => {
      const characterId = createId();
      change({ type: 'addCharacter', characterId, name, near: viewCenter() }, selectPart(store.state.session, characterId, null, false));
    }),
    bus.on('character:duplicate', ({ characterId: sourceId, name }) => {
      const characterId = createId();
      change(
        { type: 'duplicateCharacter', sourceId, characterId, name },
        selectPart(store.state.session, characterId, null, false),
      );
    }),
    bus.on('character:remove', ({ characterId }) => change({ type: 'removeCharacter', characterId })),
    bus.on('character:rename', ({ characterId, name }) => change({ type: 'renameCharacter', characterId, name })),
    bus.on('character:reorder', ({ characterId, direction }) => change({ type: 'moveCharacter', characterId, direction })),
    bus.on('character:visibility', ({ characterId, visible }) =>
      change({ type: 'setCharacterVisibility', characterId, visible }),
    ),
    bus.on('character:lock', ({ characterId, locked }) => change({ type: 'setCharacterLock', characterId, locked })),
    bus.on('appearance:color', ({ characterId, parts, color }) =>
      change({ type: 'setCharacterColor', characterId, parts, color }),
    ),
    bus.on('appearance:scale', ({ characterId, scale }) => change({ type: 'setCharacterScale', characterId, scale })),
    bus.on('appearance:bands', ({ characterId, bands }) => change({ type: 'setPartBands', characterId, bands })),
    bus.on('partialPaint:change', (changes) => setSession((s) => withPartialPaint(s, changes))),
    // Les couleurs récentes ne sont pas une étape d'annulation (voir recordRecentColor).
    bus.on('color:commit', ({ color }) => setProject(recordRecentColor(store.state.project, color))),

    // ---------- Objets (v2.4) ----------
    bus.on('object:add', ({ source, name }) => {
      const objectId = createId();
      change({ type: 'addObject', objectId, name, source, near: viewCenter() }, selectObject(objectId));
    }),
    bus.on('object:duplicate', ({ objectId: sourceId, name }) => {
      const objectId = createId();
      change({ type: 'duplicateObject', sourceId, objectId, name }, selectObject(objectId));
    }),
    bus.on('object:remove', ({ objectId }) => change({ type: 'removeObject', objectId })),
    bus.on('object:rename', ({ objectId, name }) => change({ type: 'renameObject', objectId, name })),
    bus.on('object:reorder', ({ objectId, direction }) => change({ type: 'moveObject', objectId, direction })),
    bus.on('object:visibility', ({ objectId, visible }) => change({ type: 'setObjectVisibility', objectId, visible })),
    bus.on('object:lock', ({ objectId, locked }) => change({ type: 'setObjectLock', objectId, locked })),
    bus.on('object:pose', ({ frameId, objectId, changes, gesture }) =>
      poseObject(sequenceOf(store.state).find((f) => f.id === frameId), objectId, (pose) => ({ ...pose, ...changes }), gesture),
    ),
    // Un jeton neuf : deux retournements rapprochés restent deux étapes d'annulation.
    bus.on('object:flip', ({ objectId }) => poseObject(current(), objectId, flipPose, createId())),

    // ---------- Décor ----------
    bus.on('shape:create', ({ shape, gesture }) =>
      change({ type: 'addShape', shape, gesture }, { ...clearSelection(store.state.session), selectedShapeId: shape.id }),
    ),
    bus.on('shape:update', ({ shapeId, changes, gesture }) => change({ type: 'updateShape', shapeId, changes, gesture })),
    bus.on('shape:remove', ({ shapeId }) => change({ type: 'removeShape', shapeId })),
    bus.on('shape:duplicate', ({ shapeId }) => {
      const source = store.state.project.present.environment.shapes.find((s) => s.id === shapeId);
      if (!source) return;
      const shape = { ...source, id: createId(), x: source.x + DUPLICATE_SHAPE_OFFSET, y: source.y - DUPLICATE_SHAPE_OFFSET };
      change({ type: 'addShape', shape }, { selectedShapeId: shape.id });
    }),
    bus.on('drawing:stroke', ({ tiles }) => change({ type: 'paintDrawing', tiles })),
    // Arrière-plan (v2.1) : changements du Projet, donc annulables.
    bus.on('background:set', ({ background, gesture }) => change({ type: 'setBackground', background, gesture })),
    bus.on('background:update', ({ changes, gesture }) => change({ type: 'updateBackground', changes, gesture })),
    bus.on('background:remove', () => change({ type: 'setBackground', background: null })),
    // Taille de la scène (v2.3) : format, contenu et calque de dessin en une seule étape d'annulation.
    bus.on('stage:transform', ({ format, transform, tiles }) => change({ type: 'transformStage', format, transform, tiles })),

    bus.on('aiGroup:toggle', ({ groupId, collapsed }) => fold((ui) => withGroupState(ui, groupId, collapsed))),
    bus.on('aiGroups:toggleAll', ({ collapsed }) => fold((ui) => withAllGroups(ui, collapsed))),

    // ---------- Session ----------
    bus.on('frame:select', ({ index }) => setSession({ activeFrameId: frameAt(index)?.id ?? null })),
    bus.on('playback:frame', ({ index }) => setSession({ activeFrameId: frameAt(index)?.id ?? null })),
    bus.on('frame:copy', () => {
      const frame = current();
      if (frame) setSession({ clipboard: { poses: frame.poses, objects: frame.objects } });
    }),
    bus.on('animation:onion-skin:change', ({ enabled }) => setSession({ onionSkin: enabled })),
    bus.on('node:select', ({ nodeId }) => setSession({ selectedNodeId: nodeId })),
    bus.on('character:select', ({ characterId }) =>
      setSession((s) => (characterId === null ? clearSelection(s) : selectPart(s, characterId, null, false))),
    ),
    bus.on('segment:select', ({ characterId, nodeId, additive }) =>
      setSession((s) => selectPart(s, characterId, nodeId, additive)),
    ),
    bus.on('object:select', ({ objectId }) => setSession(selectObject(objectId))),
    bus.on('shape:select', ({ shapeId }) => setSession((s) => ({ ...clearSelection(s), selectedShapeId: shapeId }))),
    bus.on('playback:play', () => setSession({ isPlaying: true })),
    bus.on('playback:pause', () => setSession({ isPlaying: false })),
    // Relayé en lecture / pause, que d'autres modules écoutent (ex. arrêt d'un glisser).
    bus.on('playback:toggle', () => bus.emit(store.state.session.isPlaying ? 'playback:pause' : 'playback:play')),
    bus.on('playback:speed:change', ({ speed }) => setSession({ playbackSpeed: speed })),
    // Changer de contexte efface la sélection de l'autre contexte (elle n'y serait plus manipulable).
    bus.on('editMode:change', ({ mode }) =>
      setSession((s) =>
        mode === 'characters'
          ? { ...s, editorMode: mode, selectedShapeId: null }
          : {
              ...s,
              editorMode: mode,
              selectedCharacterId: null,
              selectedNodeId: null,
              selectedParts: [],
              selectedObjectId: null,
              partialPaint: { ...s.partialPaint, open: false },
            },
      ),
    ),
    bus.on('panel:toggle', ({ open }) => setSession({ panelOpen: open })),
    // Quitter la sous-page « Arrière-plan » efface une erreur d'import restée affichée.
    bus.on('background:open', ({ open, tab }) =>
      setSession((s) => ({
        ...s,
        backgroundPage: { open, tab: tab ?? s.backgroundPage.tab },
        stageSizePage: open ? false : s.stageSizePage,
        assetImport: open ? s.assetImport : { status: 'idle', error: null },
      })),
    ),
    bus.on('objects:open', ({ open, tab }) =>
      setSession((s) => ({
        ...s,
        objectPage: { open, tab: tab ?? s.objectPage.tab },
        assetImport: open ? s.assetImport : { status: 'idle', error: null },
      })),
    ),
    bus.on('asset:error', ({ code }) => setSession({ assetImport: { status: 'error', error: code } })),
    bus.on('stageSize:open', ({ open }) =>
      setSession((s) => ({ ...s, stageSizePage: open, backgroundPage: open ? { ...s.backgroundPage, open: false } : s.backgroundPage })),
    ),
    bus.on('tool:select', ({ tool }) => setSession({ tool })),
    bus.on('tool:settings', (settings) => setSession((s) => ({ ...s, toolSettings: { ...s.toolSettings, ...settings } }))),
    bus.on('eyedropper:start', () => setSession({ eyedropper: true })),
    bus.on('eyedropper:pick', () => setSession({ eyedropper: false })),
    bus.on('eyedropper:cancel', () => setSession({ eyedropper: false })),
    bus.on('export:format:change', ({ format }) => setSession({ exportFormat: format })),
    bus.on('ui:drawer:toggle', ({ open }) => setSession({ drawerOpen: open })),
  ];

  return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
}

/** Décalage d'une forme dupliquée, en unités du monde. */
const DUPLICATE_SHAPE_OFFSET = 16;
