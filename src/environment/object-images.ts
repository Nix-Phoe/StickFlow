// Images des objets du projet affiché (v2.4), gardées décodées tant que le projet les utilise : le
// rendu les lit sans attendre. Navigateur uniquement ; le décodage est injecté pour les tests.

import type { Project } from '../core/types';
import { objectAssetIds } from '../model/scene-object';
import type { AssetLookup } from '../render/sprites';
import type { AssetStore } from '../storage/asset-store';

export interface ObjectImages {
  /** Image prête à dessiner, ou `null`. */
  get: AssetLookup;
  /** Décode les images des objets de `project` et libère celles qui n'y sont plus. */
  sync(project: Pick<Project, 'objects'>): Promise<void>;
  onChange(listener: () => void): () => void;
  destroy(): void;
}

// Alpha prémultiplié : c'est ce qu'attendent les textures WebGL, qui ne convertissent pas un ImageBitmap.
const decodeImage = (blob: Blob): Promise<ImageBitmap> => createImageBitmap(blob, { premultiplyAlpha: 'premultiply' });

export function createObjectImages(assets: Pick<AssetStore, 'get'>, decode: (blob: Blob) => Promise<ImageBitmap> = decodeImage): ObjectImages {
  const ready = new Map<string, ImageBitmap>();
  const pending = new Map<string, Promise<void>>();
  const listeners = new Set<() => void>();
  let wanted = new Set<string>();

  async function load(id: string): Promise<void> {
    try {
      const asset = await assets.get(id);
      const image = asset ? await decode(asset.blob) : null;
      if (!image) return;
      // L'objet a pu être supprimé pendant le décodage.
      if (!wanted.has(id)) return image.close();
      ready.set(id, image);
      listeners.forEach((listener) => listener());
    } catch (error) {
      console.error(`[objects] Image ${id} illisible :`, error);
    } finally {
      pending.delete(id);
    }
  }

  function release(id: string): void {
    ready.get(id)?.close();
    ready.delete(id);
  }

  return {
    get: (id) => ready.get(id) ?? null,
    async sync(project) {
      wanted = new Set(objectAssetIds(project));
      for (const id of [...ready.keys()]) if (!wanted.has(id)) release(id);
      for (const id of wanted) if (!ready.has(id) && !pending.has(id)) pending.set(id, load(id));
      await Promise.all([...wanted].map((id) => pending.get(id)));
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      wanted = new Set();
      listeners.clear();
      for (const id of [...ready.keys()]) release(id);
    },
  };
}
