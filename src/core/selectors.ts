// Lectures dérivées de l'état, partagées par l'interface, le rendu et les contrôleurs.

import { deriveSequence, type SequenceFrame } from '../model/sequence';
import type { AppState } from './store';
import { FIT_VIEW, type ViewState } from './types';

/** Séquence affichée et jouée (images clés + frames générées). Même tableau tant qu'elle ne change pas. */
export function sequenceOf(state: Readonly<AppState>): readonly SequenceFrame[] {
  return deriveSequence(state.project.present);
}

/** Vue de la scène (v2.3) : celle de la Session, ou « Ajuster » pendant la lecture si l'option est choisie. */
export function stageView(state: Readonly<AppState>): ViewState {
  const { session } = state;
  return session.isPlaying && session.viewOptions.fitDuringPlayback ? FIT_VIEW : session.view;
}

/** État d'enregistrement : jamais enregistré, à jour, ou modifié depuis. */
export function saveStatus(state: Readonly<AppState>): 'unsaved' | 'saved' | 'modified' {
  if (state.session.documentId === null) return 'unsaved';
  return state.project.present === state.session.savedProject ? 'saved' : 'modified';
}

/** Frame active et sa position dans la séquence (la première si l'id n'y est pas). */
export function activeFrame(state: Readonly<AppState>): { frame: SequenceFrame; index: number } | null {
  const sequence = sequenceOf(state);
  const found = sequence.findIndex((frame) => frame.id === state.session.activeFrameId);
  const index = found === -1 ? 0 : found;
  const frame = sequence[index];
  return frame ? { frame, index } : null;
}
