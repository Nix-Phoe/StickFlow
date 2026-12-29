import '../../styles/components/objects.css';

import { activeFrame } from '../../../core/selectors';
import { LIMITS, type ObjectPose, type SceneObject } from '../../../core/types';
import { STAGE_WORLD_HEIGHT } from '../../../render/camera';
import type { AssetLookup } from '../../../render/sprites';
import type { ComponentContext } from '../../component';
import { createIconButton } from '../../controls/icon-button';
import { h } from '../../dom';
import { icon } from '../../icons';
import { strings } from '../../strings';
import { paintObjectThumb } from './object-thumb';

const t = strings.objects;
const c = strings.characters;
const DEGREES = 180 / Math.PI;

export interface ObjectsSectionOptions {
  /** Images des objets importés, et l'annonce qu'une image vient d'être décodée. */
  asset: AssetLookup;
  onImages: (listener: () => void) => () => void;
}

export interface ObjectsSection {
  /** Liste, bouton « Ajouter un objet », actions sur l'objet sélectionné. */
  element: HTMLElement;
  /** Réglages chiffrés de l'objet sélectionné dans la frame active. */
  inspector: HTMLElement;
  addButton: HTMLButtonElement;
  destroy(): void;
}

interface Row {
  item: HTMLLIElement;
  select: HTMLButtonElement;
  canvas: HTMLCanvasElement;
  name: HTMLInputElement;
  behind: HTMLSpanElement;
  visibility: HTMLButtonElement;
  lock: HTMLButtonElement;
  object: SceneObject;
}

/**
 * Section « Objets » de l'onglet Personnages (v2.4), sur le modèle de la liste des personnages : le
 * premier de la liste est le plus au-dessus ; un objet placé derrière les personnages le dit.
 */
