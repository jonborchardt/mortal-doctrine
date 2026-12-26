import { lazy } from 'react';
import type { LabDefinition } from '../../lab-registry';

export const lab: LabDefinition = {
  id: 'sandbox',
  name: 'Combat Sandbox',
  description:
    'A playable two-fighter playground: the full combat composition for two players, with a choice of fighter per player (the mannequin, the Bishop or the Dervish), refilling health, resource refill and empty controls, pause, frame step, resets to the start or either corner, a choice of arena (placeholder or church), a training dummy for player 2 with recording and playback, frame-data readouts, and per player an input display and the move list of the chosen fighter with what each move needs and whether it can start now.',
  route: '/labs/sandbox',
  category: 'Analysis',
  component: lazy(() => import('./SandboxLab').then((m) => ({ default: m.SandboxLab }))),
};
