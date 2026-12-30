// Import des images d'arrière-plan (v2.1), sans DOM : `asset:import` (appareil, banque d'images,
// adresse) → vérification → traitement (injecté) → magasin d'assets → nouvel arrière-plan ;
// `asset:apply` réapplique une image récente. `object:import` et `object:add-image` font de même
// pour un objet (v2.4), avec un avertissement si l'image n'a aucun pixel transparent. Les erreurs vont dans la Session (et `asset:error`).

import type { AppEventBus } from '../core/events';
import type { Store } from '../core/store';
import type { AssetErrorCode, AssetSource, AssetSummary, AssetUsage, ImageCredit } from '../core/types';
import type { VideoFormat } from '../core/formats';
import { imageBackground } from '../model/background';
import type { AssetStore } from '../storage/asset-store';
import { checkImageFile, SNIFF_BYTES, type ProcessedImage } from './image-import';

/** Décode, réduit et compresse une image vérifiée (navigateur : `processImage`). */
export type ProcessImage = (file: Blob, format: VideoFormat, usage: AssetUsage) => Promise<ProcessedImage>;

export interface AssetImporterOptions {
  bus: AppEventBus;
  store: Store;
  assets: AssetStore;
  process: ProcessImage;
}

export interface AssetImporter {
  /** Attend la fin des imports lancés (tests). */
  settled(): Promise<void>;
  disconnect(): void;
}

export function connectAssetImporter({ bus, store, assets, process }: AssetImporterOptions): AssetImporter {
  let queue: Promise<void> = Promise.resolve();
  /** Les imports passent un par un, dans l'ordre. */
  const run = (task: () => Promise<void>): void => {
    queue = queue.then(task).catch((error: unknown) => console.error('[assets]', error));
  };
  const setImport = (status: 'idle' | 'busy' | 'error', error: AssetErrorCode | null = null, warning?: 'opaque'): void =>
    store.update((s) => ({ session: { ...s.session, assetImport: { status, error, warning } } }));
  const refreshRecents = async (): Promise<void> => {
    const [recentAssets, recentObjectAssets] = await Promise.all([assets.recent('background'), assets.recent('object')]);
    store.update((s) => ({ session: { ...s.session, recentAssets, recentObjectAssets } }));
  };
  const fail = (code: AssetErrorCode): void => {
    setImport('error', code);
    bus.emit('asset:error', { code });
  };

  /** Vérifie, traite et garde l'image ; `null` si elle est refusée (l'erreur est alors affichée). */
  async function keep(file: Blob, usage: AssetUsage, source: AssetSource, credit?: ImageCredit): Promise<{ asset: AssetSummary; opaque: boolean } | null> {
    const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());
    const problem = checkImageFile(file, head, usage);
    if (problem) {
      fail(problem);
      return null;
    }
    let processed: ProcessedImage;
    try {
      processed = await process(file, store.state.project.present.format, usage);
    } catch {
      fail('unreadable');
      return null;
    }
    const { opaque = false, ...image } = processed;
    return { asset: await assets.add({ ...image, source, usage, ...(credit ? { credit } : {}) }), opaque };
  }

  async function importBackground(file: Blob, source: AssetSource, credit?: ImageCredit): Promise<void> {
    const kept = await keep(file, 'background', source, credit);
    if (!kept) return;
    bus.emit('background:set', { background: imageBackground(kept.asset.id, credit) });
    setImport('idle');
    await refreshRecents();
  }

  const addObject = ({ id, width, height }: AssetSummary, name: string): void =>
    bus.emit('object:add', { source: { type: 'image', assetId: id, width, height }, name });

  async function importObject(file: Blob, name: string): Promise<void> {
    const kept = await keep(file, 'object', 'device');
    if (!kept) return;
    addObject(kept.asset, name);
    setImport('idle', null, kept.opaque ? 'opaque' : undefined);
    await refreshRecents();
  }

  const stops = [
    bus.on('asset:import', ({ file, source, credit }) => {
      setImport('busy');
      run(() => importBackground(file, source, credit));
    }),
    bus.on('object:import', ({ file, name }) => {
      setImport('busy');
      run(() => importObject(file, name));
    }),
    bus.on('object:add-image', ({ assetId, name }) =>
      run(async () => {
        const asset = await assets.get(assetId);
        if (asset) {
          await assets.touch(assetId);
          addObject(asset, name);
          setImport('idle');
        }
        await refreshRecents();
      }),
    ),
    bus.on('asset:apply', ({ assetId }) =>
      run(async () => {
        const asset = (await assets.get(assetId)) ?? null;
        if (!asset) return refreshRecents();
        await assets.touch(assetId);
        bus.emit('background:set', { background: imageBackground(assetId, asset.credit) });
        await refreshRecents();
      }),
    ),
  ];
  run(refreshRecents);

  return {
    settled: () => queue,
    disconnect: () => stops.forEach((stop) => stop()),
  };
}
