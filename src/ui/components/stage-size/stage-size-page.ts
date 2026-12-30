import '../../styles/components/stage-size-page.css';

import { activeFrame } from '../../../core/selectors';
import { CUSTOM_FORMAT_LIMITS, normalizeFormat, ratioLabel, sameFormat, type VideoFormat } from '../../../core/formats';
import type { Project } from '../../../core/types';
import { outOfFrame } from '../../../model/format-fit';
import type { SequenceFrame } from '../../../model/sequence';
import { applyStageTransform, STAGE_ANCHORS, stageTransform, transformFramePoses, type StageAnchor } from '../../../model/stage-resize';
import type { DrawingImage } from '../../../render/canvas2d';
import type { AssetLookup } from '../../../render/sprites';
import { paintProjectFrame } from '../../../render/thumbnail';
import type { Component, ComponentContext } from '../../component';
import { createFormatPicker } from '../../controls/format-picker';
import { createSwitch } from '../../controls/switch';
import { h } from '../../dom';
import { icon } from '../../icons';
import { strings } from '../../strings';

const t = strings.stageSize;
/** Le centre de la grille : les ancrages se comparent par référence. */
const CENTER: StageAnchor = STAGE_ANCHORS[4] ?? { x: 0.5, y: 0.5 };

export interface StageSizePageOptions {
  /** Calque de dessin affiché (aperçu avant / après). */
  drawing: () => DrawingImage | null;
  /** Images des objets importés (v2.4). */
  asset: AssetLookup;
}

/**
 * Sous-page « Taille de la scène » de l'onglet Environnement (v2.3, navigation iOS) : formats
 * prédéfinis ou taille personnalisée (largeur, hauteur, cadenas des proportions, rapport en direct,
 * limites), point d'ancrage (grille de 3 × 3), « Adapter le contenu », aperçu avant / après, puis
 * « Appliquer » (une étape d'annulation). Avertit quand du contenu sort du cadre, et propose de le recentrer.
 */
