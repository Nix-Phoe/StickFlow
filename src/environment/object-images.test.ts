import { describe, expect, it } from 'vitest';

import { testObject } from '../test/fixtures';
import type { Asset } from '../storage/asset-store';
import { createObjectImages } from './object-images';

const using = (...ids: string[]) => ({ objects: ids.map((assetId) => testObject(`o-${assetId}`, { source: { type: 'image', assetId, width: 4, height: 2 } })) });

function setup() {
  const closed: string[] = [];
  let reads = 0;
  const images = createObjectImages(
    {
      async get(id) {
        reads += 1;
        return id === 'gone' ? null : ({ id, blob: new Blob([id]) } as Asset);
      },
    },
    async (blob) => {
      const id = await blob.text();
      return { width: 4, height: 2, close: () => closed.push(id) } as ImageBitmap;
    },
  );
  return { images, closed, reads: () => reads };
}

describe('createObjectImages', () => {
  it('keeps every image of the project ready, however many there are', async () => {
    const { images, reads } = setup();
    let changes = 0;
    images.onChange(() => (changes += 1));
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    await images.sync(using(...ids));
    expect(ids.every((id) => images.get(id) !== null)).toBe(true);
    expect(changes).toBe(6);
    await images.sync(using(...ids));
    expect(reads()).toBe(6);
  });

  it('releases an image the project no longer uses', async () => {
    const { images, closed } = setup();
    await images.sync(using('a', 'b'));
    await images.sync(using('b'));
    expect(images.get('a')).toBeNull();
    expect(closed).toEqual(['a']);
  });

  it('drops an image removed while it was being decoded', async () => {
    const { images, closed } = setup();
    const first = images.sync(using('a'));
    await images.sync(using());
    await first;
    expect(images.get('a')).toBeNull();
    expect(closed).toEqual(['a']);
  });

  it('goes on without a missing image', async () => {
    const { images } = setup();
    await images.sync(using('gone', 'a'));
    expect(images.get('gone')).toBeNull();
    expect(images.get('a')).not.toBeNull();
  });
});
