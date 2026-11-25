// Dépliage automatique (v2.3) : quand une action (annuler, rétablir, sélection par position…) rend
// active une frame d'un groupe d'images IA replié, le groupe se déplie pour la montrer. Pendant la
// lecture, la tête de lecture traverse les groupes repliés sans les déplier (la puce montre sa
// position). Sans DOM : observe le store, émet sur le bus.

import type { AppEventBus } from '../core/events';
import { activeFrame, sequenceOf } from '../core/selectors';
import type { Store } from '../core/store';
import { aiGroupOf, isGroupCollapsed } from '../model/ai-groups';

export function connectAiGroupReveal({ bus, store }: { bus: AppEventBus; store: Store }): () => void {
  return store.watch(
    (s) => s.session.activeFrameId,
    () => {
      if (store.state.session.isPlaying) return;
      const active = activeFrame(store.state);
      const group = active ? aiGroupOf(sequenceOf(store.state), active.index) : null;
      if (group && isGroupCollapsed(store.state.project.present.ui, group.id)) {
        bus.emit('aiGroup:toggle', { groupId: group.id, collapsed: false });
      }
    },
  );
}