export function createStageSizePage({ bus, store }: ComponentContext, options: StageSizePageOptions): Component {
  const cleanups: Array<() => void> = [];
  let draft: VideoFormat = store.state.project.present.format;
  let anchor: StageAnchor = CENTER;
  let fitContent = false;
  let locked = true;

  const back = h('button', { type: 'button', class: 'background-page__back', 'data-action': 'stageSize:open' }, [icon('back'), t.back]);
  back.addEventListener('click', () => bus.emit('stageSize:open', { open: false }));
  const header = h('header', { class: 'background-page__header' }, [back, h('h3', { class: 'background-page__title', id: 'stage-size-title' }, [t.title])]);

  // ---------- Aperçu avant / après ----------
  const beforeCanvas = h('canvas', { class: 'stage-size__canvas', 'aria-hidden': 'true' });
  const afterCanvas = h('canvas', { class: 'stage-size__canvas', 'aria-hidden': 'true' });
  const beforeLabel = h('span', { class: 'stage-size__preview-size' });
  const afterLabel = h('span', { class: 'stage-size__preview-size' });
  const previewFigure = (label: string, canvas: HTMLCanvasElement, size: HTMLElement): HTMLElement =>
    h('figure', { class: 'stage-size__figure' }, [h('div', { class: 'stage-size__frame' }, [canvas]), h('figcaption', {}, [h('span', {}, [label]), size])]);
  const preview = h('div', { class: 'stage-size__preview', role: 'img' }, [
    previewFigure(t.before, beforeCanvas, beforeLabel),
    icon('forward', 'icon stage-size__arrow'),
    previewFigure(t.after, afterCanvas, afterLabel),
  ]);

  // ---------- Formats ----------
  const picker = createFormatPicker({
    name: 'stage-size-format',
    label: t.presets,
    action: 'stage:resize',
    value: draft,
    layout: 'list',
    customInputs: false,
    onChange: (format) => setDraft(format.preset === 'custom' ? { ...draft, preset: 'custom' } : format),
  });

  // ---------- Taille personnalisée ----------
  const sideInput = (label: string): HTMLInputElement =>
    h('input', {
      type: 'number',
      class: 'stage-size__side',
      inputmode: 'numeric',
      min: CUSTOM_FORMAT_LIMITS.min,
      max: CUSTOM_FORMAT_LIMITS.max,
      step: 2,
      'aria-label': label,
      'data-action': 'stage:resize',
    });
  const widthInput = sideInput(t.width);
  const heightInput = sideInput(t.height);
  const lockButton = h('button', { type: 'button', class: 'stage-size__lock', 'data-action': 'stage:resize' });
  const ratio = h('p', { class: 'stage-size__ratio', 'aria-live': 'polite' });
  const limits = h('p', { class: 'stage-size__limits', role: 'alert' }, [t.limits]);
  const custom = h('div', { class: 'stage-size__custom', role: 'group', 'aria-label': t.custom }, [
    h('div', { class: 'stage-size__sides' }, [widthInput, h('span', { 'aria-hidden': 'true' }, ['×']), heightInput, lockButton]),
    ratio,
    limits,
    h('p', { class: 'stage-size__hint' }, [t.even]),
  ]);
  /** Rapport gardé par le cadenas (largeur / hauteur). */
  let lockedRatio = draft.width / draft.height;

  function readSides(changed: 'width' | 'height'): void {
    let width = Number(widthInput.value);
    let height = Number(heightInput.value);
    if (locked && Number.isFinite(width) && Number.isFinite(height)) {
      if (changed === 'width') height = Math.round(width / lockedRatio);
      else width = Math.round(height * lockedRatio);
      if (changed === 'width') heightInput.value = String(height);
      else widthInput.value = String(width);
    }
    // Brouillon tel que saisi : les bornes sont vérifiées (message), pas corrigées en silence.
    draft = { preset: 'custom', width, height };
    render();
  }
  widthInput.addEventListener('input', () => readSides('width'));
  heightInput.addEventListener('input', () => readSides('height'));
  lockButton.addEventListener('click', () => {
    locked = !locked;
    if (locked && validSize(draft)) lockedRatio = draft.width / draft.height;
    render();
  });

  // ---------- Point d'ancrage ----------
  const anchorButtons = STAGE_ANCHORS.map((value, index) => {
    const button = h('button', {
      type: 'button',
      role: 'radio',
      class: 'stage-size__anchor',
      'aria-label': t.anchors[index] ?? '',
      title: t.anchors[index] ?? '',
      'data-action': 'stage:resize',
    }, [h('span', { class: 'stage-size__anchor-dot', 'aria-hidden': 'true' })]);
    button.addEventListener('click', () => {
      anchor = value;
      render();
    });
    return button;
  });
  const anchorGrid = h('div', { class: 'stage-size__anchors', role: 'radiogroup', 'aria-labelledby': 'stage-size-anchor' }, anchorButtons);
  // Flèches : se déplacer dans la grille (comme un groupe de boutons radio).
  anchorGrid.addEventListener('keydown', (event) => {
    const index = STAGE_ANCHORS.indexOf(anchor);
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };
    const move = moves[event.key];
    if (move === undefined) return;
    event.preventDefault();
    const next = Math.min(8, Math.max(0, index + move));
    anchor = STAGE_ANCHORS[next] ?? anchor;
    render();
    anchorButtons[next]?.focus();
  });

  // ---------- Adapter le contenu ----------
  const fitHint = h('p', { class: 'stage-size__hint' });
  const fitSwitch = createSwitch({
    label: t.fitContent,
    action: 'stage:resize',
    checked: fitContent,
    onChange: (checked) => {
      fitContent = checked;
      render();
    },
  });

  // ---------- Appliquer, avertissement ----------
  const apply = h('button', { type: 'button', class: 'button-primary stage-size__apply', 'data-action': 'stage:resize' }, [t.apply]);
  apply.addEventListener('click', () => {
    if (!validSize(draft)) return;
    bus.emit('stage:resize', { format: normalizeFormat(draft), anchor, fitContent });
  });
  const warningText = h('span', {});
  const recenter = h('button', { type: 'button', class: 'button-secondary stage-size__recenter', 'data-action': 'stage:recenter' }, [icon('fit'), t.recenter]);
  recenter.addEventListener('click', () => bus.emit('stage:recenter'));
  const warning = h('div', { class: 'stage-size__warning', role: 'status' }, [warningText, recenter]);

  const root = h('section', { class: 'stage-size', 'aria-labelledby': 'stage-size-title' }, [
    header,
    preview,
    warning,
    h('div', { class: 'stage-size__section' }, [picker.element, custom]),
    h('div', { class: 'stage-size__section stage-size__anchor-section' }, [
      h('div', {}, [h('h4', { class: 'group__label', id: 'stage-size-anchor' }, [t.anchor]), h('p', { class: 'stage-size__hint' }, [t.anchorHint])]),
      anchorGrid,
    ]),
    h('div', { class: 'stage-size__section' }, [
      h('div', { class: 'group__row' }, [h('span', { class: 'group__label' }, [t.fitContent]), fitSwitch.element]),
      fitHint,
    ]),
    apply,
  ]);
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    bus.emit('stageSize:open', { open: false });
  });

  function setDraft(format: VideoFormat): void {
    draft = format;
    if (validSize(format)) lockedRatio = format.width / format.height;
    render();
  }

  function render(): void {
    const project = store.state.project.present;
    const valid = validSize(draft);
    const isCustom = draft.preset === 'custom';
    picker.setValue(valid ? normalizeFormat(draft) : { ...project.format, preset: 'custom' });
    custom.hidden = !isCustom;
    if (document.activeElement !== widthInput) widthInput.value = String(draft.width);
    if (document.activeElement !== heightInput) heightInput.value = String(draft.height);
    lockButton.replaceChildren(icon(locked ? 'ratioLocked' : 'ratioUnlocked'));
    lockButton.setAttribute('aria-pressed', String(locked));
    lockButton.setAttribute('aria-label', locked ? t.unlock : t.lock);
    lockButton.title = locked ? t.unlock : t.lock;
    ratio.textContent = valid ? t.ratio(ratioLabel(normalizeFormat(draft))) : '';
    limits.hidden = valid;
    for (const [index, button] of anchorButtons.entries()) {
      const selected = STAGE_ANCHORS[index] === anchor;
      button.setAttribute('aria-checked', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    fitSwitch.setChecked(fitContent);
    fitHint.textContent = fitContent ? t.fitContentOn : t.fitContentOff;
    const target = valid ? normalizeFormat(draft) : project.format;
    apply.disabled = !valid || sameFormat(target, project.format);
    apply.title = valid && sameFormat(target, project.format) ? t.unchanged : '';

    const outside = outOfFrame(project, project.format);
    const count = outside.characters.length + outside.shapes.length;
    warning.hidden = count === 0;
    warningText.textContent = t.outside(count);
    paintPreviews(project, target);
  }

  function paintPreviews(project: Project, target: VideoFormat): void {
    // Rien à peindre tant que la sous-page est fermée.
    if (!store.state.session.stageSizePage) return;
    const active = activeFrame(store.state)?.frame;
    if (!active) return;
    const transform = stageTransform(project.format, target, anchor, fitContent);
    const moved = { ...applyStageTransform(project, transform), format: target };
    const frame: SequenceFrame = transformFramePoses(transform, active);
    const drawing = options.drawing();
    const movedDrawing = drawing && {
      image: drawing.image,
      bounds: {
        x: drawing.bounds.x * transform.scale + transform.offset.x,
        y: drawing.bounds.y * transform.scale + transform.offset.y,
        width: drawing.bounds.width * transform.scale,
        height: drawing.bounds.height * transform.scale,
      },
    };
    paintInto(beforeCanvas, project, active, drawing);
    paintInto(afterCanvas, moved, frame, movedDrawing);
    beforeLabel.textContent = t.summary(project.format.width, project.format.height, ratioLabel(project.format));
    afterLabel.textContent = t.summary(target.width, target.height, ratioLabel(target));
    preview.setAttribute('aria-label', t.preview(beforeLabel.textContent, afterLabel.textContent));
  }

  /** Peint une frame dans un aperçu aux proportions du format, dans sa case. */
  function paintInto(canvas: HTMLCanvasElement, project: Project, frame: SequenceFrame, drawing: DrawingImage | null): void {
    const box = canvas.parentElement;
    if (!box || box.clientWidth === 0) return;
    const ratioValue = project.format.width / project.format.height;
    const width = Math.min(box.clientWidth, box.clientHeight * ratioValue);
    const height = width / ratioValue;
    const pixelRatio = window.devicePixelRatio || 1;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.width = Math.max(1, Math.round(width * pixelRatio));
    canvas.height = Math.max(1, Math.round(height * pixelRatio));
    paintProjectFrame(canvas, project, frame, { drawing, asset: options.asset });
  }

  // À l'ouverture, le brouillon repart de la taille actuelle.
  function reset(): void {
    draft = store.state.project.present.format;
    lockedRatio = draft.width / draft.height;
    anchor = CENTER;
    fitContent = false;
    render();
  }

  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => render()) : null;
  resizeObserver?.observe(preview);
  cleanups.push(
    () => resizeObserver?.disconnect(),
    store.watch((s) => s.session.stageSizePage, (open) => open && reset()),
    // Après « Appliquer » ou « Recentrer » (ou annuler) : le brouillon suit la taille actuelle.
    store.watch((s) => s.project.present.format, reset),
    store.watch((s) => s.project.present, render),
  );

  return {
    mount(parent) {
      parent.append(root);
      reset();
    },
    destroy() {
      cleanups.forEach((cleanup) => cleanup());
      root.remove();
    },
  };
}

/** Taille saisie dans les bornes (le reste — nombre pair — est arrondi à l'application). */
function validSize({ width, height }: VideoFormat): boolean {
  const { min, max } = CUSTOM_FORMAT_LIMITS;
  return Number.isFinite(width) && Number.isFinite(height) && width >= min && width <= max && height >= min && height <= max;
}
