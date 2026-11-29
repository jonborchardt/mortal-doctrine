import { lazy } from 'react';
import type { LabDefinition } from '../../lab-registry';

export const lab: LabDefinition = {
  id: 'combat',
  name: 'Combat Lab',
  description:
    'Start a fixture move and step its startup, active and recovery frames; see hurtboxes, hitboxes and pushboxes, health and combos.',
  route: '/labs/combat',
  category: 'Simulation',
  component: lazy(() => import('./CombatLab').then((m) => ({ default: m.CombatLab }))),
};
