// Images du magasin d'assets utilisées par un projet : arrière-plan et objets. Toute suppression,
// tout export et toute copie passent par ici, pour ne jamais oublier une image encore utilisée. Pur.

import type { Project } from '../core/types';
import { objectAssetIds } from './scene-object';

/** Ids des images utilisées, sans doublon. */
export function projectAssetIds(project: Project): string[] {
  const { background } = project.environment;
  return [...new Set([...(background?.type === 'image' ? [background.assetId] : []), ...objectAssetIds(project)])];
}

/** Remplace les ids d'images (import d'un fichier « .stickflow ») ; un id absent de la table est gardé. */
export function withAssetIds(project: Project, ids: ReadonlyMap<string, string>): Project {
  const { background } = project.environment;
  const swap = (id: string): string => ids.get(id) ?? id;
  return {
    ...project,
    objects: project.objects.map((object) =>
      object.source.type === 'image' ? { ...object, source: { ...object.source, assetId: swap(object.source.assetId) } } : object,
    ),
    environment:
      background?.type === 'image'
        ? { ...project.environment, background: { ...background, assetId: swap(background.assetId) } }
        : project.environment,
  };
}
