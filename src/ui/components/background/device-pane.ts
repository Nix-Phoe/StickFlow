import type { Component } from '../../component';
import { h } from '../../dom';
import { icon } from '../../icons';
import { strings } from '../../strings';
import { createDropZone } from '../../controls/drop-zone';
import { gridKeyboard, type BackgroundContext } from './context';

const t = strings.background;
/** Types proposés par le sélecteur de fichiers (le contenu est revérifié à l'import). */
export const IMAGE_ACCEPT = 'image/png, image/jpeg, image/webp';

/**
 * Onglet Appareil : « Choisir une image » (galerie et appareil photo sur mobile), glisser-déposer
 * sur l'onglet, et les 8 images récentes à réappliquer. Le collage (Ctrl/⌘+V) et le dépôt sur la
 * scène sont gérés par la zone de la scène.
 */
export function createDevicePane({ bus, store }: BackgroundContext): Component {
  const dropZone = createDropZone({
    label: t.choose,
    accept: IMAGE_ACCEPT,
    action: 'asset:import',
    hints: [t.dropHint, t.formatsHint],
    onFile: (file) => bus.emit('asset:import', { file, source: 'device' }),
  });

  const recents = h('div', { class: 'background-grid background-grid--recents', role: 'group', 'aria-labelledby': 'background-recents' });
  gridKeyboard(recents);
  const empty = h('p', { class: 'background-pane__hint' }, [t.noRecents]);
  const root = h('div', { class: 'background-pane' }, [
    dropZone.element,
    h('h4', { class: 'editor-panel__section-title', id: 'background-recents' }, [t.recents]),
    recents,
    empty,
  ]);

  function renderRecents(): void {
    const { recentAssets } = store.state.session;
    const background = store.state.project.present.environment.background;
    const current = background?.type === 'image' ? background.assetId : null;
    recents.replaceChildren(
      ...recentAssets.map((asset, i) => {
        const button = h('button', { type: 'button', class: 'background-tile background-tile--recent', 'aria-pressed': String(asset.id === current), 'data-action': 'asset:apply' }, [
          asset.thumbnail ? h('img', { class: 'background-tile__image', src: asset.thumbnail, alt: t.recent(i + 1) }) : h('span', { 'aria-label': t.recent(i + 1) }, [icon('image')]),
        ]);
        button.addEventListener('click', () => bus.emit('asset:apply', { assetId: asset.id }));
        return button;
      }),
    );
    empty.hidden = recentAssets.length > 0;
  }

  const stops = [
    store.watch((s) => s.session.recentAssets, renderRecents),
    store.watch((s) => s.project.present.environment.background, renderRecents),
    store.watch(
      (s) => s.session.assetImport.status === 'busy',
      (busy) => {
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
