import { lazy } from 'react';
import type { LabDefinition } from '../../lab-registry';

export const lab: LabDefinition = {
  id: 'sandbox',
  name: 'Combat Sandbox',
  description:
    'A playable two-mannequin playground: the full combat composition for two players, with refilling health, pause, frame step and reset.',
  route: '/labs/sandbox',
  category: 'Analysis',
  component: lazy(() => import('./SandboxLab').then((m) => ({ default: m.SandboxLab }))),
};
