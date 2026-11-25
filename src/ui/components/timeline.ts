import '../styles/components/timeline.css';

import { activeFrame, sequenceOf } from '../../core/selectors';
import type { ProjectUi } from '../../core/types';
import {
  adjacentGroup,
  aiGroupOf,
  countFrames,
  stepVisibleFrame,
  timelineItems,
  type AiGroup,
} from '../../model/ai-groups';
import type { SequenceFrame } from '../../model/sequence';
import type { DrawingImage } from '../../render/canvas2d';
import { paintThumbnail } from '../../render/thumbnail';
import type { Component, ComponentContext } from '../component';
import { createIconButton } from '../controls/icon-button';
import { h, prefersReducedMotion } from '../dom';
import { icon } from '../icons';
import { strings } from '../strings';

const t = strings.timeline;

/** Token CSS de la couleur automatique des personnages (ceux qui n'ont pas de couleur). */
const AUTO_COLOR_TOKEN = '--color-stickman';
/** Attente après le dernier changement du calque de dessin avant de repeindre les vignettes. */
const DRAWING_REPAINT_DELAY_MS = 150;

/** Calque de dessin du décor, montré dans les vignettes comme sur la scène. */
export interface TimelineDrawing {
  image(): DrawingImage;
  /** Appelé après chaque changement visible du calque ; renvoie la fonction de désabonnement. */
  onChange(listener: () => void): () => void;
}

/** Arrière-plan composé (v2.1), montré dans le cadre de chaque vignette. */
export interface TimelineBackground {
  image(): DrawingImage | null;
  onChange(listener: () => void): () => void;
}

interface Thumb {
  item: HTMLLIElement;
  button: HTMLButtonElement;
  number: HTMLSpanElement;
  canvas: HTMLCanvasElement;
  frame: SequenceFrame;
  /** À repeindre quand elle redeviendra visible (dans un groupe replié). */
  stale: boolean;
}

/** Groupe d'images IA (v2.3) : un bouton qui est la puce (replié) ou la poignée (déplié), et ses vignettes. */
interface GroupView {
  item: HTMLLIElement;
  toggle: HTMLButtonElement;
  count: HTMLSpanElement;
  position: HTMLSpanElement;
  reveal: HTMLDivElement;
  frames: HTMLOListElement;
  group: AiGroup;
  collapsed: boolean;
}

/**
 * Barre inférieure : actions sur la frame active, vignettes de la séquence (images clés et
 * frames générées, distinguées par leur cadre), bouton « + ». Chaque vignette montre la frame
 * comme la scène : couleurs et zones des personnages, décor.
 * Les frames générées qui se suivent forment un groupe (v2.3), replié en une puce ou déplié avec
 * une poignée de repli à sa gauche, comme un bloc de code dans un éditeur.
 * Clavier : flèches gauche / droite (d'image clé en image clé à travers un groupe replié), Début, Fin ;
 * Suppr supprime une image clé ; Alt + → / ← déplie / replie un groupe, avec Maj : tous.
 */
