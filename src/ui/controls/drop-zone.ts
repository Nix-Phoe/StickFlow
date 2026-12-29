import { h } from '../dom';
import { icon } from '../icons';
import { imageFileOf } from '../transfer';

export interface DropZoneOptions {
  label: string;
  /** Types proposés par le sélecteur de fichiers ; le contenu est revérifié à l'import. */
  accept: string;
  /** Événement émis (`data-action`). */
  action: string;
  hints: readonly string[];
  onFile: (file: File) => void;
}

export interface DropZoneControl {
  element: HTMLDivElement;
  setBusy(busy: boolean): void;
}

/** Zone d'import d'une image : un bouton (galerie et appareil photo sur mobile) et un glisser-déposer. */
export function createDropZone({ label, accept, action, hints, onFile }: DropZoneOptions): DropZoneControl {
  const input = h('input', { type: 'file', accept, class: 'visually-hidden', tabindex: -1, 'aria-hidden': 'true' });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) onFile(file);
    input.value = '';
  });
  const choose = h('button', { type: 'button', class: 'button-primary background-pane__choose', 'data-action': action }, [icon('upload'), label]);
  choose.addEventListener('click', () => input.click());

  const element = h('div', { class: 'background-drop' }, [choose, input, ...hints.map((hint) => h('p', { class: 'background-pane__hint' }, [hint]))]);
  element.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    element.classList.add('is-dragging');
  });
  element.addEventListener('dragleave', () => element.classList.remove('is-dragging'));
  element.addEventListener('drop', (event) => {
    event.preventDefault();
    element.classList.remove('is-dragging');
    const file = imageFileOf(event.dataTransfer);
    if (file) onFile(file);
  });

  return { element, setBusy: (busy) => (choose.disabled = busy) };
}
