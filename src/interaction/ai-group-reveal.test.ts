import { describe, expect, it } from 'vitest';

import { createEventBus } from '../core/events';
import { connectIntents } from '../core/intents';
import { sequenceOf } from '../core/selectors';
import { createInitialState, Store } from '../core/store';
import { createDefaultSkeleton, sortSkeleton } from '../model/skeleton';
import { connectAiGroupReveal } from './ai-group-reveal';

function setup() {
  const bus = createEventBus();
  const store = new Store(createInitialState('Test', sortSkeleton(createDefaultSkeleton())));
  connectIntents(bus, store);
  connectAiGroupReveal({ bus, store });
  const groupId = store.state.project.present.keyframes[0]?.id ?? '';
  const collapsed = () => store.state.project.present.ui.collapsedAiGroups[groupId] ?? store.state.project.present.ui.aiGroupsDefault === 'collapsed';
  return { bus, store, groupId, collapsed };
}

describe('connectAiGroupReveal', () => {
  it('unfolds a folded group when an action makes one of its frames active', () => {
    const { bus, store, collapsed } = setup();
    expect(collapsed()).toBe(true);
    // Une frame générée devient active par une autre voie que la timeline (annuler, sélection par position…).
    store.update((s) => ({ session: { ...s.session, activeFrameId: sequenceOf(s)[2]?.id ?? null } }));
    expect(collapsed()).toBe(false);
    expect(bus).toBeDefined();
  });

  it('keeps the group folded while the playhead goes through it', () => {
    const { bus, collapsed } = setup();
    bus.emit('playback:play');
    bus.emit('playback:frame', { index: 2 });
    expect(collapsed()).toBe(true);
    bus.emit('playback:pause');
    expect(collapsed()).toBe(true);
  });
});