export function createTimeline(
  { bus, store }: ComponentContext,
  drawing: TimelineDrawing | null = null,
  background: TimelineBackground | null = null,
): Component {
  const cleanups: Array<() => void> = [];
  /** Vignettes conservées d'un rendu à l'autre, par id de frame : seules celles qui changent sont repeintes. */
  const thumbsById = new Map<string, Thumb>();
  const groupsById = new Map<string, GroupView>();
  let order: Thumb[] = [];
  let groups: GroupView[] = [];
  let repaintRequest = 0;
  /** Groupe sous le pointeur, visé en priorité par Alt + flèche. */
  let hoveredGroupId: string | null = null;

  // ---------- Actions ----------
  const copyButton = createIconButton({
    icon: 'copy',
    label: t.copyPose,
    action: 'frame:copy',
    onClick: () => bus.emit('frame:copy'),
  });
  const pasteButton = createIconButton({
    icon: 'paste',
    label: t.pastePose,
    action: 'frame:paste',
    onClick: () => bus.emit('frame:paste'),
  });
  const deleteButton = createIconButton({
    icon: 'trash',
    label: t.deleteFrame,
    action: 'frame:delete',
    onClick: () => bus.emit('frame:delete'),
  });
  const actions = h('div', { class: 'timeline__actions', role: 'group', 'aria-label': t.actions }, [
    copyButton,
    pasteButton,
    deleteButton,
  ]);

  // ---------- En-tête : compteur et bouton « Images IA » ----------
  const count = h('span', { class: 'timeline__count' });
  const toggleAllIcon = h('span', { class: 'timeline__fold-icon', 'aria-hidden': 'true' });
  const toggleAll = h('button', { type: 'button', class: 'timeline__fold-all', 'data-action': 'aiGroups:toggleAll' }, [
    h('span', { class: 'timeline__legend-swatch', 'aria-hidden': 'true' }, [icon('sparkles')]),
    h('span', { class: 'timeline__fold-label' }, [t.aiGroups]),
    toggleAllIcon,
  ]);
  toggleAll.addEventListener('click', () => bus.emit('aiGroups:toggleAll', { collapsed: !allCollapsed() }));

  // ---------- Vignettes ----------
  const list = h('ol', { class: 'timeline__frames', 'aria-label': t.frames });
  const addButton = h(
    'button',
    { type: 'button', class: 'timeline__add', 'aria-label': t.addFrame, title: t.addFrame, 'data-action': 'frame:add' },
    [icon('plus', 'icon timeline__add-icon')],
  );
  addButton.addEventListener('click', () => bus.emit('frame:add'));

  const scroller = h('div', { class: 'timeline__scroller' }, [list, addButton]);
  const root = h('div', { class: 'timeline' }, [
    h('div', { class: 'timeline__header' }, [h('h2', { class: 'timeline__title' }, [t.title]), count, toggleAll]),
    h('div', { class: 'timeline__body' }, [actions, scroller]),
  ]);

  const ui = (): ProjectUi => store.state.project.present.ui;
  const activeIndex = (): number => activeFrame(store.state)?.index ?? 0;
  const allCollapsed = (): boolean => groups.length > 0 && groups.every((g) => g.collapsed);

  list.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const toggle = target?.closest<HTMLButtonElement>('.ai-group__toggle');
    if (toggle) {
      const view = groupsById.get(toggle.dataset.groupId ?? '');
      if (view) bus.emit('aiGroup:toggle', { groupId: view.group.id, collapsed: !view.collapsed });
      return;
    }
    const thumb = target?.closest<HTMLButtonElement>('.frame-thumb');
    if (thumb) bus.emit('frame:select', { index: Number(thumb.dataset.index) });
  });
  list.addEventListener('pointerover', (event) => {
    const item = event.target instanceof Element ? event.target.closest<HTMLElement>('.ai-group') : null;
    hoveredGroupId = item?.dataset.groupId ?? null;
  });
  list.addEventListener('pointerleave', () => (hoveredGroupId = null));

  list.addEventListener('keydown', (event) => {
    // Alt + flèche est pour le repli (voir onFoldShortcut).
    if (event.altKey) return;
    const sequence = sequenceOf(store.state);
    const last = sequence.length - 1;
    const current = activeIndex();
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
        next = stepVisibleFrame(sequence, ui(), current, 1);
        break;
      case 'ArrowLeft':
        next = stepVisibleFrame(sequence, ui(), current, -1);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        // La dernière frame visible : celle de la fin, ou l'image clé avant un groupe replié.
        next = visibleOrBefore(sequence, last);
        break;
      case 'Delete':
      case 'Backspace':
        // Sur une puce ou une poignée, Suppr ne supprime rien : les frames générées découlent des images clés.
        if (event.target instanceof HTMLElement && event.target.closest('.ai-group__toggle')) return;
        event.preventDefault();
        bus.emit('frame:delete');
        order[activeIndex()]?.button.focus();
        return;
      default:
        return;
    }
    event.preventDefault();
    bus.emit('frame:select', { index: next });
    order[next]?.button.focus();
  });

  /** `index` s'il est visible, sinon l'image clé qui précède son groupe. */
  function visibleOrBefore(sequence: readonly SequenceFrame[], index: number): number {
    const group = aiGroupOf(sequence, index);
    const view = group ? groupsById.get(group.id) : undefined;
    return group && view?.collapsed ? Math.max(0, group.start - 1) : index;
  }

  // Alt + → / ← : déplier / replier le groupe survolé, celui de la puce qui a le focus, sinon celui de
  // la frame active (ou, depuis une image clé, celui qui la suit / la précède). Avec Maj : tous.
  const onFoldShortcut = (event: KeyboardEvent): void => {
    if (!event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    if (isEditable(event.target)) return;
    const collapsed = event.key === 'ArrowLeft';
    event.preventDefault();
    if (event.shiftKey) {
      bus.emit('aiGroups:toggleAll', { collapsed });
      return;
    }
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement.closest<HTMLElement>('.ai-group') : null;
    const id = hoveredGroupId ?? focused?.dataset.groupId ?? adjacentGroup(sequenceOf(store.state), activeIndex(), collapsed ? -1 : 1)?.id;
    if (id) bus.emit('aiGroup:toggle', { groupId: id, collapsed });
  };
  document.addEventListener('keydown', onFoldShortcut);
  cleanups.push(() => document.removeEventListener('keydown', onFoldShortcut));

  function sync(): void {
    const sequence = sequenceOf(store.state);
    const dirty: Thumb[] = [];
    const nextOrder = sequence.map((frame, index) => {
      let thumb = thumbsById.get(frame.id);
      // Le badge et le style dépendent de la sorte de frame : on recrée la vignette si elle change.
      if (!thumb || thumb.frame.kind !== frame.kind) {
        thumb = createThumb(frame);
        thumbsById.set(frame.id, thumb);
        dirty.push(thumb);
      } else if (thumb.frame !== frame) {
        thumb.frame = frame;
        dirty.push(thumb);
      }
      setThumbIndex(thumb, index);
      return thumb;
    });
    const ids = new Set(sequence.map((f) => f.id));
    for (const id of thumbsById.keys()) if (!ids.has(id)) thumbsById.delete(id);
    order = nextOrder;

    const items = timelineItems(sequence, ui());
    const children: HTMLElement[] = [];
    const nextGroups: GroupView[] = [];
    for (const item of items) {
      if (item.kind === 'frame') {
        const thumb = order[item.index];
        if (thumb) children.push(thumb.item);
        continue;
      }
      let view = groupsById.get(item.group.id);
      if (!view) {
        view = createGroupView(item.group);
        groupsById.set(item.group.id, view);
      }
      view.group = item.group;
      const frames = order.slice(item.group.start, item.group.start + item.group.count).map((thumb) => thumb.item);
      replaceIfChanged(view.frames, frames);
      setGroupState(view, item.collapsed);
      nextGroups.push(view);
      children.push(view.item);
    }
    const kept = new Set(nextGroups.map((g) => g.group.id));
    for (const id of groupsById.keys()) if (!kept.has(id)) groupsById.delete(id);
    groups = nextGroups;
    replaceIfChanged(list, children);

    const counts = countFrames(sequence);
    count.textContent = t.counts(counts.total, counts.keyframes, counts.generated);
    renderToggleAll();
    for (const thumb of dirty) thumb.stale = true;
    paintVisible();
    renderActive();
  }

  function createGroupView(group: AiGroup): GroupView {
    const framesId = `ai-group-${group.id}`;
    const countLabel = h('span', { class: 'ai-group__count' });
    const position = h('span', { class: 'ai-group__position', 'aria-hidden': 'true' });
    const toggle = h(
      'button',
      { type: 'button', class: 'ai-group__toggle', 'data-action': 'aiGroup:toggle', 'data-group-id': group.id, 'aria-controls': framesId },
      [
        icon('forward', 'icon ai-group__chevron'),
        h('span', { class: 'ai-group__summary', 'aria-hidden': 'true' }, [icon('sparkles', 'icon ai-group__sparkle'), countLabel, position]),
      ],
    );
    const frames = h('ol', { class: 'ai-group__frames', id: framesId });
    const reveal = h('div', { class: 'ai-group__reveal' }, [frames]);
    const item = h('li', { class: 'ai-group', 'data-group-id': group.id }, [toggle, reveal]);
    return { item, toggle, count: countLabel, position, reveal, frames, group, collapsed: false };
  }

  function setGroupState(view: GroupView, collapsed: boolean): void {
    view.collapsed = collapsed;
    view.item.dataset.collapsed = String(collapsed);
    view.toggle.setAttribute('aria-expanded', String(!collapsed));
    view.toggle.setAttribute('aria-label', t.group(view.group.count, collapsed));
    view.toggle.title = t.group(view.group.count, collapsed);
    view.count.textContent = String(view.group.count);
    // Repliées, les vignettes ne se lisent ni ne se focalisent.
    view.reveal.inert = collapsed;
  }

  function renderToggleAll(): void {
    toggleAll.hidden = groups.length === 0;
    const collapsed = allCollapsed();
    const label = collapsed ? t.expandAll : t.collapseAll;
    toggleAll.setAttribute('aria-label', label);
    toggleAll.title = label;
    toggleAllIcon.replaceChildren(icon(collapsed ? 'expandAll' : 'collapseAll'));
  }

  function paint(thumb: Thumb): void {
    thumb.stale = false;
    const color = getComputedStyle(root).getPropertyValue(AUTO_COLOR_TOKEN).trim();
    paintThumbnail(thumb.canvas, store.state.project.present, thumb.frame, color, drawing?.image() ?? null, background?.image() ?? null);
  }

  /** Peint les vignettes à repeindre qui sont visibles ; celles d'un groupe replié attendent son dépliage. */
  function paintVisible(): void {
    const hidden = new Set<number>();
    for (const view of groups) {
      if (!view.collapsed) continue;
      for (let i = view.group.start; i < view.group.start + view.group.count; i += 1) hidden.add(i);
    }
    order.forEach((thumb, index) => {
      if (thumb.stale && !hidden.has(index)) paint(thumb);
    });
  }

  /** Repeint toutes les vignettes (apparence, décor, thème ou taille modifiés), une fois par image d'affichage. */
  function repaintAll(): void {
    if (repaintRequest !== 0) return;
    repaintRequest = requestAnimationFrame(() => {
      repaintRequest = 0;
      for (const thumb of order) thumb.stale = true;
      paintVisible();
    });
  }

  function renderActive(): void {
    const active = activeFrame(store.state);
    const index = active?.index ?? 0;
    order.forEach((thumb, i) => {
      const isActive = i === index;
      thumb.button.classList.toggle('is-active', isActive);
      thumb.button.tabIndex = isActive ? 0 : -1;
      if (isActive) thumb.button.setAttribute('aria-current', 'true');
      else thumb.button.removeAttribute('aria-current');
    });
    // Une puce repliée qui contient la frame active (lecture) est surlignée et montre sa position.
    let target: HTMLElement | undefined = order[index]?.button;
    for (const view of groups) {
      const inside = index >= view.group.start && index < view.group.start + view.group.count;
      const current = inside && view.collapsed;
      view.toggle.classList.toggle('is-current', current);
      view.position.textContent = current ? t.groupPosition(index - view.group.start + 1, view.group.count) : '';
      if (current) target = view.toggle;
    }
    // Seules les images clés se suppriment, et jamais la dernière.
    deleteButton.disabled = active?.frame.kind !== 'keyframe' || store.state.project.present.keyframes.length <= 1;
    const smooth = !prefersReducedMotion() && !store.state.session.isPlaying;
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
  }

  const colorScheme = window.matchMedia('(prefers-color-scheme: dark)');
  colorScheme.addEventListener('change', repaintAll);
  // Le calque change à chaque tampon pendant un trait : on attend la fin pour repeindre.
  let drawingTimer = 0;
  const stopDrawing = drawing?.onChange(() => {
    window.clearTimeout(drawingTimer);
    drawingTimer = window.setTimeout(repaintAll, DRAWING_REPAINT_DELAY_MS);
  });
  window.addEventListener('resize', repaintAll);
  // L'arrière-plan est recomposé à part (image décodée, effets) : on repeint quand il est prêt.
  const stopBackground = background?.onChange(repaintAll);

  cleanups.push(
    () => colorScheme.removeEventListener('change', repaintAll),
    () => window.removeEventListener('resize', repaintAll),
    () => cancelAnimationFrame(repaintRequest),
    () => window.clearTimeout(drawingTimer),
    () => stopDrawing?.(),
    () => stopBackground?.(),
    store.watch(sequenceOf, sync),
    store.watch((s) => s.project.present.ui, sync),
    // Personnages ajoutés, masqués, recolorés, redimensionnés, décor modifié : toutes les vignettes changent.
    store.watch((s) => s.project.present.characters, repaintAll),
    store.watch((s) => s.project.present.environment.shapes, repaintAll),
    store.watch((s) => s.session.activeFrameId, renderActive),
    store.watch((s) => s.session.clipboard, (clipboard) => (pasteButton.disabled = clipboard === null)),
  );

  return {
    mount(parent) {
      parent.append(root);
      // Les vignettes n'ont une taille qu'une fois dans le document.
      repaintAll();
    },
    destroy() {
      cleanups.forEach((cleanup) => cleanup());
      root.remove();
    },
  };
}