export function createObjectsSection({ bus, store }: ComponentContext, { asset, onImages }: ObjectsSectionOptions): ObjectsSection {
  const rows = new Map<string, Row>();
  const objects = (): readonly SceneObject[] => store.state.project.present.objects;
  const selected = (): SceneObject | undefined => objects().find((o) => o.id === store.state.session.selectedObjectId);

  // ---------- Liste ----------
  const list = h('ul', { class: 'character-list', 'aria-labelledby': 'objects-title' });
  const addButton = h('button', { type: 'button', class: 'button-secondary character-list__add', 'data-action': 'objects:open' }, [icon('addObject'), t.add]);
  addButton.addEventListener('click', () => bus.emit('objects:open', { open: true }));

  function createRow(object: SceneObject): Row {
    const { id } = object;
    const canvas = h('canvas', { class: 'character-row__thumb', 'aria-hidden': 'true' });
    const select = h('button', { type: 'button', class: 'character-row__select', 'data-action': 'object:select' }, [canvas]);
    select.addEventListener('click', () => bus.emit('object:select', { objectId: id }));
    const name = h('input', {
      type: 'text',
      class: 'character-row__name',
      maxlength: LIMITS.characterNameLength,
      autocomplete: 'off',
      spellcheck: false,
      'data-action': 'object:rename',
    });
    name.addEventListener('focus', () => bus.emit('object:select', { objectId: id }));
    name.addEventListener('input', () => bus.emit('object:rename', { objectId: id, name: name.value }));
    // Un nom vide est refusé : en quittant le champ, il retrouve le nom de l'objet.
    name.addEventListener('change', () => (name.value = row.object.name));
    name.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') name.blur();
    });
    const behind = h('span', { class: 'object-row__plane' }, [t.behind]);
    const visibility = h('button', { type: 'button', class: 'icon-button character-row__toggle', 'data-action': 'object:visibility' });
    visibility.addEventListener('click', () => bus.emit('object:visibility', { objectId: id, visible: !row.object.visible }));
    const lock = h('button', { type: 'button', class: 'icon-button character-row__toggle', 'data-action': 'object:lock' });
    lock.addEventListener('click', () => bus.emit('object:lock', { objectId: id, locked: !row.object.locked }));
    const item = h('li', { class: 'character-row', 'data-object-id': id }, [select, name, behind, visibility, lock]);
    const row: Row = { item, select, canvas, name, behind, visibility, lock, object };
    return row;
  }

  function updateRow(row: Row, object: SceneObject): void {
    row.object = object;
    const isSelected = object.id === store.state.session.selectedObjectId;
    row.item.classList.toggle('is-selected', isSelected);
    row.item.classList.toggle('is-hidden', !object.visible);
    row.select.setAttribute('aria-pressed', String(isSelected));
    row.select.setAttribute('aria-label', c.select(object.name));
    row.name.setAttribute('aria-label', c.name(object.name));
    if (document.activeElement !== row.name) row.name.value = object.name;
    row.behind.hidden = object.plane === 'front';
    setToggle(row.visibility, object.visible ? 'visible' : 'hidden', object.visible ? c.hide(object.name) : c.show(object.name), !object.visible);
    setToggle(row.lock, object.locked ? 'locked' : 'unlocked', object.locked ? c.unlock(object.name) : c.lock(object.name), object.locked);
  }

  function paintRow({ canvas, object }: Row): void {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    paintObjectThumb(canvas, object.source, asset);
  }
  const paintRows = (): void => rows.forEach(paintRow);

  function syncList(): void {
    const ordered = objects().toReversed().map((object) => {
      const row = rows.get(object.id) ?? createRow(object);
      rows.set(object.id, row);
      updateRow(row, object);
      return row.item;
    });
    for (const id of rows.keys()) if (!objects().some((o) => o.id === id)) rows.delete(id);
    if (ordered.length !== list.children.length || ordered.some((item, i) => list.children[i] !== item)) {
      list.replaceChildren(...ordered);
      paintRows();
    }
    list.hidden = ordered.length === 0;
  }

  // ---------- Actions sur l'objet sélectionné ----------
  const action = (iconName: Parameters<typeof icon>[0], label: string, name: string, onClick: (object: SceneObject) => void) =>
    createIconButton({ icon: iconName, label, action: name, variant: 'filled', onClick: () => {
      const object = selected();
      if (object) onClick(object);
    } });
  const upButton = action('up', t.moveUp, 'object:reorder', (o) => bus.emit('object:reorder', { objectId: o.id, direction: 1 }));
  const downButton = action('down', t.moveDown, 'object:reorder', (o) => bus.emit('object:reorder', { objectId: o.id, direction: -1 }));
  const actions = h('div', { class: 'characters-tab__actions', role: 'group', 'aria-label': t.actions }, [
    action('flip', t.flip, 'object:flip', (o) => bus.emit('object:flip', { objectId: o.id })),
    action('copy', c.duplicate, 'object:duplicate', (o) => bus.emit('object:duplicate', { objectId: o.id, name: c.copyName(o.name) })),
    upButton,
    downButton,
    // Sans confirmation : Annuler suffit à retrouver l'objet.
    action('trash', c.remove, 'object:remove', (o) => bus.emit('object:remove', { objectId: o.id })),
  ]);

  // ---------- Réglages chiffrés ----------
  /** Pixels de l'image exportée par unité du monde. */
  const pixelsPerUnit = (): number => store.state.project.present.format.height / STAGE_WORLD_HEIGHT;

  function field(id: string, label: string, unit: string, read: (pose: ObjectPose) => number, write: (value: number, pose: ObjectPose) => Partial<ObjectPose>) {
    const input = h('input', { type: 'number', id: `object-${id}`, class: 'appearance__scale-input', step: 1, 'data-action': 'object:pose' });
    const element = h('div', { class: 'object-field' }, [h('label', { class: 'group__label', for: `object-${id}` }, [`${label} (${unit})`]), input]);
    input.addEventListener('input', () => {
      const frame = activeFrame(store.state)?.frame;
      const object = selected();
      const pose = object && frame?.objects[object.id];
      if (pose && Number.isFinite(input.valueAsNumber)) bus.emit('object:pose', { frameId: frame.id, objectId: object.id, changes: write(input.valueAsNumber, pose) });
    });
    // Une valeur hors limites, ou vide, est remplacée par celle retenue.
    const render = (pose: ObjectPose): void => {
      if (document.activeElement !== input) input.value = String(Math.round(read(pose)));
    };
    input.addEventListener('blur', renderInspector);
    return { element, render };
  }
  const fields = [
    field('x', t.x, 'px', (p) => p.position.x * pixelsPerUnit(), (v, p) => ({ position: { ...p.position, x: v / pixelsPerUnit() } })),
    field('y', t.y, 'px', (p) => p.position.y * pixelsPerUnit(), (v, p) => ({ position: { ...p.position, y: v / pixelsPerUnit() } })),
    // Comme une horloge : un angle positif tourne vers la droite.
    field('angle', t.angle, '°', (p) => -p.rotation * DEGREES, (v) => ({ rotation: -v / DEGREES })),
    field('size', t.size, '%', (p) => p.scale * 100, (v) => ({ scale: v / 100 })),
  ];
  const inspectorTitle = h('h3', { class: 'editor-panel__section-title', id: 'object-inspector-title' });
  const inspector = h('section', { class: 'object-inspector', 'aria-labelledby': 'object-inspector-title' }, [
    inspectorTitle,
    h('div', { class: 'group object-inspector__fields' }, fields.map((f) => f.element)),
    h('p', { class: 'appearance__caption' }, [t.inspectorHint]),
  ]);

  function renderInspector(): void {
    const object = selected();
    const pose = object && activeFrame(store.state)?.frame.objects[object.id];
    inspector.hidden = !pose;
    if (!object || !pose) return;
    inspectorTitle.textContent = object.name;
    fields.forEach((f) => f.render(pose));
  }

  function renderActions(): void {
    const object = selected();
    actions.hidden = !object;
    if (!object) return;
    const index = objects().indexOf(object);
    upButton.disabled = object.plane === 'front' && index === objects().length - 1;
    downButton.disabled = object.plane === 'back' && index === 0;
  }

  const element = h('section', { class: 'objects-section', 'aria-labelledby': 'objects-title' }, [
    h('h3', { class: 'editor-panel__section-title', id: 'objects-title' }, [t.section]),
    list,
    addButton,
    actions,
  ]);

  const renderAll = (): void => {
    syncList();
    renderActions();
    renderInspector();
  };
  // La taille des vignettes n'est connue qu'une fois le panneau affiché.
  const observer = new ResizeObserver(paintRows);
  observer.observe(list);
  const stops = [
    () => observer.disconnect(),
    onImages(paintRows),
    store.watch(objects, renderAll),
    store.watch((s) => s.session.selectedObjectId, renderAll),
    store.watch((s) => activeFrame(s)?.frame, renderInspector),
    store.watch((s) => s.project.present.format, renderInspector),
  ];

  return { element, inspector, addButton, destroy: () => stops.forEach((stop) => stop()) };
}

function setToggle(button: HTMLButtonElement, iconName: Parameters<typeof icon>[0], label: string, off: boolean): void {
  button.replaceChildren(icon(iconName));
  button.setAttribute('aria-label', label);
  button.title = label;
  button.classList.toggle('is-off', off);
}
