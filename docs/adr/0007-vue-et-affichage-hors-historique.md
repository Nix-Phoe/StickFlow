# 0007 : la vue dans la Session, le repli dans le Projet hors historique, la taille de scène par transformation

- Statut : accepté (version 2.3)
- Contexte : ADR 0001 (historique par instantanés), ADR 0002 (images clés seules enregistrées), ADR 0003 (calque de dessin en tuiles)

## Contexte

La version 2.3 ajoute trois états qui ne se rangent pas d'eux-mêmes :

- le repli des groupes d'images IA dans la timeline, qu'on veut retrouver en rouvrant le projet ;
- le zoom et la position de la vue de l'éditeur ;
- la taille de la scène, que l'on change avec un point d'ancrage, en gardant ou non la taille du contenu en pixels.

## Décision

**Le repli est dans le Projet, hors historique.** Le Projet gagne `ui` (`collapsedAiGroups`, `aiGroupsDefault`), écrit dans le fichier version 5. Comme les couleurs récentes, il est appliqué à tous les instantanés (`updateUi`) : annuler ne replie ni ne déplie rien. Un groupe est désigné par l'id de l'image clé qui le précède, ce qui garde son état quand la Fluidité régénère ses frames ; une frame convertie en image clé donne à la seconde moitié l'état propre du groupe. Les états de groupes disparus sont retirés à l'écriture.

**La vue est dans la Session.** `session.view` vaut `{ zoom, center }`, `zoom` étant `null` pour « Ajuster à l'écran » (qui suit alors la taille de la scène). `render/viewport.ts` est le seul endroit qui convertit l'écran (pixels CSS) en scène et l'inverse : rendu, manipulation, dessin, cadre assombri et grille. Les aides d'édition sont multipliées par `helperScale` (1 en « Ajuster ») pour garder leur taille à l'écran. La vue n'est jamais enregistrée et repart en « Ajuster » à l'ouverture.

**La taille de la scène transforme le contenu.** Le cadre garde sa hauteur fixe dans le monde (400 unités, ADR 0004). Changer de taille revient donc à appliquer au contenu une transformation (échelle, puis décalage selon l'ancrage) : sans adaptation, une unité garde sa taille en pixels de l'export ; avec, le contenu est mis à l'échelle pour tenir dans la nouvelle scène. Le changement nommé `transformStage` porte le format, la transformation et, si le calque de dessin est peint, ses nouvelles tuiles, calculées dans le navigateur (`drawing/transform-drawing.ts`) : une seule étape d'annulation. « Recentrer le contenu » est la même transformation, sans changement de format.

## Conséquences

- Replier ou déplier marque le projet « modifié » (il est enregistré), sans créer d'étape d'annulation.
- Le zoom ne touche ni le Projet, ni l'export, ni les vignettes.
- La taille d'un personnage peut sortir des 50 à 200 % du curseur (10 à 800 % au plus) après un changement de taille de la scène ; le curseur reste borné.
- Le panneau gauche n'a plus de sélecteur de format : sa ligne ouvre la sous-page « Taille de la scène ».
- **Écarts assumés avec le prompt de la version 2.3 :**
  - Copier, coller et supprimer un groupe replié ne sont pas proposés : les frames générées découlent des images clés (ADR 0002) et ne se suppriment pas une à une. Suppr sur une puce ne fait rien ; les actions restent sur la frame active.
  - Un premier doigt est retenu 90 ms : s'il est rejoint par un second, c'est un pincement et rien n'est édité. Un second doigt qui arrive pendant une édition est ignoré.
  - Les aperçus avant / après de la taille de la scène montrent le contenu sur fond blanc, sans l'arrière-plan.
