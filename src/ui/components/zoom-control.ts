import '../styles/components/zoom-control.css';

import { stageView } from '../../core/selectors';
import { resolveView, ZOOM_LIMITS, type ScreenSize } from '../../render/viewport';
import type { Component, ComponentContext } from '../component';
import { createIconButton } from '../controls/icon-button';
import { createMenu } from '../controls/menu';
import { h } from '../dom';
import { strings } from '../strings';

const t = strings.zoom;

/**
 * Contrôle de zoom discret en bas à droite de la scène (v2.3), en matériau translucide : outil Main,
 * −, pourcentage (menu : Ajuster à l'écran, 100 %, 200 %, Zoomer sur la sélection, Ajuster pendant la
 * lecture ; double-clic : ajuster), +. Raccourcis : Ctrl/⌘ + 0 ajuster, Ctrl/⌘ + 1 100 %,
 * Ctrl/⌘ + + / −, Maj + 2 zoomer sur la sélection. Le zoom ne touche ni au Projet ni à l'export.
 */
export function createZoomControl({ bus, store }: ComponentContext): Component {
  const cleanups: Array<() => void> = [];
  /** Taille de la scène en pixels CSS, pour lire le zoom réel de « Ajuster » ; inconnue avant la mise en page. */
  let size: ScreenSize | null = null;
  const command = isApple() ? '⌘' : 'Ctrl+';

  const hand = createIconButton({
    icon: 'hand',
    label: t.hand,
    action: 'view:options',
    onClick: () => bus.emit('view:options', { hand: !store.state.session.viewOptions.hand }),
  });
  const zoomOut = createIconButton({
    icon: 'zoomOut',
    label: t.zoomOut,
    action: 'view:zoom',
    onClick: () => bus.emit('view:zoom', { step: -1, animate: true }),
  });
  const zoomIn = createIconButton({
    icon: 'zoomIn',
    label: t.zoomIn,
    action: 'view:zoom',
    onClick: () => bus.emit('view:zoom', { step: 1, animate: true }),
  });
  const percent = h('span', { class: 'zoom-control__percent' });
  const menu = createMenu({
    label: t.menu(''),
    className: 'zoom-control__menu',
    button: { content: [percent], className: 'zoom-control__percent-button' },
    items: [
      { label: t.fit, icon: 'fit', action: 'view:fit', hint: `${command}0`, onSelect: () => bus.emit('view:fit', { animate: true }) },
      { label: t.actual, icon: 'zoomIn', action: 'view:zoom', hint: `${command}1`, onSelect: () => bus.emit('view:zoom', { zoom: 1, animate: true }) },
      { label: t.double, icon: 'zoomIn', action: 'view:zoom', onSelect: () => bus.emit('view:zoom', { zoom: 2, animate: true }) },
      { label: t.selection, icon: 'select', action: 'view:selection', hint: 'Maj+2', onSelect: () => bus.emit('view:selection') },
      {
        label: t.fitDuringPlayback,
        icon: 'check',
        action: 'view:options',
        checked: () => store.state.session.viewOptions.fitDuringPlayback,
        onSelect: () => bus.emit('view:options', { fitDuringPlayback: !store.state.session.viewOptions.fitDuringPlayback }),
      },
    ],
  });
  // Double-clic sur le pourcentage : retour à « Ajuster à l'écran ».
  menu.button.addEventListener('dblclick', () => {
    menu.close();
    bus.emit('view:fit', { animate: true });
  });

  const root = h('div', { class: 'zoom-control', role: 'toolbar', 'aria-label': t.control }, [hand, zoomOut, menu.element, zoomIn]);

  function render(): void {
    // Pas de pourcentage tant que la taille de la scène n'est pas connue (il serait faux).
    root.hidden = size === null;
    if (!size) return;
    const view = resolveView(stageView(store.state), size, store.state.project.present.format);
    const label = t.percent(view.zoom);
    percent.textContent = label;
    menu.button.setAttribute('aria-label', t.menu(label));
    menu.button.title = t.menu(label);
    zoomOut.disabled = view.zoom <= ZOOM_LIMITS.min + 1e-6;
    zoomIn.disabled = view.zoom >= ZOOM_LIMITS.max - 1e-6;
    const handOn = store.state.session.viewOptions.hand;
    hand.setAttribute('aria-pressed', String(handOn));
  }

  // Raccourcis de zoom, partout dans l'éditeur sauf dans un champ de saisie. Les touches sont lues par
  // leur position (code) : Maj + 2 et Ctrl + 0 / 1 marchent aussi sur un clavier AZERTY.
  const onKeydown = (event: KeyboardEvent): void => {
    if (isEditable(event.target) || event.altKey) return;
    const mod = event.ctrlKey || event.metaKey;
    let handled = true;
    if (mod && !event.shiftKey && (event.code === 'Digit0' || event.code === 'Numpad0')) bus.emit('view:fit', { animate: true });
    else if (mod && !event.shiftKey && (event.code === 'Digit1' || event.code === 'Numpad1')) bus.emit('view:zoom', { zoom: 1, animate: true });
    else if (mod && (event.key === '+' || event.key === '=' || event.code === 'NumpadAdd')) bus.emit('view:zoom', { step: 1, animate: true });
    else if (mod && (event.key === '-' || event.key === '_' || event.code === 'NumpadSubtract')) bus.emit('view:zoom', { step: -1, animate: true });
    else if (!mod && event.shiftKey && event.code === 'Digit2') bus.emit('view:selection');
    else handled = false;
    // Empêche aussi le zoom de la page du navigateur.
    if (handled) event.preventDefault();
  };
  document.addEventListener('keydown', onKeydown);

  cleanups.push(
    () => document.removeEventListener('keydown', onKeydown),
    () => menu.destroy(),
    bus.on('canvas:resize', ({ width, height, pixelRatio }) => {
      size = { width: width / pixelRatio, height: height / pixelRatio };
      render();
    }),
    store.watch(stageView, render),
    store.watch((s) => s.project.present.format, render),
    store.watch((s) => s.session.viewOptions, render),
  );

  return {
    mount(parent) {
      parent.append(root);
      render();
    },
    destroy() {
      cleanups.forEach((cleanup) => cleanup());
      root.remove();
    },
  };
}

function isApple(): boolean {
  return /Mac|iPhone|iPad/.test(navigator.userAgent);
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}
