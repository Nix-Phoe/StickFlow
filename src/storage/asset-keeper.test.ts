import { describe, expect, it } from 'vitest';

import { testObject, testProject } from '../test/fixtures';
import { createAssetKeeper } from './asset-keeper';
import { createAssetStore } from './asset-store';
import { createMemoryStore } from './memory-store';

const project = testProject({ objects: [testObject('o', { source: { type: 'image', assetId: 'a1', width: 10, height: 10 } })] });

describe('createAssetKeeper', () => {
  it('puts back an image deleted elsewhere while the project was open', async () => {
    const assets = createAssetStore(createMemoryStore(), { newId: () => 'a1' });
    await assets.add({ blob: new Blob(['x']), width: 10, height: 10, mimeType: 'image/png', source: 'device', usage: 'object', thumbnail: null });
    const keeper = createAssetKeeper(assets);
    await keeper.remember(project);
    await assets.removeUnused(['a1'], new Set());
    expect(await assets.get('a1')).toBeNull();
    await keeper.restore(project);
    expect(await assets.get('a1')).toMatchObject({ width: 10, usage: 'object' });
  });

  it('leaves the store alone when nothing is missing', async () => {
    let added = 0;
    const store = createAssetStore(createMemoryStore(), { newId: () => 'a1' });
    await store.add({ blob: new Blob(['x']), width: 10, height: 10, mimeType: 'image/png', source: 'device', thumbnail: null });
    const keeper = createAssetKeeper({ get: store.get, add: (...args) => {
        added += 1;
        return store.add(...args);
      } });
    await keeper.remember(project);
    await keeper.restore(project);
    expect(added).toBe(0);
  });
});
