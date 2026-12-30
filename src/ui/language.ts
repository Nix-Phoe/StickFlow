// Langue de l'interface (v2.5) : les textes, et la langue annoncée de la page (lecteurs d'écran, césures).
import type { Language } from '../core/home-state';
import { setLanguage } from './strings';

export function applyLanguage(language: Language): void {
  setLanguage(language);
  document.documentElement.lang = language;
}
