import '../styles/components/canvas-area.css';

import type { StagePointer } from '../../core/events';
import { stageView } from '../../core/selectors';
import { NUDGE_FINE_STEP, NUDGE_STEP } from '../../interaction';
import { gridSpacing, resolveView, sceneToScreen } from '../../render/viewport';
import type { Component, ComponentContext } from '../component';
import { h, ids } from '../dom';
import { strings } from '../strings';
import { imageFileOf } from '../transfer';

/**
 * Zone centrale : un `<canvas id="stage">` qui suit la taille de son conteneur
 * en pixels physiques (`devicePixelRatio`). L'UI n'y dessine jamais : elle émet le pointeur
 * (`stage:pointer:*`) et les touches (`node:*`) ; le rendu et la manipulation s'en chargent.
 */
export function createCanvasArea({ bus, store }: ComponentContext): Component {
  const canvas = h('canvas', {
    id: ids.stage,
    class: 'canvas-area__canvas',
    role: 'application',
    tabindex: 0,
    'aria-label': strings.stage.canvas,
  });
  // Cadre de la vidéo (format du projet) : l'extérieur est assombri, sans gêner le pointeur.
  const frame = h('div', { class: 'canvas-area__frame', 'aria-hidden': 'true' });
  const root = h('div', { class: 'canvas-area' }, [canvas, frame]);

  /**
   * Place le cadre comme le rendu (même vue : zoom et position, v2.3), et accroche la grille de fond
   * à la scène : elle suit le déplacement et se resserre quand on zoome.
   */
  function placeFrame(): void {
    const size = { width: canvas.clientWidth, height: canvas.clientHeight };
    if (size.width === 0 || size.height === 0) return;
    const { format } = store.state.project.present;
    const view = stageView(store.state);
    const resolved = resolveView(view, size, format);
    const topLeft = sceneToScreen({ x: -resolved.frameWidth / 2, y: resolved.frameHeight / 2 }, size, view, format);
    frame.style.left = `${topLeft.x}px`;
    frame.style.top = `${topLeft.y}px`;
    frame.style.width = `${resolved.frameWidth * resolved.pixelsPerUnit}px`;
    frame.style.height = `${resolved.frameHeight * resolved.pixelsPerUnit}px`;
    const grid = gridSpacing(resolved);
    root.style.setProperty('--grid-size', `${grid.size}px`);
    root.style.setProperty('--grid-major-size', `${grid.size * 4}px`);
    root.style.setProperty('--grid-offset-x', `${grid.offsetX}px`);
    root.style.setProperty('--grid-offset-y', `${grid.offsetY}px`);
  }

  // Le curseur suit le contexte et l'outil (voir canvas-area.css).
  const stopWatching = [
    store.watch((s) => s.session.editorMode, (mode) => (canvas.dataset.mode = mode)),
    store.watch((s) => s.session.tool, (tool) => (canvas.dataset.tool = tool)),
    store.watch((s) => s.session.eyedropper, (picking) => canvas.classList.toggle('is-picking', picking)),
    store.watch((s) => s.project.present.format, placeFrame),
    store.watch(stageView, placeFrame),
  ];

  let observer: ResizeObserver | null = null;
  let stopWatchingPixelRatio: (() => void) | null = null;

  // ---------- Pointeur ----------
  function toStagePointer(event: PointerEvent): StagePointer {
    const rect = canvas.getBoundingClientRect();
    return {
      pointerId: event.pointerId,
      pointerType: event.pointerType === 'touch' || event.pointerType === 'pen' ? event.pointerType : 'mouse',
      shiftKey: event.shiftKey,
      pressure: event.pressure,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
  }

  canvas.addEventListener('pointerdown', (event) => {
    // Un seul doigt (ou le bouton principal) manipule la scène.
    if (!event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('is-dragging');
    bus.emit('stage:pointer:down', toStagePointer(event));
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    // Les échantillons regroupés par le navigateur donnent des traits plus fidèles au stylet.
    const samples = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
    for (const sample of samples.length > 0 ? samples : [event]) bus.emit('stage:pointer:move', toStagePointer(sample));
  });

  const release = (event: PointerEvent): void => {
    if (!canvas.classList.contains('is-dragging')) return;
    canvas.classList.remove('is-dragging');
    bus.emit('stage:pointer:up', toStagePointer(event));
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);

  // ---------- Clavier ----------
  canvas.addEventListener('keydown', (event) => {
    // Alt + flèche replie ou déplie les images IA de la timeline (v2.3).
    if (event.altKey) return;
    const step = event.shiftKey ? NUDGE_FINE_STEP : NUDGE_STEP;
    switch (event.key) {
      case 'ArrowDown':
        bus.emit('node:cycle', { direction: 1 });
        break;
      case 'ArrowUp':
        bus.emit('node:cycle', { direction: -1 });
        break;
      // y vers le haut : un angle positif tourne dans le sens antihoraire.
      case 'ArrowLeft':
        bus.emit('node:nudge', { radians: step });
        break;
      case 'ArrowRight':
        bus.emit('node:nudge', { radians: -step });
        break;
      case 'Escape':
        bus.emit('node:select', { nodeId: null });
        if (store.state.session.eyedropper) bus.emit('eyedropper:cancel');
        break;
      default:
        return;
    }
    event.preventDefault();
  });

  // ---------- Taille ----------
  function applySize(width: number, height: number): void {
    const pixelRatio = window.devicePixelRatio || 1;
    if (width === 0 || height === 0) return;
    placeFrame();
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    bus.emit('canvas:resize', { width, height, pixelRatio });
  }

  function measureFromCss(): void {
    const rect = canvas.getBoundingClientRect();
    const pixelRatio = window.devicePixelRatio || 1;
    applySize(Math.round(rect.width * pixelRatio), Math.round(rect.height * pixelRatio));
  }

  function onResize(entries: ResizeObserverEntry[]): void {
    const entry = entries[0];
    if (!entry) return;
    // Taille exacte en pixels physiques quand le navigateur la fournit (Chrome, Firefox).
    const devicePixels = entry.devicePixelContentBoxSize?.[0];
    if (devicePixels) {
      applySize(devicePixels.inlineSize, devicePixels.blockSize);
      return;
    }
    const box = entry.contentBoxSize[0];
    const pixelRatio = window.devicePixelRatio || 1;
    if (box) applySize(Math.round(box.inlineSize * pixelRatio), Math.round(box.blockSize * pixelRatio));
  }

  // Arrière-plan (v2.1) : une image déposée sur la scène, ou collée (Ctrl/⌘+V), devient l'arrière-plan.
  root.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    root.classList.add('is-dropping');
  });
  root.addEventListener('dragleave', () => root.classList.remove('is-dropping'));
  root.addEventListener('drop', (event) => {
    event.preventDefault();
    root.classList.remove('is-dropping');
    const file = imageFileOf(event.dataTransfer);
    if (file) bus.emit('asset:import', { file, source: 'device' });
  });
  const onPaste = (event: ClipboardEvent): void => {
    // Un collage dans un champ de saisie reste un collage de texte.
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable="true"]')) return;
    const file = imageFileOf(event.clipboardData);
    if (!file) return;
    event.preventDefault();
    bus.emit('asset:import', { file, source: 'device' });
  };
  document.addEventListener('paste', onPaste);
  stopWatching.push(() => document.removeEventListener('paste', onPaste));

  /** Suit les changements de `devicePixelRatio` (zoom, changement d'écran). */
  function watchPixelRatio(): () => void {
    let query: MediaQueryList | null = null;
    const listen = (): void => {
      query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      query.addEventListener('change', onChange, { once: true });
    };
    const onChange = (): void => {
      measureFromCss();
      listen();
    };
    listen();
    return () => query?.removeEventListener('change', onChange);
  }

  return {
    mount(parent) {
      parent.append(root);
      observer = new ResizeObserver(onResize);
      try {
        observer.observe(canvas, { box: 'device-pixel-content-box' });
      } catch {
        observer.observe(canvas, { box: 'content-box' });
      }
      stopWatchingPixelRatio = watchPixelRatio();
    },
    destroy() {
      stopWatching.forEach((stop) => stop());
      observer?.disconnect();
      stopWatchingPixelRatio?.();
      root.remove();
    },
  };
}
