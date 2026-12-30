# 0008 : objets animables, posés dans chaque image clé et dessinés par une source commune

- Statut : accepté (version 2.4)
- Contexte : ADR 0001 (historique par instantanés), ADR 0002 (images clés seules enregistrées), ADR 0005 (magasin d'assets), ADR 0007 (taille de la scène par transformation)

## Contexte

La version 2.4 ajoute des objets (épée, ballon, image PNG…) que l'on anime image clé par image clé. Un objet ressemble à un personnage (une pose par image clé, interpolée) et à une forme du décor (on le déplace, le tourne, le redimensionne), sans être ni l'un ni l'autre : il n'a pas de squelette, et le décor est le même dans toutes les frames.

Quatre questions se posent :

1. où ranger l'objet et sa pose ;
2. comment exprimer « devant ou derrière les personnages » ;
3. comment obtenir le même dessin en WebGL 2 et en Canvas 2D ;
4. comment ne jamais effacer une image encore utilisée.

## Décision

### 1. Une liste d'objets, et une pose par objet dans chaque image clé

```ts
type ObjectSource =
  | { type: 'builtin'; id: BuiltinObjectId }                                // 15 objets dessinés par le code
  | { type: 'image'; assetId: string; width: number; height: number };      // pixels, pour les proportions

interface SceneObject {            // identique dans toutes les frames
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  plane: 'back' | 'front';         // derrière ou devant tous les personnages
  source: ObjectSource;
}

interface ObjectPose {             // propre à chaque image clé
  position: Vec2;                  // centre, unités du monde
  rotation: number;                // radians
  scale: number;                   // 1 = taille de base ; proportions toujours gardées
  flipped: boolean;                // retourné horizontalement
}

interface Keyframe { id: string; poses: Record<string, FramePose>; objects: Record<string, ObjectPose> }
interface Project  { /* … */ objects: SceneObject[] }                      // peut être vide
```

- Le module Projet garantit une pose de chaque objet, et d'eux seuls, dans chaque image clé (comme pour les personnages).
- `SequenceFrame` gagne `objects`. La position, l'angle (plus court chemin) et la taille suivent la courbe de la Fluidité. La taille interpolée est bornée, car une spline peut dépasser ses points. Le retournement ne s'interpole pas : une frame générée garde celui de l'image clé qui la précède.
- Retourner donne l'image miroir **telle qu'on la voit** : `flipped` s'inverse et `rotation` change de signe. Sinon, retourner une épée symétrique inclinée ne montrerait rien.
- `poseKeyframe` et `insertKeyframe` acceptent aussi des poses d'objets : modifier un objet sur une frame générée la convertit par le même chemin (`poseFrame`), en une étape d'annulation. Un jeton `gesture` sépare deux gestes.
- « Copier / Coller la pose » et « + » emportent aussi les objets.

### 2. Deux plans, derrière et devant les personnages

L'ordre d'affichage est : objets `back`, personnages, objets `front` ; dans un plan, l'ordre de la liste. « Monter » et « Descendre » passent d'un plan à l'autre au bord du plan : les personnages comptent comme un seul bloc.

La pelure d'oignon dessine la frame précédente dans le même ordre, objets compris, en transparence.

### 3. Une source d'images commune, dessinée en rectangle texturé

- Un objet intégré est une fonction Canvas 2D (`src/objects/builtin/`), avec sa taille de base et ses **zones de saisie** : des capsules qui suivent son dessin, pour qu'un arc ne capte pas les clics dans son vide. Ses couleurs sont fixes et lisibles sur fond clair et sombre : la scène montre ce que montre l'export.
- `buildSceneLayers` produit une couche `sprites` (source, centre, taille, angle, miroir, opacité). WebGL 2 la dessine par un nouveau programme (rectangle tourné, texture avec mipmaps) ; `paintScene` la dessine en Canvas 2D (vignettes, cartes, export). La géométrie est calculée une seule fois.
- En Canvas 2D, un objet intégré est redessiné en vectoriel à la résolution demandée, donc net à l'export ; en WebGL, il est tracé une fois dans une texture (1024 px de long côté).
- `ObjectImages` garde décodées **toutes** les images du projet affiché. Le cache actuel (`asset-images.ts`) ferme les bitmaps au-delà de 4, ce qui ne convient pas à des images montrées ensemble. L'export et les vignettes attendent leur chargement.

### 4. Images personnelles : mêmes règles que l'arrière-plan, transparence gardée

- PNG seulement, reconnu à son contenu, 20 Mo au plus. Traitement dans le Worker existant : 2048 px de long côté au plus, WebP, ou **PNG** si le navigateur n'encode pas le WebP (l'arrière-plan passe alors en JPEG, qui perdrait la transparence). Vignette avec transparence.
- Le Worker dit si un pixel est transparent. Sinon, un avertissement non bloquant s'affiche et l'objet est ajouté quand même.
- Un asset gagne `usage: 'background' | 'object'` (absent = arrière-plan), pour que chaque sous-page ne propose que ses images récentes.
- **Une seule fonction dit quelles images un projet utilise** : `projectAssetIds(project)` (arrière-plan et objets), qui remplace `backgroundAssetIds` dans l'index, la suppression et les fichiers `.stickflow`. À l'import, les objets suivent eux aussi le nouvel id de leur image.
- Avant d'enregistrer, l'éditeur remet dans le magasin une image utilisée qui en aurait disparu (projet partageant l'image supprimé dans un autre onglet).

### 5. Fichier version 6

La migration de la version 5 ajoute `objects: []` au Projet et `objects: {}` à chaque image clé ; les versions 1 à 4 passent par les étapes existantes. L'archive `.stickflow` reste en version 1 : `usage` y est facultatif.

## Conséquences

- Les personnages, leur interpolation et le décor ne changent pas ; un projet sans objet se dessine comme avant.
- La « Taille de la scène » transforme aussi les objets (position et taille dans toutes les images clés) ; « Recentrer », l'avertissement de sortie du cadre et « Zoomer sur la sélection » en tiennent compte.
- Le `plane` et l'ordre d'un objet sont les mêmes dans toutes les frames : un objet ne passe pas de derrière à devant en cours d'animation.
- Une version plus ancienne de l'app refuse un fichier version 6, comme prévu pour tout fichier plus récent.
- À 800 % de zoom, un objet intégré peut paraître légèrement flou dans l'éditeur (texture) ; l'export reste net.
- Une image déposée ou collée sur la scène suit le mode d'édition : objet en mode Personnages, arrière-plan en mode Environnement. Jusqu'ici, elle devenait toujours l'arrière-plan.

## Options écartées

- **Un objet comme personnage à un seul nœud** : tout le code des squelettes, des parties et des zones de couleur devrait gérer ce cas, et un Projet pourrait ne contenir qu'une épée.
- **Un objet comme forme du décor** : le décor est statique ; le rendre animable changerait aussi les formes existantes.
- **Un ordre unique mêlant objets et personnages** : il permettrait de glisser une épée entre deux personnages, mais demande une liste commune dans l'onglet et un second ordre à garder cohérent avec `characters`. Les deux plans pourront être migrés vers cet ordre sans perte.
- **Largeur et hauteur libres** : elles déformeraient les objets et compliqueraient l'interpolation.
- **Des objets intégrés dessinés avec les capsules et les formes du shader** : trop limité (arc, ballon, raquette), et deux descriptions à garder identiques.
