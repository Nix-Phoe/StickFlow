import '../../styles/components/background-page.css';
import '../../styles/components/objects.css';

import { OBJECT_TABS, type ObjectTab } from '../../../core/session';
import { BUILTIN_OBJECT_IDS, type AssetSummary, type BuiltinObjectId } from '../../../core/types';
import { BUILTIN_OBJECTS, type ObjectCategory } from '../../../model/builtin-objects';
import { uniqueName } from '../../../model/new-project';
import type { Component, ComponentContext } from '../../component';
import { createDropZone } from '../../controls/drop-zone';
import { createSegmented } from '../../controls/segmented';
import { h } from '../../dom';
import { icon } from '../../icons';
import { strings } from '../../strings';
import { imageName } from '../../transfer';
import { gridKeyboard } from '../background/context';
import { paintObjectThumb } from './object-thumb';

const t = strings.objects;
/** Côté des vignettes, en pixels du canvas. */
const TILE_SIDE = 160;

/**
 * Sous-page « Ajouter un objet » du panneau Personnages (v2.4, navigation iOS) : un onglet par
 * catégorie d'objets intégrés, et « Mes images » (PNG de l'appareil et images récentes). Un clic
 * ajoute l'objet au centre de la vue ; la page reste ouverte pour en ajouter d'autres. L'ajout,
 * les avertissements et les erreurs sont annoncés (`aria-live`).
 */
export function createObjectPage({ bus, store }: ComponentContext): Component {
  const back = h('button', { type: 'button', class: 'background-page__back', 'data-action': 'objects:open' }, [icon('back'), strings.background.back]);
  back.addEventListener('click', () => bus.emit('objects:open', { open: false }));
  const header = h('header', { class: 'background-page__header' }, [back, h('h3', { class: 'background-page__title', id: 'object-page-title' }, [t.add])]);

  const tabs = createSegmented<ObjectTab>({
    label: t.tabsLabel,
    action: 'objects:open',
    options: OBJECT_TABS.map((value) => ({ value, label: t.tabs[value] })),
    value: store.state.session.objectPage.tab,
    onChange: (tab) => {
      status.textContent = '';
      bus.emit('objects:open', { open: true, tab });
    },
  });
  const status = h('p', { class: 'background-page__status', role: 'status', 'aria-live': 'polite' });
  const error = h('p', { class: 'background-page__error', role: 'alert' });

  /** « Épée », puis « Épée 2 »… */
  const freeName = (name: string): string => uniqueName(name, store.state.project.present.objects.map((o) => o.name));

  // ---------- Objets intégrés ----------
  function builtinTile(id: BuiltinObjectId): HTMLButtonElement {
    const canvas = h('canvas', { class: 'object-tile__preview', width: TILE_SIDE, height: TILE_SIDE, 'aria-hidden': 'true' });
    paintObjectThumb(canvas, { type: 'builtin', id }, () => null);
    const name = t.builtins[id];
    const button = h('button', { type: 'button', class: 'background-tile object-tile', 'data-action': 'object:add', 'data-object': id }, [
      canvas,
      h('span', { class: 'background-tile__label' }, [name]),
    ]);
    button.addEventListener('click', () => {
      const added = freeName(name);
      bus.emit('object:add', { source: { type: 'builtin', id }, name: added });
      status.textContent = t.added(added);
    });
    return button;
  }

  function builtinPane(category: ObjectCategory): HTMLElement {
    const ids = BUILTIN_OBJECT_IDS.filter((id) => BUILTIN_OBJECTS[id].category === category);
    const grid = h('div', { class: 'background-grid object-grid', role: 'group', 'aria-label': t.tabs[category] }, ids.map(builtinTile));
    gridKeyboard(grid);
    return h('div', { class: 'background-pane' }, [grid]);
  }

  // ---------- Mes images ----------
  const dropZone = createDropZone({
    label: t.choose,
    accept: 'image/png',
    action: 'object:import',
    hints: [t.dropHint, t.formatsHint],
    onFile: (file) => bus.emit('object:import', { file, name: freeName(imageName(file, t.importedName)) }),
  });
  const recents = h('div', { class: 'background-grid object-grid', role: 'group', 'aria-labelledby': 'object-recents' });
  gridKeyboard(recents);
  const empty = h('p', { class: 'background-pane__hint' }, [t.noRecents]);
  const imagesPane = h('div', { class: 'background-pane' }, [
    dropZone.element,
    h('h4', { class: 'editor-panel__section-title', id: 'object-recents' }, [strings.background.recents]),
    recents,
    empty,
  ]);

  function recentTile(asset: AssetSummary, index: number): HTMLButtonElement {
    const label = strings.background.recent(index + 1);
    const button = h('button', { type: 'button', class: 'background-tile object-tile', 'aria-label': label, 'data-action': 'object:add-image' }, [
      asset.thumbnail ? h('img', { class: 'object-tile__preview', src: asset.thumbnail, alt: '' }) : icon('image'),
    ]);
    button.addEventListener('click', () => {
      const added = freeName(t.importedName);
      bus.emit('object:add-image', { assetId: asset.id, name: added });
      status.textContent = t.added(added);
    });
    return button;
  }

  const panes: Record<ObjectTab, HTMLElement> = {
    weapons: builtinPane('weapons'),
    sport: builtinPane('sport'),
    accessories: builtinPane('accessories'),
    images: imagesPane,
  };

  const root = h('section', { class: 'background-page', 'aria-labelledby': 'object-page-title' }, [
    header,
    tabs.element,
    status,
    error,
    ...OBJECT_TABS.map((tab) => panes[tab]),
  ]);
  // Échap revient à la page principale de l'onglet avant de fermer le panneau.
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    bus.emit('objects:open', { open: false });
  });

  let importing = false;
  const stops = [
    store.watch(
      (s) => s.session.objectPage,
      ({ open, tab }) => {
        tabs.setValue(tab);
        for (const name of OBJECT_TABS) panes[name].hidden = name !== tab;
        if (!open) status.textContent = '';
      },
    ),
    store.watch(
      (s) => s.session.recentObjectAssets,
      (assets) => {
        recents.replaceChildren(...assets.map(recentTile));
        empty.hidden = assets.length > 0;
      },
    ),
    store.watch(
      (s) => s.session.assetImport,
      (state) => {
        const busy = state.status === 'busy';
        if (busy) status.textContent = strings.background.importing;
        else if (importing) status.textContent = state.warning ? t.opaque : state.status === 'idle' ? t.imported : '';
        importing = busy;
        status.classList.toggle('is-warning', state.warning !== undefined);
        error.textContent = state.status === 'error' && state.error ? strings.background.errors[state.error] : '';
        error.hidden = error.textContent === '';
        dropZone.setBusy(busy);
        root.setAttribute('aria-busy', String(busy));
      },
    ),
  ];

  return {
    mount(parent) {
      parent.append(root);
    },
    destroy() {
      stops.forEach((stop) => stop());
      root.remove();
    },
  };
}