function createThumb(frame: SequenceFrame): Thumb {
  const generated = frame.kind === 'generated';
  const number = h('span', { class: 'frame-thumb__number', 'aria-hidden': 'true' });
  const canvas = h('canvas', { class: 'frame-thumb__canvas', 'aria-hidden': 'true' });
  const button = h(
    'button',
    {
      type: 'button',
      class: generated ? 'frame-thumb frame-thumb--generated' : 'frame-thumb',
      'data-action': 'frame:select',
      'data-frame-id': frame.id,
    },
    [
      canvas,
      number,
      ...(generated ? [h('span', { class: 'frame-thumb__badge', 'aria-hidden': 'true' }, [icon('sparkles')])] : []),
    ],
  );
  return { item: h('li', { class: 'timeline__item' }, [button]), button, number, canvas, frame, stale: true };
}

function setThumbIndex(thumb: Thumb, index: number): void {
  const label = String(index + 1);
  if (thumb.number.textContent === label) return;
  thumb.number.textContent = label;
  thumb.button.dataset.index = String(index);
  thumb.button.setAttribute('aria-label', t.frameLabel(index + 1, thumb.frame.kind === 'generated'));
}

/** Remplace les enfants de `parent` seulement s'ils changent (garde le focus et le défilement). */
function replaceIfChanged(parent: HTMLElement, children: readonly HTMLElement[]): void {
  const current = parent.children;
  if (current.length === children.length && children.every((child, i) => current[i] === child)) return;
  parent.replaceChildren(...children);
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

