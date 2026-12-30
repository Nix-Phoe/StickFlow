// Pile de pages d'un onglet du panneau flottant (v2.1) : la page principale, et des sous-pages qui
// glissent par-dessus (navigation iOS). Styles : `.panel-stack` dans environment-tab.css.

import { h } from './dom';

export interface PanelStack<Page extends string> {
  element: HTMLElement;
  /** Affiche une page et y place le focus ; en revenant, le focus retourne sur la ligne qui l'avait ouverte. */
  show(page: Page | 'main'): void;
}

export interface PanelSubPage {
  element: HTMLElement;
  /** Contrôle de la page principale qui ouvre celle-ci. */
  opener: HTMLElement;
}

export function createPanelStack<Page extends string>(
  className: string,
  main: HTMLElement,
  subPages: Record<Page, PanelSubPage>,
  initial: Page | 'main',
): PanelStack<Page> {
  const pages = new Map<Page | 'main', HTMLElement>([['main', main]]);
  main.classList.add('panel-stack__page');
  for (const name of Object.keys(subPages) as Page[]) {
    const { element } = subPages[name];
    element.classList.add('panel-stack__page', 'panel-stack__page--sub');
    pages.set(name, element);
  }
  const element = h('div', { class: `${className} panel-stack` }, [...pages.values()]);
  let current = initial;

  function apply(): void {
    element.dataset.page = current;
    for (const [name, page] of pages) {
      page.inert = name !== current;
      page.classList.toggle('is-current', name === current);
    }
  }
  apply();

  return {
    element,
    show(page) {
      if (page === current) return;
      const previous = current;
      current = page;
      apply();
      if (page !== 'main') pages.get(page)?.querySelector<HTMLElement>('.background-page__back')?.focus();
      else if (previous !== 'main') subPages[previous].opener.focus();
    },
  };
}
