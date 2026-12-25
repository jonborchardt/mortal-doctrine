import { lazy } from 'react';
import type { LabDefinition } from '../../lab-registry';

export const lab: LabDefinition = {
  id: 'match',
  name: 'Match Flow Lab',
  description:
    'Rounds, KO, the round reset and the end of a match: scripted rounds on short phases on the production match stage, with the HUD timer, round markers, announcements, poses, effects and cues, and the phase, round and wins read from the simulation.',
  route: '/labs/match',
  category: 'Simulation',
  component: lazy(() => import('./MatchLab').then((m) => ({ default: m.MatchLab }))),
};
