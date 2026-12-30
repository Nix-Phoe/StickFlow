// Textes de l'interface, dans la langue choisie (Réglages). Les composants gardent une référence
// sur une section (`const t = strings.panel`) : changer de langue remplace donc les textes en place,
// sans remplacer les objets. Un composant déjà affiché doit être reconstruit pour les montrer.

import type { Language } from '../core/home-state';
import { en } from './locales/en';
import { fr } from './locales/fr';

/** Même structure que `T`, avec des textes quelconques à la place des textes français exacts. */
type Texts<T> = T extends string ? string : T extends (...args: infer A) => string ? (...args: A) => string : { [K in keyof T]: Texts<T[K]> };

/** Structure des textes, donnée par le français : une langue à laquelle il en manque un ne compile pas. */
export type Strings = Texts<typeof fr>;

const LOCALES: Record<Language, Strings> = { fr, en };

/** Nom de chaque langue, dans cette langue : reconnaissable quelle que soit celle de l'app. */
export const LANGUAGE_NAMES: Record<Language, string> = { fr: 'Français', en: 'English' };

type Tree = Record<string, unknown>;
const isTree = (value: unknown): value is Tree => typeof value === 'object' && value !== null;

/** Recopie `source` dans `target`, en gardant les objets déjà présents. */
function overwrite(target: Tree, source: Tree): Tree {
  for (const [key, value] of Object.entries(source)) {
    if (!isTree(value)) target[key] = value;
    else target[key] = overwrite(isTree(target[key]) ? target[key] : Array.isArray(value) ? ([] as unknown as Tree) : {}, value);
  }
  return target;
}

export const strings = overwrite({}, fr) as unknown as Strings;

let current: Language = 'fr';

/** Langue des textes, aussi utilisée pour les dates et les nombres (`Intl`). */
export const currentLanguage = (): Language => current;

export function setLanguage(language: Language): void {
  current = language;
  overwrite(strings as unknown as Tree, LOCALES[language]);
}
