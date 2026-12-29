// Manipulation des objets sur la scène (v2.4, mode Personnages) : déplacer, redimensionner, faire
// pivoter, au pointeur et aux flèches. Sans DOM. `character-manipulation` lui propose d'abord chaque
// appui : c'est lui qui sait si un personnage est au-dessus.

import type { AppEventBus, StagePointer } from '../core/events';
import { createId } from '../core/id';
import { activeFrame, stageView } from '../core/selectors';
import type { Store } from '../core/store';
import type { ObjectPlane, ObjectPose, SceneObject, Vec2 } from '../core/types';
import { hitObject, objectGeometry, pickObject, resizeObjectPose, rotateObjectPose } from '../model/scene-object';
import { pickShapeHandle, type ShapeHandle } from '../model/shape';
import { helperScale, pointerToScene, screenToSceneDistance } from '../render/viewport';

const HANDLE_RADIUS_PX = { touch: 22, precise: 12 } as const;
const OBJECT_MARGIN_PX = { touch: 14, precise: 4 } as const;

/** Déplacement d'une flèche du clavier, en unités du monde ; avec Maj, plus fin. */
export const OBJECT_NUDGE_STEP = 4;
export const OBJECT_NUDGE_FINE_STEP = 1;

type Drag = { objectId: string; original: ObjectPose; token: string } & ({ kind: 'move'; start: Vec2 } | { kind: 'rotate' } | { kind: 'resize'; object: SceneObject; handle: ShapeHandle });

export interface ObjectManipulation {
  /** Saisit une poignée de l'objet sélectionné ; `false` si aucune n'est sous le pointeur. */
  grabHandle(pointer: StagePointer): boolean;
  /** Sélectionne et saisit l'objet de ce plan sous le pointeur ; `false` s'il n'y en a pas. */
  grabObject(pointer: StagePointer, plane: ObjectPlane): boolean;
  move(pointer: StagePointer): void;
  /** Fin ou abandon du geste. */
  end(): void;
  nudge(dx: number, dy: number): void;
}

export function createObjectManipulation({ bus, store }: { bus: AppEventBus; store: Store }): ObjectManipulation {
  let drag: Drag | null = null;

  const format = () => store.state.project.present.format;
  const toWorld = (p: StagePointer): Vec2 => pointerToScene(p, stageView(store.state), format());
  const toUnits = (p: StagePointer, px: number): number => screenToSceneDistance(px, p, stageView(store.state), format());
  const precision = (p: StagePointer): 'touch' | 'precise' => (p.pointerType === 'touch' ? 'touch' : 'precise');
  const frame = () => activeFrame(store.state)?.frame;
  const objects = (): readonly SceneObject[] => store.state.project.present.objects;

  function selected(): { object: SceneObject; pose: ObjectPose } | null {
    const object = objects().find((o) => o.id === store.state.session.selectedObjectId);
    const pose = object && frame()?.objects[object.id];
    return object && pose ? { object, pose } : null;
  }

  /** La pose porte toujours sur la frame active (une frame générée devient image clé au premier geste). */
  function change(objectId: string, changes: Partial<ObjectPose>, gesture?: string): void {
    const frameId = frame()?.id;
    if (frameId) bus.emit('object:pose', { frameId, objectId, changes, gesture });
  }

  return {
    grabHandle(pointer) {
      const target = selected();
      if (!target) return false;
      const { object, pose } = target;
      const point = toWorld(pointer);
      const box = { kind: 'rectangle' as const, ...objectGeometry(object, pose) };
      const helper = helperScale(stageView(store.state), pointer, format());
      const picked = pickShapeHandle(box, point, toUnits(pointer, HANDLE_RADIUS_PX[precision(pointer)]), helper);
      if (!picked) return false;
      const base = { objectId: object.id, original: pose, token: createId() };
      // Petit objet, poignées serrées : plus près du centre que de la poignée, on le déplace.
      const toCenter = Math.hypot(point.x - box.x, point.y - box.y);
      if (toCenter < picked.distance && hitObject(object, pose, point, toUnits(pointer, OBJECT_MARGIN_PX[precision(pointer)]))) {
        drag = { ...base, kind: 'move', start: point };
      } else if (picked.handle === 'rotate') drag = { ...base, kind: 'rotate' };
      else drag = { ...base, kind: 'resize', object, handle: picked.handle };
      return true;
    },

    grabObject(pointer, plane) {
      const poses = frame()?.objects ?? {};
      const point = toWorld(pointer);
      const inPlane = objects().filter((o) => o.plane === plane);
      const objectId = pickObject(inPlane, poses, point, toUnits(pointer, OBJECT_MARGIN_PX[precision(pointer)]));
      const pose = objectId === null ? undefined : poses[objectId];
      if (objectId === null || !pose) return false;
      bus.emit('object:select', { objectId });
      drag = { objectId, original: pose, token: createId(), kind: 'move', start: point };
      return true;
    },

    move(pointer) {
      if (!drag) return;
      const point = toWorld(pointer);
      const { objectId, original, token } = drag;
      if (drag.kind === 'move') {
        const position = { x: original.position.x + point.x - drag.start.x, y: original.position.y + point.y - drag.start.y };
        change(objectId, { position }, token);
      } else if (drag.kind === 'rotate') change(objectId, rotateObjectPose(original, point, pointer.shiftKey === true), token);
      else change(objectId, resizeObjectPose(drag.object, original, drag.handle, point), token);
    },

    end() {
      drag = null;
    },

    nudge(dx, dy) {
      const target = selected();
      if (!target || store.state.session.isPlaying) return;
      const { x, y } = target.pose.position;
      change(target.object.id, { position: { x: x + dx, y: y + dy } });
    },
  };
}
