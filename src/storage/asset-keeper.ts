// Garde les images du projet ouvert (v2.4) : si l'une d'elles a disparu du magasin (un projet qui la
// partageait a été supprimé dans un autre onglet), elle y est remise avant l'enregistrement.

import type { Project } from '../core/types';
import { projectAssetIds } from '../model/project-assets';
import type { Asset, AssetStore } from './asset-store';

export interface AssetKeeper {
  /** Retient les images utilisées par `project` (une seule lecture par image). */
  remember(project: Project): Promise<void>;
  /** Remet dans le magasin, sous le même id, les images de `project` qui en ont disparu. */
  restore(project: Project): Promise<void>;
}

export function createAssetKeeper(assets: Pick<AssetStore, 'get' | 'add'>): AssetKeeper {
  // Les fichiers restent sur le disque : un Blob d'IndexedDB n'est qu'une référence.
  const kept = new Map<string, Asset>();
  return {
    async remember(project) {
      for (const id of projectAssetIds(project)) {
        if (kept.has(id)) continue;
        const asset = await assets.get(id);
        if (asset) kept.set(id, asset);
      }
    },
    async restore(project) {
      for (const id of projectAssetIds(project)) {
        const asset = kept.get(id);
        if (asset && !(await assets.get(id))) await assets.add(asset, { id });
      }
    },
  };
}
