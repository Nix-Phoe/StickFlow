// Dessins des objets intégrés (v2.4) : une fonction par objet, sans image externe (pas de droits à
// gérer, fonctionne hors ligne). Tailles et zones de saisie : model/builtin-objects.ts. Noms : strings.

import type { BuiltinObjectId } from '../../core/types';
import { bottle, cone, dumbbell, stopwatch, whistle } from './accessories';
import type { ObjectPainter } from './pen';
import { baseballBat, basketball, hockeyStick, soccerBall, tennisRacket } from './sport';
import { axe, bow, dagger, shield, sword } from './weapons';

export type { ObjectPainter };

export const OBJECT_PAINTERS: Record<BuiltinObjectId, ObjectPainter> = {
  sword,
  dagger,
  axe,
  bow,
  shield,
  'soccer-ball': soccerBall,
  basketball,
  'tennis-racket': tennisRacket,
  'hockey-stick': hockeyStick,
  'baseball-bat': baseballBat,
  bottle,
  whistle,
  dumbbell,
  cone,
  stopwatch,
};
