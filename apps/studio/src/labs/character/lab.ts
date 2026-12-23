import { lazy } from 'react';
import type { LabDefinition } from '../../lab-registry';

export const lab: LabDefinition = {
  id: 'character',
  name: 'Character Lab',
  description:
    "Review a character's routes and readability: its validation, move list with frame data, a frame-steppable pose with boxes, key poses, named state and resources, move availability and cancel graph.",
  route: '/labs/character',
  category: 'Content',
  component: lazy(() => import('./CharacterLab').then((m) => ({ default: m.CharacterLab }))),
};
