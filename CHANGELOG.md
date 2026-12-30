# Journal des versions

Toutes les évolutions notables de StickFlow. Les numéros suivent le [versionnage sémantique](https://semver.org/lang/fr/).

## 2.5.0 — Interface en anglais

- Réglages : nouveau choix « Langue », Français ou English. Toute l’interface change aussitôt, sans recharger, et le choix est gardé sur l’appareil. Le français reste la langue par défaut.
- Les dates, les nombres et les tailles de fichiers suivent la langue (« il y a 2 h » / « 2 hr. ago », « 12,4 Mo » / « 12.4 MB »).
- Un nouveau projet, même créé depuis un modèle, nomme son personnage dans la langue choisie. Les noms déjà enregistrés ne changent pas.
- Les pages Confidentialité et À propos restent en français.

## 2.4.0 — Objets animables

- Onglet Personnages : section « Objets » et bouton « Ajouter un objet », qui ouvre une sous-page `Armes | Sport | Accessoires | Mes images`.
- Quinze objets dessinés par l’app, disponibles hors ligne : épée, dague, hache, arc, bouclier ; ballon de soccer, ballon de basketball, raquette de tennis, bâton de hockey, batte de baseball ; gourde, sifflet, haltère, cône d’entraînement, chronomètre.
- Mes images : import d’un PNG (choix de fichier, glisser-déposer, collage), 20 Mo au plus, transparence conservée ; avertissement si l’image n’a aucun pixel transparent ; images récentes.
- Un objet se déplace, se tourne, se redimensionne et se retourne dans chaque image clé, à la souris, au doigt, au clavier ou par des valeurs chiffrées. La pelure d’oignon le montre dans l’image précédente ; Fluidité et Répétition l’animent. Le modifier sur une image générée la convertit en image clé.
- Renommer, dupliquer, masquer, verrouiller, réordonner (devant ou derrière les personnages) et supprimer un objet ; toutes ces actions s’annulent.
- Les objets apparaissent à l’identique dans la scène, les vignettes, l’aperçu des cartes et les exports GIF, PNG et vidéo.
- Une image déposée ou collée sur la scène devient un objet en mode Personnages, et l’arrière-plan en mode Environnement (avant : toujours l’arrière-plan).
- Une image n’est supprimée de l’appareil que si aucun projet ne l’utilise, ni comme arrière-plan ni comme objet.
- Modifier une image générée par l’IA n’ajoute plus d’images autour d’elle : elle garde sa place, et le nombre d’images ne change pas. La supprimer rend sa place à l’IA.
- Fichier de projet version 6 ; les projets et fichiers `.stickflow` des versions précédentes s’ouvrent toujours. Les `.stickflow` contiennent les images des objets.

## 2.3.1 — Correction du démarrage

- L’app ne risque plus de rester sur un écran vide après un déploiement : le navigateur ne garde plus en mémoire un fichier « introuvable » de `/assets/`.
- Si l’app reste vide plusieurs secondes au démarrage, un message explique quoi faire et propose de recharger.
- Une page qui ne se charge pas ne bloque plus le retour à l’accueil.

## 2.3.0 — Repli des images IA et taille de la scène avec zoom

- Timeline : les images générées par l’IA entre deux images clés forment un groupe, replié en une puce (nombre d’images, style IA) ou déplié avec une poignée de repli, comme un bloc de code. Bouton « Images IA » pour tout replier ou tout déplier, compteur « images · clés · IA », raccourcis Alt + flèches (avec Maj : tous les groupes).
- Le repli est seulement visuel : la lecture et l’export gardent toutes les images. Pendant la lecture, la puce d’un groupe replié est surlignée et montre sa position (« 2 / 3 »). Les flèches vont d’image clé en image clé à travers un groupe replié ; une image visée par une action (annuler, rétablir…) déplie son groupe.
- L’état replié est enregistré avec le projet, sans entrer dans l’historique. Nouveau réglage : « Images IA dans la timeline » (repliées ou dépliées) pour les nouveaux projets.
- Taille de la scène dans l’onglet Environnement : formats ou taille personnalisée (cadenas des proportions, rapport affiché, 256 à 3 840 px), point d’ancrage, « Adapter le contenu à la nouvelle taille », aperçu avant / après, une seule étape d’annulation. Avertissement quand du contenu sort du cadre, et « Recentrer le contenu ».
- Zoom de 10 % à 800 % dans l’éditeur : contrôle en bas à droite de la scène, Ctrl / ⌘ + molette ou pincement du pavé tactile vers le curseur, pincement et glissement à deux doigts, Espace + glisser, clic molette, outil Main, raccourcis (Ctrl / ⌘ + 0, 1, +, −, Maj + 2). Poignées et cadres gardent leur taille à l’écran ; la sélection et le dessin restent précis. Le zoom ne change ni le projet ni l’export.
- Un nouveau personnage apparaît au centre de la vue.
- Fichier de projet version 5 ; les projets et fichiers `.stickflow` des versions précédentes s’ouvrent toujours (groupes repliés par défaut).

## 2.2.0 — Phase 7A : mise en ligne (PWA)

- Application web progressive installable : manifeste, icônes, fonctionnement complet hors ligne (service worker), bannière « Nouvelle version disponible » qui enregistre le projet ouvert avant de recharger.
- Bouton « Installer l’app » dans les Réglages, invitation discrète sur l’accueil (refusable définitivement), explication pour iPhone et iPad.
- Protection des projets :
  - stockage protégé (`navigator.storage.persist()`) ;
  - export et import d’un projet (fichier `.stickflow`) ;
  - sauvegarde et restauration de tous les projets.
- Hébergement sur Cloudflare Workers : le site et le proxy d’images (`/api/*`) dans un seul Worker. En-têtes de cache et de sécurité (CSP stricte).
- Recherche de photos Pexels mise de côté (Pexels n’émet plus de clés pour l’instant) : l’onglet Internet garde l’import par adresse, et la recherche se réactive sans changer le code.
- Pages publiques : Politique de confidentialité, À propos et crédits (licences des bibliothèques), page 404.
- Démarrage plus rapide : l’éditeur et les encodeurs d’export sont chargés à la demande.
- Page « Navigateur non compatible » quand WebGL 2 manque, page d’erreur qui propose de recharger sans perdre le travail enregistré.
- Numéro de version dans les Réglages. Référencement (balises de partage, `robots.txt`, `sitemap.xml`) et intégration continue (GitHub Actions).

## 2.1.0 — Arrière-plan personnalisé

- Arrière-plan en couleur, en dégradé, intégré (six décors dessinés par l’app), ou en image de l’appareil ou d’Internet (banque Pexels, adresse web).
- Réglages d’image : ajustement, point focal, zoom, flou, luminosité, opacité, voile.
- Magasin d’images à part, fichier de projet version 4.

## 2.0.1 — Création de projet simplifiée

- Un rôle par point d’entrée : raccourcis de format en un clic, « Libre » et « + » ouvrent la feuille complète.
- Noms des formats harmonisés partout.

## 2.0.0 — Page d’accueil

- Accueil (projets, modèles, vidéos), formats de vidéo et cadre, réglages et thème.
- Vidéos conservées dans l’app, fichier de projet version 3.

## 1.0.0 — Personnages et environnement

- Plusieurs personnages, apparence (couleurs, zones de couleur, taille), grande palette.
- Environnement : formes vectorielles et calque de dessin.

## 0.1.0 — Phases 1 à 6

- Éditeur d’animation par nœuds, timeline, lecture, pelure d’oignon, annuler / rétablir.
- Fluidité et Répétition, sauvegarde (IndexedDB), export GIF, PNG et vidéo.
