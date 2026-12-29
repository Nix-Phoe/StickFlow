import '../styles/components/canvas-area.css';

import type { StagePointer } from '../../core/events';
import { stageView } from '../../core/selectors';
import { NUDGE_FINE_STEP, NUDGE_STEP, OBJECT_NUDGE_FINE_STEP, OBJECT_NUDGE_STEP } from '../../interaction';
import { createStageGestures, type GesturePointer } from '../../interaction/stage-gestures';
import { gridSpacing, resolveView, sceneToScreen } from '../../render/viewport';
import type { Component, ComponentContext } from '../component';
import { h, ids } from '../dom';
import { strings } from '../strings';
import { imageFileOf, imageName } from '../transfer';

/** Molette : une « ligne » en pixels, et vitesse du zoom (bornée pour qu'un cran de souris reste doux). */
const WHEEL_LINE_PX = 16;
const WHEEL_ZOOM_SPEED = 0.01;
const WHEEL_ZOOM_CLAMP = 25;

/** Sens des flèches pour un objet (y vers le haut dans la scène). */
const OBJECT_KEYS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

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
    store.watch((s) => s.session.viewOptions.hand, (hand) => canvas.classList.toggle('is-hand', hand)),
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

  // Un doigt (ou la souris, le stylet) édite ; deux doigts zooment et déplacent la vue (v2.3).
  const gestures = createStageGestures<StagePointer>({
    editDown: (pointer) => {
      canvas.classList.add('is-dragging');
      bus.emit('stage:pointer:down', pointer);
    },
    editMove: (pointer) => bus.emit('stage:pointer:move', pointer),
    editUp: (pointer) => {
      canvas.classList.remove('is-dragging');
      bus.emit('stage:pointer:up', pointer);
    },
    pan: (dx, dy) => bus.emit('view:pan', { dx, dy }),
    zoom: (factor, at) => bus.emit('view:zoom', { factor, at }),
    fit: () => bus.emit('view:fit', { animate: true }),
  });
  const gesturePointer = (event: PointerEvent, pointer: StagePointer): GesturePointer => ({
    id: event.pointerId,
    type: pointer.pointerType ?? 'mouse',
    button: event.button,
    x: pointer.x,
    y: pointer.y,
  });
  /** Espace maintenu au-dessus de la scène : un glisser déplace la vue. */
  let spaceHeld = false;
  let hovering = false;

  canvas.addEventListener('pointerdown', (event) => {
    // Bouton principal (édition, ou déplacement en mode Main / Espace) ou clic molette (déplacement).
    if (event.button !== 0 && event.button !== 1) return;
    if (event.button === 1) event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    const pointer = toStagePointer(event);
    const pan = spaceHeld || store.state.session.viewOptions.hand;
    if (pan || event.button === 1) canvas.classList.add('is-panning');
    gestures.down(gesturePointer(event, pointer), pointer, pan);
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    // Les échantillons regroupés par le navigateur donnent des traits plus fidèles au stylet.
    const samples = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
    for (const sample of samples.length > 0 ? samples : [event]) {
      const pointer = toStagePointer(sample);
      gestures.move(gesturePointer(sample, pointer), pointer);
    }
  });

  const release = (event: PointerEvent): void => {
    const pointer = toStagePointer(event);
    gestures.up(gesturePointer(event, pointer), pointer);
    canvas.classList.remove('is-panning');
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);
  canvas.addEventListener('pointerenter', () => (hovering = true));
  canvas.addEventListener('pointerleave', () => (hovering = false));

  // Molette : Ctrl/⌘ (ou le pincement d'un pavé tactile, reçu avec ctrlKey) zoome vers le curseur ;
  // seule, elle fait défiler la vue verticalement ; avec Maj, horizontalement.
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const unit = event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? rect.height : 1;
      const dx = event.deltaX * unit;
      const dy = event.deltaY * unit;
      if (event.ctrlKey || event.metaKey) {
        const delta = Math.max(-WHEEL_ZOOM_CLAMP, Math.min(WHEEL_ZOOM_CLAMP, dy));
        bus.emit('view:zoom', { factor: Math.exp(-delta * WHEEL_ZOOM_SPEED), at: { x: event.clientX - rect.left, y: event.clientY - rect.top } });
      } else if (event.shiftKey) bus.emit('view:pan', { dx: -(dy || dx), dy: 0 });
      else bus.emit('view:pan', { dx: -dx, dy: -dy });
    },
    { passive: false },
  );
  // Safari (iOS) : le pincement ne doit pas zoomer la page sur la scène (le reste de l'app garde le zoom).
  canvas.addEventListener('gesturestart', (event) => event.preventDefault());

  // Espace maintenu au-dessus de la scène : glisser déplace la vue. Relâché sans avoir déplacé la vue,
  // il bascule lecture / pause comme ailleurs. Les boutons et les champs gardent leur Espace.
  const onSpaceDown = (event: KeyboardEvent): void => {
    if (event.code !== 'Space' || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!hovering && !spaceHeld) return;
    const target = event.target;
    if (target instanceof HTMLButtonElement || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
    if (target instanceof HTMLElement && target.isContentEditable) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat || spaceHeld) return;
    spaceHeld = true;
    gestures.panned();
    canvas.dataset.pan = 'ready';
  };
  const onSpaceUp = (event: KeyboardEvent): void => {
    if (event.code !== 'Space' || !spaceHeld) return;
    spaceHeld = false;
    delete canvas.dataset.pan;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!gestures.panned()) bus.emit('playback:toggle');
  };
  window.addEventListener('keydown', onSpaceDown, true);
  window.addEventListener('keyup', onSpaceUp, true);

  // ---------- Clavier ----------
  canvas.addEventListener('keydown', (event) => {
    // Alt + flèche replie ou déplie les images IA de la timeline (v2.3).
    if (event.altKey) return;
    // Un objet sélectionné (v2.4) : les flèches le déplacent, Échap le désélectionne.
    if (store.state.session.selectedObjectId) {
      const by = event.shiftKey ? OBJECT_NUDGE_FINE_STEP : OBJECT_NUDGE_STEP;
      const [dx, dy] = OBJECT_KEYS[event.key] ?? [0, 0];
      if (dx !== 0 || dy !== 0) bus.emit('object:nudge', { dx: dx * by, dy: dy * by });
      else if (event.key === 'Escape') bus.emit('object:select', { objectId: null });
      else return;
      event.preventDefault();
      return;
    }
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

  // Une image déposée sur la scène, ou collée (Ctrl/⌘+V), suit le mode d'édition : arrière-plan (v2.1)
  // en mode Environnement, objet (v2.4) en mode Personnages ; « Mes images » s'ouvre alors, pour
  // montrer l'avancement et le message éventuel.
  function importImage(file: File): void {
    if (store.state.session.editorMode === 'environment') {
      bus.emit('asset:import', { file, source: 'device' });
      return;
    }
    bus.emit('panel:toggle', { open: true });
    bus.emit('objects:open', { open: true, tab: 'images' });
    bus.emit('object:import', { file, name: imageName(file, strings.objects.importedName) });
  }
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
    if (file) importImage(file);
  });
  const onPaste = (event: ClipboardEvent): void => {
    // Un collage dans un champ de saisie reste un collage de texte.
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable="true"]')) return;
    const file = imageFileOf(event.clipboardData);
    if (!file) return;
    event.preventDefault();
    importImage(file);
  };
  document.addEventListener('paste', onPaste);
  stopWatching.push(
    () => document.removeEventListener('paste', onPaste),
    () => window.removeEventListener('keydown', onSpaceDown, true),
    () => window.removeEventListener('keyup', onSpaceUp, true),
    () => gestures.reset(),
  );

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
