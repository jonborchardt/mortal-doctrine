import { lazy } from 'react';
import type { LabDefinition } from '../../lab-registry';

export const lab: LabDefinition = {
  id: 'match-stage',
  name: 'Match Stage Lab',
  description:
    'The production match stage drawing two different rigs side by side at frame 0: the tailed test character and the mannequin, each with its own texture manifest.',
  route: '/labs/match-stage',
  category: 'Presentation',
  component: lazy(() => import('./MatchStageLab').then((m) => ({ default: m.MatchStageLab }))),
};
