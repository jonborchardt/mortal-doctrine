import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  arenaRulesSchema,
  DEFAULT_ARENA_RULES,
  DEFAULT_MOVEMENT_PARAMETERS,
  initialMovement,
  movementParametersSchema,
  updateMovement,
  wallAt,
  type MovementContext,
  type MovementEvent,
  type MovementParameters,
  type MovementSlice,
} from '../src/index';
import { mirrorEvent, mirrorSlice, RAMPED_MOVEMENT_PARAMETERS, runMovement } from '../src/testing';

const { LEFT, RIGHT, UP, DOWN } = InputBit;

type Row = readonly [
  x: number,
  y: number,
  vx: number,
  vy: number,
  grounded: boolean,
  crouching: boolean,
];

/** Player 1's input per frame; player 2 stands still at x 72000, far from every motion. */
const MOTIONS = {
  walkForward: { frames: 24, input: (f: number) => (f < 10 ? RIGHT : 0) },
  walkBack: { frames: 18, input: (f: number) => (f < 8 ? LEFT : 0) },
  crouch: { frames: 27, input: (f: number) => (f < 10 ? RIGHT : f < 24 ? DOWN : 0) },
  neutralJump: { frames: 42, input: (f: number) => (f === 0 ? UP : 0) },
  forwardJump: { frames: 56, input: (f: number) => (f === 0 ? UP | RIGHT : 0) },
  backJump: { frames: 52, input: (f: number) => (f === 0 ? UP | LEFT : 0) },
} as const;
type Motion = keyof typeof MOTIONS;

/*
 * Player 1's state after every tick, [x, y, vx, vy, grounded, crouching], from x 24000 facing
 * right. Literals come from an independent reference calculation of the per-tick rule in the
 * README (not this package's code). Default: instant walk at 400; jumpVelocity 1950, gravity
 * 100, jump speeds 500, so the apex is 20000 on tick 20 and the landing is exactly y = 0 on
 * tick 40; the 500 landing slide stops in two ticks. Ramped: acceleration 70 ramps to 500
 * forward (tick 8) and 300 back (tick 5), friction 45 stops in 12 / 7 ticks (also while
 * crouching); jumpVelocity 1750, gravity 90: apex 17900 on tick 20, tick 40 would reach
 * y = -200 and lands at 0; the landing keeps vx and slides.
 */
const TABLES: Record<'default' | 'ramped', Record<Motion, readonly Row[]>> = {
  default: {
    walkForward: [
      [24400, 0, 400, 0, true, false],
      [24800, 0, 400, 0, true, false],
      [25200, 0, 400, 0, true, false],
      [25600, 0, 400, 0, true, false],
      [26000, 0, 400, 0, true, false],
      [26400, 0, 400, 0, true, false],
      [26800, 0, 400, 0, true, false],
      [27200, 0, 400, 0, true, false],
      [27600, 0, 400, 0, true, false],
      [28000, 0, 400, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
    ],
    walkBack: [
      [23600, 0, -400, 0, true, false],
      [23200, 0, -400, 0, true, false],
      [22800, 0, -400, 0, true, false],
      [22400, 0, -400, 0, true, false],
      [22000, 0, -400, 0, true, false],
      [21600, 0, -400, 0, true, false],
      [21200, 0, -400, 0, true, false],
      [20800, 0, -400, 0, true, false],
      [20800, 0, 0, 0, true, false],
      [20800, 0, 0, 0, true, false],
      [20800, 0, 0, 0, true, false],
      [20800, 0, 0, 0, true, false],
      [20800, 0, 0, 0, true, false],
      [20800, 0, 0, 0, true, false],
      [20800, 0, 0, 0, true, false],
      [20800, 0, 0, 0, true, false],
      [20800, 0, 0, 0, true, false],
      [20800, 0, 0, 0, true, false],
    ],
    crouch: [
      [24400, 0, 400, 0, true, false],
      [24800, 0, 400, 0, true, false],
      [25200, 0, 400, 0, true, false],
      [25600, 0, 400, 0, true, false],
      [26000, 0, 400, 0, true, false],
      [26400, 0, 400, 0, true, false],
      [26800, 0, 400, 0, true, false],
      [27200, 0, 400, 0, true, false],
      [27600, 0, 400, 0, true, false],
      [28000, 0, 400, 0, true, false],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, true],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
      [28000, 0, 0, 0, true, false],
    ],
    neutralJump: [
      [24000, 1950, 0, 1950, false, false],
      [24000, 3800, 0, 1850, false, false],
      [24000, 5550, 0, 1750, false, false],
      [24000, 7200, 0, 1650, false, false],
      [24000, 8750, 0, 1550, false, false],
      [24000, 10200, 0, 1450, false, false],
      [24000, 11550, 0, 1350, false, false],
      [24000, 12800, 0, 1250, false, false],
      [24000, 13950, 0, 1150, false, false],
      [24000, 15000, 0, 1050, false, false],
      [24000, 15950, 0, 950, false, false],
      [24000, 16800, 0, 850, false, false],
      [24000, 17550, 0, 750, false, false],
      [24000, 18200, 0, 650, false, false],
      [24000, 18750, 0, 550, false, false],
      [24000, 19200, 0, 450, false, false],
      [24000, 19550, 0, 350, false, false],
      [24000, 19800, 0, 250, false, false],
      [24000, 19950, 0, 150, false, false],
      [24000, 20000, 0, 50, false, false],
      [24000, 19950, 0, -50, false, false],
      [24000, 19800, 0, -150, false, false],
      [24000, 19550, 0, -250, false, false],
      [24000, 19200, 0, -350, false, false],
      [24000, 18750, 0, -450, false, false],
      [24000, 18200, 0, -550, false, false],
      [24000, 17550, 0, -650, false, false],
      [24000, 16800, 0, -750, false, false],
      [24000, 15950, 0, -850, false, false],
      [24000, 15000, 0, -950, false, false],
      [24000, 13950, 0, -1050, false, false],
      [24000, 12800, 0, -1150, false, false],
      [24000, 11550, 0, -1250, false, false],
      [24000, 10200, 0, -1350, false, false],
      [24000, 8750, 0, -1450, false, false],
      [24000, 7200, 0, -1550, false, false],
      [24000, 5550, 0, -1650, false, false],
      [24000, 3800, 0, -1750, false, false],
      [24000, 1950, 0, -1850, false, false],
      [24000, 0, 0, 0, true, false],
      [24000, 0, 0, 0, true, false],
      [24000, 0, 0, 0, true, false],
    ],
    forwardJump: [
      [24500, 1950, 500, 1950, false, false],
      [25000, 3800, 500, 1850, false, false],
      [25500, 5550, 500, 1750, false, false],
      [26000, 7200, 500, 1650, false, false],
      [26500, 8750, 500, 1550, false, false],
      [27000, 10200, 500, 1450, false, false],
      [27500, 11550, 500, 1350, false, false],
      [28000, 12800, 500, 1250, false, false],
      [28500, 13950, 500, 1150, false, false],
      [29000, 15000, 500, 1050, false, false],
      [29500, 15950, 500, 950, false, false],
      [30000, 16800, 500, 850, false, false],
      [30500, 17550, 500, 750, false, false],
      [31000, 18200, 500, 650, false, false],
      [31500, 18750, 500, 550, false, false],
      [32000, 19200, 500, 450, false, false],
      [32500, 19550, 500, 350, false, false],
      [33000, 19800, 500, 250, false, false],
      [33500, 19950, 500, 150, false, false],
      [34000, 20000, 500, 50, false, false],
      [34500, 19950, 500, -50, false, false],
      [35000, 19800, 500, -150, false, false],
      [35500, 19550, 500, -250, false, false],
      [36000, 19200, 500, -350, false, false],
      [36500, 18750, 500, -450, false, false],
      [37000, 18200, 500, -550, false, false],
      [37500, 17550, 500, -650, false, false],
      [38000, 16800, 500, -750, false, false],
      [38500, 15950, 500, -850, false, false],
      [39000, 15000, 500, -950, false, false],
      [39500, 13950, 500, -1050, false, false],
      [40000, 12800, 500, -1150, false, false],
      [40500, 11550, 500, -1250, false, false],
      [41000, 10200, 500, -1350, false, false],
      [41500, 8750, 500, -1450, false, false],
      [42000, 7200, 500, -1550, false, false],
      [42500, 5550, 500, -1650, false, false],
      [43000, 3800, 500, -1750, false, false],
      [43500, 1950, 500, -1850, false, false],
      [44000, 0, 500, 0, true, false],
      [44100, 0, 100, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
      [44100, 0, 0, 0, true, false],
    ],
    backJump: [
      [23500, 1950, -500, 1950, false, false],
      [23000, 3800, -500, 1850, false, false],
      [22500, 5550, -500, 1750, false, false],
      [22000, 7200, -500, 1650, false, false],
      [21500, 8750, -500, 1550, false, false],
      [21000, 10200, -500, 1450, false, false],
      [20500, 11550, -500, 1350, false, false],
      [20000, 12800, -500, 1250, false, false],
      [19500, 13950, -500, 1150, false, false],
      [19000, 15000, -500, 1050, false, false],
      [18500, 15950, -500, 950, false, false],
      [18000, 16800, -500, 850, false, false],
      [17500, 17550, -500, 750, false, false],
      [17000, 18200, -500, 650, false, false],
      [16500, 18750, -500, 550, false, false],
      [16000, 19200, -500, 450, false, false],
      [15500, 19550, -500, 350, false, false],
      [15000, 19800, -500, 250, false, false],
      [14500, 19950, -500, 150, false, false],
      [14000, 20000, -500, 50, false, false],
      [13500, 19950, -500, -50, false, false],
      [13000, 19800, -500, -150, false, false],
      [12500, 19550, -500, -250, false, false],
      [12000, 19200, -500, -350, false, false],
      [11500, 18750, -500, -450, false, false],
      [11000, 18200, -500, -550, false, false],
      [10500, 17550, -500, -650, false, false],
      [10000, 16800, -500, -750, false, false],
      [9500, 15950, -500, -850, false, false],
      [9000, 15000, -500, -950, false, false],
      [8500, 13950, -500, -1050, false, false],
      [8000, 12800, -500, -1150, false, false],
      [7500, 11550, -500, -1250, false, false],
      [7000, 10200, -500, -1350, false, false],
      [6500, 8750, -500, -1450, false, false],
      [6000, 7200, -500, -1550, false, false],
      [5500, 5550, -500, -1650, false, false],
      [5000, 3800, -500, -1750, false, false],
      [4500, 1950, -500, -1850, false, false],
      [4000, 0, -500, 0, true, false],
      [3900, 0, -100, 0, true, false],
      [3900, 0, 0, 0, true, false],
      [3900, 0, 0, 0, true, false],
      [3900, 0, 0, 0, true, false],
      [3900, 0, 0, 0, true, false],
      [3900, 0, 0, 0, true, false],
      [3900, 0, 0, 0, true, false],
      [3900, 0, 0, 0, true, false],
      [3900, 0, 0, 0, true, false],
      [3900, 0, 0, 0, true, false],
      [3900, 0, 0, 0, true, false],
      [3900, 0, 0, 0, true, false],
    ],
  },
  ramped: {
    walkForward: [
      [24070, 0, 70, 0, true, false],
      [24210, 0, 140, 0, true, false],
      [24420, 0, 210, 0, true, false],
      [24700, 0, 280, 0, true, false],
      [25050, 0, 350, 0, true, false],
      [25470, 0, 420, 0, true, false],
      [25960, 0, 490, 0, true, false],
      [26460, 0, 500, 0, true, false],
      [26960, 0, 500, 0, true, false],
      [27460, 0, 500, 0, true, false],
      [27915, 0, 455, 0, true, false],
      [28325, 0, 410, 0, true, false],
      [28690, 0, 365, 0, true, false],
      [29010, 0, 320, 0, true, false],
      [29285, 0, 275, 0, true, false],
      [29515, 0, 230, 0, true, false],
      [29700, 0, 185, 0, true, false],
      [29840, 0, 140, 0, true, false],
      [29935, 0, 95, 0, true, false],
      [29985, 0, 50, 0, true, false],
      [29990, 0, 5, 0, true, false],
      [29990, 0, 0, 0, true, false],
      [29990, 0, 0, 0, true, false],
      [29990, 0, 0, 0, true, false],
    ],
    walkBack: [
      [23930, 0, -70, 0, true, false],
      [23790, 0, -140, 0, true, false],
      [23580, 0, -210, 0, true, false],
      [23300, 0, -280, 0, true, false],
      [23000, 0, -300, 0, true, false],
      [22700, 0, -300, 0, true, false],
      [22400, 0, -300, 0, true, false],
      [22100, 0, -300, 0, true, false],
      [21845, 0, -255, 0, true, false],
      [21635, 0, -210, 0, true, false],
      [21470, 0, -165, 0, true, false],
      [21350, 0, -120, 0, true, false],
      [21275, 0, -75, 0, true, false],
      [21245, 0, -30, 0, true, false],
      [21245, 0, 0, 0, true, false],
      [21245, 0, 0, 0, true, false],
      [21245, 0, 0, 0, true, false],
      [21245, 0, 0, 0, true, false],
    ],
    crouch: [
      [24070, 0, 70, 0, true, false],
      [24210, 0, 140, 0, true, false],
      [24420, 0, 210, 0, true, false],
      [24700, 0, 280, 0, true, false],
      [25050, 0, 350, 0, true, false],
      [25470, 0, 420, 0, true, false],
      [25960, 0, 490, 0, true, false],
      [26460, 0, 500, 0, true, false],
      [26960, 0, 500, 0, true, false],
      [27460, 0, 500, 0, true, false],
      [27915, 0, 455, 0, true, true],
      [28325, 0, 410, 0, true, true],
      [28690, 0, 365, 0, true, true],
      [29010, 0, 320, 0, true, true],
      [29285, 0, 275, 0, true, true],
      [29515, 0, 230, 0, true, true],
      [29700, 0, 185, 0, true, true],
      [29840, 0, 140, 0, true, true],
      [29935, 0, 95, 0, true, true],
      [29985, 0, 50, 0, true, true],
      [29990, 0, 5, 0, true, true],
      [29990, 0, 0, 0, true, true],
      [29990, 0, 0, 0, true, true],
      [29990, 0, 0, 0, true, true],
      [29990, 0, 0, 0, true, false],
      [29990, 0, 0, 0, true, false],
      [29990, 0, 0, 0, true, false],
    ],
    neutralJump: [
      [24000, 1750, 0, 1750, false, false],
      [24000, 3410, 0, 1660, false, false],
      [24000, 4980, 0, 1570, false, false],
      [24000, 6460, 0, 1480, false, false],
      [24000, 7850, 0, 1390, false, false],
      [24000, 9150, 0, 1300, false, false],
      [24000, 10360, 0, 1210, false, false],
      [24000, 11480, 0, 1120, false, false],
      [24000, 12510, 0, 1030, false, false],
      [24000, 13450, 0, 940, false, false],
      [24000, 14300, 0, 850, false, false],
      [24000, 15060, 0, 760, false, false],
      [24000, 15730, 0, 670, false, false],
      [24000, 16310, 0, 580, false, false],
      [24000, 16800, 0, 490, false, false],
      [24000, 17200, 0, 400, false, false],
      [24000, 17510, 0, 310, false, false],
      [24000, 17730, 0, 220, false, false],
      [24000, 17860, 0, 130, false, false],
      [24000, 17900, 0, 40, false, false],
      [24000, 17850, 0, -50, false, false],
      [24000, 17710, 0, -140, false, false],
      [24000, 17480, 0, -230, false, false],
      [24000, 17160, 0, -320, false, false],
      [24000, 16750, 0, -410, false, false],
      [24000, 16250, 0, -500, false, false],
      [24000, 15660, 0, -590, false, false],
      [24000, 14980, 0, -680, false, false],
      [24000, 14210, 0, -770, false, false],
      [24000, 13350, 0, -860, false, false],
      [24000, 12400, 0, -950, false, false],
      [24000, 11360, 0, -1040, false, false],
      [24000, 10230, 0, -1130, false, false],
      [24000, 9010, 0, -1220, false, false],
      [24000, 7700, 0, -1310, false, false],
      [24000, 6300, 0, -1400, false, false],
      [24000, 4810, 0, -1490, false, false],
      [24000, 3230, 0, -1580, false, false],
      [24000, 1560, 0, -1670, false, false],
      [24000, 0, 0, 0, true, false],
      [24000, 0, 0, 0, true, false],
      [24000, 0, 0, 0, true, false],
    ],
    forwardJump: [
      [24600, 1750, 600, 1750, false, false],
      [25200, 3410, 600, 1660, false, false],
      [25800, 4980, 600, 1570, false, false],
      [26400, 6460, 600, 1480, false, false],
      [27000, 7850, 600, 1390, false, false],
      [27600, 9150, 600, 1300, false, false],
      [28200, 10360, 600, 1210, false, false],
      [28800, 11480, 600, 1120, false, false],
      [29400, 12510, 600, 1030, false, false],
      [30000, 13450, 600, 940, false, false],
      [30600, 14300, 600, 850, false, false],
      [31200, 15060, 600, 760, false, false],
      [31800, 15730, 600, 670, false, false],
      [32400, 16310, 600, 580, false, false],
      [33000, 16800, 600, 490, false, false],
      [33600, 17200, 600, 400, false, false],
      [34200, 17510, 600, 310, false, false],
      [34800, 17730, 600, 220, false, false],
      [35400, 17860, 600, 130, false, false],
      [36000, 17900, 600, 40, false, false],
      [36600, 17850, 600, -50, false, false],
      [37200, 17710, 600, -140, false, false],
      [37800, 17480, 600, -230, false, false],
      [38400, 17160, 600, -320, false, false],
      [39000, 16750, 600, -410, false, false],
      [39600, 16250, 600, -500, false, false],
      [40200, 15660, 600, -590, false, false],
      [40800, 14980, 600, -680, false, false],
      [41400, 14210, 600, -770, false, false],
      [42000, 13350, 600, -860, false, false],
      [42600, 12400, 600, -950, false, false],
      [43200, 11360, 600, -1040, false, false],
      [43800, 10230, 600, -1130, false, false],
      [44400, 9010, 600, -1220, false, false],
      [45000, 7700, 600, -1310, false, false],
      [45600, 6300, 600, -1400, false, false],
      [46200, 4810, 600, -1490, false, false],
      [46800, 3230, 600, -1580, false, false],
      [47400, 1560, 600, -1670, false, false],
      [48000, 0, 600, 0, true, false],
      [48555, 0, 555, 0, true, false],
      [49065, 0, 510, 0, true, false],
      [49530, 0, 465, 0, true, false],
      [49950, 0, 420, 0, true, false],
      [50325, 0, 375, 0, true, false],
      [50655, 0, 330, 0, true, false],
      [50940, 0, 285, 0, true, false],
      [51180, 0, 240, 0, true, false],
      [51375, 0, 195, 0, true, false],
      [51525, 0, 150, 0, true, false],
      [51630, 0, 105, 0, true, false],
      [51690, 0, 60, 0, true, false],
      [51705, 0, 15, 0, true, false],
      [51705, 0, 0, 0, true, false],
      [51705, 0, 0, 0, true, false],
      [51705, 0, 0, 0, true, false],
    ],
    backJump: [
      [23650, 1750, -350, 1750, false, false],
      [23300, 3410, -350, 1660, false, false],
      [22950, 4980, -350, 1570, false, false],
      [22600, 6460, -350, 1480, false, false],
      [22250, 7850, -350, 1390, false, false],
      [21900, 9150, -350, 1300, false, false],
      [21550, 10360, -350, 1210, false, false],
      [21200, 11480, -350, 1120, false, false],
      [20850, 12510, -350, 1030, false, false],
      [20500, 13450, -350, 940, false, false],
      [20150, 14300, -350, 850, false, false],
      [19800, 15060, -350, 760, false, false],
      [19450, 15730, -350, 670, false, false],
      [19100, 16310, -350, 580, false, false],
      [18750, 16800, -350, 490, false, false],
      [18400, 17200, -350, 400, false, false],
      [18050, 17510, -350, 310, false, false],
      [17700, 17730, -350, 220, false, false],
      [17350, 17860, -350, 130, false, false],
      [17000, 17900, -350, 40, false, false],
      [16650, 17850, -350, -50, false, false],
      [16300, 17710, -350, -140, false, false],
      [15950, 17480, -350, -230, false, false],
      [15600, 17160, -350, -320, false, false],
      [15250, 16750, -350, -410, false, false],
      [14900, 16250, -350, -500, false, false],
      [14550, 15660, -350, -590, false, false],
      [14200, 14980, -350, -680, false, false],
      [13850, 14210, -350, -770, false, false],
      [13500, 13350, -350, -860, false, false],
      [13150, 12400, -350, -950, false, false],
      [12800, 11360, -350, -1040, false, false],
      [12450, 10230, -350, -1130, false, false],
      [12100, 9010, -350, -1220, false, false],
      [11750, 7700, -350, -1310, false, false],
      [11400, 6300, -350, -1400, false, false],
      [11050, 4810, -350, -1490, false, false],
      [10700, 3230, -350, -1580, false, false],
      [10350, 1560, -350, -1670, false, false],
      [10000, 0, -350, 0, true, false],
      [9695, 0, -305, 0, true, false],
      [9435, 0, -260, 0, true, false],
      [9220, 0, -215, 0, true, false],
      [9050, 0, -170, 0, true, false],
      [8925, 0, -125, 0, true, false],
      [8845, 0, -80, 0, true, false],
      [8810, 0, -35, 0, true, false],
      [8810, 0, 0, 0, true, false],
      [8810, 0, 0, 0, true, false],
      [8810, 0, 0, 0, true, false],
      [8810, 0, 0, 0, true, false],
      [8810, 0, 0, 0, true, false],
    ],
  },
};

const SETS: Record<'default' | 'ramped', MovementParameters> = {
  default: DEFAULT_MOVEMENT_PARAMETERS,
  ramped: RAMPED_MOVEMENT_PARAMETERS,
};

function run(params: MovementParameters, input: (frame: number) => number, frames: number) {
  const slice = initialMovement([params, params], DEFAULT_ARENA_RULES);
  const inputs = (frame: number): FrameInputs => [input(frame), 0];
  return runMovement(slice, DEFAULT_ARENA_RULES, inputs, frames);
}

describe('frame tables', () => {
  for (const set of ['default', 'ramped'] as const) {
    for (const motion of Object.keys(MOTIONS) as Motion[]) {
      it(`${set}: ${motion} matches the table on every frame`, () => {
        const { frames, input } = MOTIONS[motion];
        const table = TABLES[set][motion];
        expect(table).toHaveLength(frames);
        const { slices } = run(SETS[set], input, frames);
        const actual = slices.map(([p1]): Row => [
          p1.x,
          p1.y,
          p1.vx,
          p1.vy,
          p1.grounded,
          p1.crouching,
        ]);
        expect(actual).toEqual(table);
        expect(slices.every(([, p2]) => p2.x === 72_000 && p2.vx === 0 && p2.grounded)).toBe(true);
      });
    }
  }

  it('reaches the closed-form apex y_n = n·v − g·n(n−1)/2 at n = floor(v / g) + 1', () => {
    for (const params of [DEFAULT_MOVEMENT_PARAMETERS, RAMPED_MOVEMENT_PARAMETERS]) {
      const { jumpVelocity: v, gravity: g } = params;
      const closed = (n: number) => n * v - (g * n * (n - 1)) / 2;
      const apexTick = Math.floor(v / g) + 1;
      const ys = run(params, MOTIONS.neutralJump.input, 42).slices.map(([p1]) => p1.y);
      expect(Math.max(...ys)).toBe(closed(apexTick));
      expect(ys.indexOf(closed(apexTick))).toBe(apexTick - 1);
      ys.forEach((y, i) => {
        if (y !== 0) expect(y).toBe(closed(i + 1));
      });
    }
    expect(TABLES.default.neutralJump[19]?.[1]).toBe(20_000);
    expect(TABLES.ramped.neutralJump[19]?.[1]).toBe(17_900);
  });
});

describe('no drift', () => {
  it('ramped walk / release / reverse cycles land on closed-form integers and stop exactly', () => {
    // One 94-tick cycle from rest, facing right: forward 20 (70·(1+…+7) + 500·13 = 8460),
    // release 20 (Σ 500 − 45k for k = 1…11 = 2530, then 0), back 34 (−(70·(1+…+4) + 300·30) =
    // −9700), release 20 (−(255 + 210 + 165 + 120 + 75 + 30) = −855): net +435, ending at vx 0.
    const CYCLE = 94;
    const CYCLES = 7;
    const input = (frame: number) => {
      if (frame >= CYCLE * CYCLES) return 0;
      const phase = frame % CYCLE;
      return phase < 20 ? RIGHT : phase < 40 ? 0 : phase < 74 ? LEFT : 0;
    };
    expect(CYCLE * CYCLES).toBeGreaterThanOrEqual(600);
    const { slices } = run(RAMPED_MOVEMENT_PARAMETERS, input, CYCLE * CYCLES + 100);
    for (let n = 1; n <= CYCLES; n++) {
      expect(slices[(n - 1) * CYCLE + 39]?.[0]).toMatchObject({
        x: 24_000 + 435 * (n - 1) + 8460 + 2530,
        vx: 0,
      });
      expect(slices[n * CYCLE - 1]?.[0]).toMatchObject({ x: 24_000 + 435 * n, vx: 0 });
    }
    for (const [p1] of slices.slice(CYCLE * CYCLES - 1)) {
      expect(p1.vx).toBe(0);
      expect(p1.x).toBe(24_000 + 435 * CYCLES);
    }
  });
});

describe('locked fighters', () => {
  const arena = DEFAULT_ARENA_RULES;
  const [p0, p1] = initialMovement([RAMPED_MOVEMENT_PARAMETERS, RAMPED_MOVEMENT_PARAMETERS], arena);
  /** Player 0 at x 30000 with `vx` 200, player 1 at x 72000; ramped friction is 45. */
  const moving: MovementSlice = [{ ...p0, x: 30_000, vx: 200 }, p1];
  const tick = (slice: MovementSlice, inputs: FrameInputs, locked?: readonly [boolean, boolean]) =>
    updateMovement(slice, { frame: 5, inputs, arena, ...(locked ? { locked } : {}) });

  it('a locked grounded fighter ignores walk, jump and crouch input and only decelerates', () => {
    for (const input of [0, RIGHT, LEFT, UP, DOWN, UP | LEFT, DOWN | RIGHT]) {
      const { slice, events } = tick(moving, [input, 0], [true, false]);
      expect(slice[0], `input ${input}`).toEqual({ ...moving[0], x: 30_155, vx: 155 });
      expect(slice[1]).toEqual(p1);
      expect(events).toEqual([]);
    }
    // Crouching is kept as it was, also when nothing is held.
    const crouched: MovementSlice = [{ ...moving[0], crouching: true }, p1];
    for (const input of [0, UP, RIGHT]) {
      expect(tick(crouched, [input, 0], [true, false]).slice[0]).toEqual({
        ...crouched[0],
        x: 30_155,
        vx: 155,
      });
    }
    // Only the locked player: the same inputs still move player 1.
    const other = tick(moving, [UP, UP], [true, false]);
    expect(other.slice[1]).toMatchObject({ y: 1750, grounded: false });
    expect(other.events).toEqual([{ type: 'jump', frame: 5, player: 1 }]);
  });

  it('a locked airborne fighter integrates as an unlocked one', () => {
    const airborne: MovementSlice = [
      { ...p0, y: 9000, vx: 600, vy: 300, grounded: false },
      { ...p1, y: 50, vy: -400, grounded: false },
    ];
    for (const inputs of [
      [0, 0],
      [LEFT | DOWN, UP | RIGHT],
    ] as const) {
      expect(tick(airborne, inputs, [true, true])).toEqual(tick(airborne, inputs));
    }
    // Player 1 lands this tick, locked or not.
    expect(tick(airborne, [0, 0], [true, true]).events).toEqual([
      { type: 'land', frame: 5, player: 1 },
    ]);
  });

  it('a locked fighter keeps its facing; walls and pushboxes still apply', () => {
    // Both fighters face away from each other: only the unlocked one turns.
    const away: MovementSlice = [
      { ...p0, facing: -1 },
      { ...p1, facing: 1 },
    ];
    expect(tick(away, [0, 0]).slice.map((f) => f.facing)).toEqual([1, -1]);
    expect(tick(away, [0, 0], [true, false]).slice.map((f) => f.facing)).toEqual([-1, -1]);
    expect(tick(away, [0, 0], [false, true]).slice.map((f) => f.facing)).toEqual([1, 1]);
    expect(tick(away, [0, 0], [true, true]).slice.map((f) => f.facing)).toEqual([-1, 1]);

    // A locked fighter sliding into the wall is clamped (standing half-width 3500) and stopped.
    const sliding: MovementSlice = [{ ...p0, x: 3600, vx: -300, facing: -1 }, p1];
    const walled = tick(sliding, [0, 0], [true, false]);
    expect(walled.slice[0]).toMatchObject({ x: 3500, vx: 0, facing: -1 });
    expect(walled.events).toEqual([{ type: 'wall-contact', frame: 5, player: 0, side: 'left' }]);

    // A walker pushes a locked fighter exactly as it pushes an idle one.
    const close: MovementSlice = [
      { ...p0, x: 40_000, vx: 500 },
      { ...p1, x: 47_100 },
    ];
    const pushedLocked = tick(close, [RIGHT, 0], [false, true]);
    expect(pushedLocked).toEqual(tick(close, [RIGHT, 0]));
    expect(pushedLocked.slice.map((f) => f.x)).toEqual([40_300, 47_300]);
  });

  it('omitting locked is the same as nobody locked', () => {
    const inputs: FrameInputs[] = [
      [RIGHT, LEFT],
      [UP, DOWN],
      [0, UP | LEFT],
    ];
    for (const pair of inputs) {
      expect(tick(moving, pair, [false, false])).toEqual(tick(moving, pair));
    }
  });
});

describe('guarding fighters', () => {
  const arena = DEFAULT_ARENA_RULES;
  const [p0, p1] = initialMovement([RAMPED_MOVEMENT_PARAMETERS, RAMPED_MOVEMENT_PARAMETERS], arena);
  /** Player 0 at x 30000 walking back with `vx` -200 (it faces right); ramped friction is 45. */
  const moving: MovementSlice = [{ ...p0, x: 30_000, vx: -200 }, p1];
  const tick = (inputs: FrameInputs, guarding?: readonly [boolean, boolean]) =>
    updateMovement(moving, { frame: 5, inputs, arena, ...(guarding ? { guarding } : {}) });

  it('a guarding fighter does not walk: a horizontal input only decelerates', () => {
    const idle = tick([0, 0]).slice[0];
    expect(idle).toEqual({ ...moving[0], x: 29_845, vx: -155 });
    for (const input of [LEFT, RIGHT, LEFT | RIGHT]) {
      expect(tick([input, 0], [true, false]).slice[0], `input ${input}`).toEqual(idle);
    }
    // Not guarding, the same inputs walk; only the flagged player is affected.
    expect(tick([LEFT, 0]).slice[0].vx).toBeLessThan(-200);
    expect(tick([LEFT, LEFT], [true, false])).toMatchObject({
      slice: [idle, tick([0, LEFT]).slice[1]],
    });
  });

  it('a guarding fighter jumps, crouches and turns as without the flag', () => {
    for (const input of [UP, UP | LEFT, UP | RIGHT, DOWN, DOWN | LEFT, 0]) {
      expect(tick([input, 0], [true, false]), `input ${input}`).toEqual(tick([input, 0]));
    }
    expect(tick([UP | LEFT, 0], [true, false]).events).toEqual([
      { type: 'jump', frame: 5, player: 0 },
    ]);
    expect(tick([LEFT, RIGHT], [false, false])).toEqual(tick([LEFT, RIGHT]));
  });
});

describe('frozen ticks, applied velocities and pushed fighters', () => {
  const arena = DEFAULT_ARENA_RULES;
  const [p0, p1] = initialMovement([RAMPED_MOVEMENT_PARAMETERS, RAMPED_MOVEMENT_PARAMETERS], arena);
  type Extra = Pick<MovementContext, 'locked' | 'frozen' | 'velocity' | 'pushed'>;
  const tick = (slice: MovementSlice, extra: Extra = {}, inputs: FrameInputs = [0, 0]) =>
    updateMovement(slice, { frame: 5, inputs, arena, ...extra });

  it('a frozen tick returns the slice unchanged, with no events, whatever is held or applied', () => {
    const slice: MovementSlice = [
      { ...p0, x: 30_000, vx: 200 },
      { ...p1, y: 50, vx: -300, vy: -400, grounded: false },
    ];
    const before = JSON.stringify(slice);
    const result = tick(
      slice,
      {
        frozen: true,
        velocity: [
          { vx: 900, vy: 0 },
          { vx: 100, vy: 700 },
        ],
        pushed: [true, true],
      },
      [UP | RIGHT, LEFT],
    );
    expect(result).toEqual({ slice, events: [] });
    expect(result.slice).toBe(slice);
    expect(JSON.stringify(slice)).toBe(before);
    // The same tick unfrozen moves both and lands player 1.
    const moved = tick(slice);
    expect(moved.slice.map((f) => f.x)).toEqual([30_155, 71_700]);
    expect(moved.events).toEqual([{ type: 'land', frame: 5, player: 1 }]);
    expect(tick(slice, { frozen: false })).toEqual(moved);
  });

  it('an applied velocity takes effect on that tick, in place of input, friction and gravity', () => {
    // Grounded with vy ≤ 0: only vx is taken; the tick moves by the full 900, friction (45)
    // starts next tick. (vy > 0 lifts the fighter off the ground: next test.)
    const grounded: MovementSlice = [{ ...p0, x: 30_000, vx: -200 }, p1];
    const velocity = [{ vx: 900, vy: -5000 }, null] as const;
    for (const inputs of [
      [0, 0],
      [UP | LEFT, 0],
    ] as const) {
      const first = tick(grounded, { velocity, locked: [true, false] }, inputs);
      expect(first.slice[0]).toEqual({ ...grounded[0], x: 30_900, vx: 900 });
      expect(first.slice[1]).toEqual(p1);
      expect(first.events).toEqual([]);
      const second = tick(first.slice, { locked: [true, false] }, inputs);
      expect(second.slice[0]).toMatchObject({ x: 31_755, vx: 855, y: 0, vy: 0, grounded: true });
    }
    // Airborne: vx and vy are replaced and there is no gravity on this tick; gravity (90) is
    // back on the next one.
    const airborne: MovementSlice = [p0, { ...p1, y: 4000, vx: -300, vy: -250, grounded: false }];
    const launched = tick(airborne, { velocity: [null, { vx: 350, vy: 600 }] });
    expect(launched.slice[1]).toEqual({ ...airborne[1], x: 72_350, y: 4600, vx: 350, vy: 600 });
    expect(tick(launched.slice).slice[1]).toMatchObject({ x: 72_700, y: 5110, vx: 350, vy: 510 });
    // A downward velocity that reaches the ground lands on the same tick.
    const spiked = tick(airborne, { velocity: [null, { vx: 0, vy: -4000 }] });
    expect(spiked.slice[1]).toMatchObject({ y: 0, vy: 0, grounded: true });
    expect(spiked.events).toEqual([{ type: 'land', frame: 5, player: 1 }]);
  });

  it('a grounded fighter given vy > 0 leaves the ground, falls under gravity and lands', () => {
    // Crouching and grounded; vy 300 lifts it on this tick (no jump event), gravity (90) acts
    // from the next tick, and it lands through rule 2 with a land event.
    const crouched: MovementSlice = [{ ...p0, x: 30_000, crouching: true }, p1];
    const first = tick(crouched, {
      velocity: [{ vx: -100, vy: 300 }, null],
      locked: [true, false],
    });
    expect(first.slice[0]).toEqual({
      ...crouched[0],
      x: 29_900,
      y: 300,
      vx: -100,
      vy: 300,
      grounded: false,
      crouching: false,
    });
    expect(first.events).toEqual([]);
    const ys: number[] = [];
    let slice = first.slice;
    let events: readonly MovementEvent[] = [];
    while (!slice[0].grounded) {
      ({ slice, events } = tick(slice, { locked: [true, false] }));
      ys.push(slice[0].y);
    }
    // 300 + 210 + 120 + 30 − 60 − 150 − 240 − 330 ≤ 0: lands on the 7th tick after take-off.
    expect(ys).toEqual([510, 630, 660, 600, 450, 210, 0]);
    expect(slice[0]).toMatchObject({ y: 0, vy: 0, grounded: true, x: 29_200, vx: -100 });
    expect(events).toEqual([{ type: 'land', frame: 5, player: 0 }]);
  });

  it('a pushed fighter gives what the wall removes from its step to the other fighter', () => {
    // Standing half-width 3500: the right wall holds x at 92500. Player 1 is 400 short of it
    // and takes a 1000 step: 400 for itself, 600 moves player 0 the other way.
    const near: MovementSlice = [
      { ...p0, x: 80_000 },
      { ...p1, x: 92_100 },
    ];
    const context: Extra = {
      locked: [true, true],
      velocity: [null, { vx: 1000, vy: 0 }],
      pushed: [false, true],
    };
    const first = tick(near, context);
    expect(first.slice.map((f) => [f.x, f.vx])).toEqual([
      [79_400, 0],
      [92_500, 1000],
    ]);
    expect(first.events).toEqual([{ type: 'wall-contact', frame: 5, player: 1, side: 'right' }]);
    // Pinned: the wall keeps the pushed fighter's vx, which decays by friction (45), and the
    // whole step goes to the other fighter, whose own vx stays 0.
    const second = tick(first.slice, { locked: [true, true], pushed: [false, true] });
    expect(second.slice.map((f) => [f.x, f.vx])).toEqual([
      [78_445, 0],
      [92_500, 955],
    ]);
    expect(second.events).toEqual([]);
    // Without `pushed` the wall stops the fighter (rule 6) and nothing is transferred.
    const plain = tick(near, { locked: [true, true], velocity: [null, { vx: 1000, vy: 0 }] });
    expect(plain.slice.map((f) => [f.x, f.vx])).toEqual([
      [80_000, 0],
      [92_500, 0],
    ]);
    // A pushed fighter away from the walls transfers nothing.
    const open: MovementSlice = [p0, { ...p1, x: 60_000 }];
    expect(tick(open, context).slice.map((f) => f.x)).toEqual([24_000, 61_000]);
  });

  it('the transfer stops at the other fighter’s own wall and mirrors exactly', () => {
    // A 20000 arena: player 0 is 300 from the left wall when player 1, pinned right, is pushed.
    const narrow = { width: 20_000 };
    const slice: MovementSlice = [
      { ...p0, x: 3800 },
      { ...p1, x: 16_500 },
    ];
    const context: Extra = {
      locked: [true, true],
      velocity: [null, { vx: 1000, vy: 0 }],
      pushed: [false, true],
    };
    const result = updateMovement(slice, { frame: 0, inputs: [0, 0], arena: narrow, ...context });
    expect(result.slice.map((f) => f.x)).toEqual([3500, 16_500]);
    expect(result.events).toEqual([{ type: 'wall-contact', frame: 0, player: 0, side: 'left' }]);

    const mirrored = updateMovement(mirrorSlice(slice, narrow.width), {
      frame: 0,
      inputs: [0, 0],
      arena: narrow,
      locked: [true, true],
      velocity: [null, { vx: -1000, vy: 0 }],
      pushed: [false, true],
    });
    expect(mirrored.slice).toEqual(mirrorSlice(result.slice, narrow.width));
    expect(mirrored.events).toEqual(result.events.map(mirrorEvent));
  });

  it('omitting frozen, velocity and pushed is the same as passing their empty values', () => {
    const slice: MovementSlice = [
      { ...p0, x: 3600, vx: -300, facing: -1 },
      { ...p1, y: 50, vy: -400, grounded: false },
    ];
    for (const inputs of [
      [0, 0],
      [UP | RIGHT, LEFT],
    ] as const) {
      expect(
        tick(slice, { frozen: false, velocity: [null, null], pushed: [false, false] }, inputs),
      ).toEqual(tick(slice, {}, inputs));
    }
  });
});

describe('placed fighters', () => {
  const arena = DEFAULT_ARENA_RULES;
  const [p0, p1] = initialMovement(
    [DEFAULT_MOVEMENT_PARAMETERS, DEFAULT_MOVEMENT_PARAMETERS],
    arena,
  );
  const tick = (
    slice: MovementSlice,
    place: MovementContext['place'],
    inputs: FrameInputs = [0, 0],
  ) =>
    updateMovement(slice, {
      frame: 5,
      inputs,
      arena,
      locked: [false, true],
      ...(place ? { place } : {}),
    });

  it('sets x after integration, keeps the velocity, and walls and pushboxes still apply', () => {
    const slice: MovementSlice = [
      { ...p0, x: 40_000 },
      { ...p1, x: 47_000, vx: -400 },
    ];
    // In the open: exactly the placed x, behind player 0; the velocity is untouched (friction
    // ran on it), and player 0, unlocked, turns to face it.
    const behind = tick(slice, [null, 32_000]);
    expect(behind.slice.map((f) => [f.x, f.vx, f.facing])).toEqual([
      [40_000, 0, -1],
      [32_000, 0, -1],
    ]);
    // Past the wall: clamped to the wall (standing half-width 3000), with `wall-contact`.
    const wall = tick(slice, [null, -5000]);
    expect(wall.slice[1].x).toBe(3000);
    expect(wall.events).toEqual([{ type: 'wall-contact', frame: 5, player: 1, side: 'left' }]);
    // Onto the other fighter: the pushbox rule separates them (left by x).
    const onto = tick(slice, [null, 39_000]);
    expect(onto.slice.map((f) => f.x)).toEqual([42_500, 36_500]);
    // Player 0 walking this tick still walks: only the placed fighter's x is set.
    expect(tick(slice, [null, 32_000], [RIGHT, 0]).slice[0].x).toBe(40_400);
  });

  it('omitting place is the same as passing nulls', () => {
    const slice: MovementSlice = [p0, { ...p1, vx: -400 }];
    expect(tick(slice, [null, null], [RIGHT, LEFT])).toEqual(tick(slice, undefined, [RIGHT, LEFT]));
  });
});

describe('held fighters', () => {
  const arena = DEFAULT_ARENA_RULES;
  const [p0, p1] = initialMovement(
    [DEFAULT_MOVEMENT_PARAMETERS, DEFAULT_MOVEMENT_PARAMETERS],
    arena,
  );

  it('keep their position and velocity, ignoring input and an applied velocity', () => {
    // Player 1 airborne and moving: held, it neither falls nor moves; player 0 walks on.
    const slice: MovementSlice = [p0, { ...p1, y: 5000, vx: -300, vy: 200, grounded: false }];
    const held = updateMovement(slice, {
      frame: 5,
      inputs: [RIGHT, LEFT | UP],
      arena,
      locked: [false, true],
      velocity: [null, { vx: 900, vy: 0 }],
      held: [false, true],
    });
    expect(held.slice[1]).toEqual(slice[1]);
    expect(held.slice[0].x).toBe(p0.x + DEFAULT_MOVEMENT_PARAMETERS.walkAcceleration);
    expect(held.events).toEqual([]);
  });

  it('still take the pushbox rule; omitting held is the same as nobody', () => {
    const slice: MovementSlice = [
      { ...p0, x: 40_000, vx: 400 },
      { ...p1, x: 46_100 },
    ];
    const pushed = updateMovement(slice, {
      frame: 5,
      inputs: [RIGHT, 0],
      arena,
      held: [false, true],
    });
    // Player 0 walks 400 into player 1 (overlap 300): each is pushed half of it.
    expect(pushed.slice.map((f) => f.x)).toEqual([40_250, 46_250]);
    const context = { frame: 5, inputs: [RIGHT, LEFT] as const, arena };
    expect(updateMovement(slice, { ...context, held: [false, false] })).toEqual(
      updateMovement(slice, context),
    );
  });
});

describe('wallAt', () => {
  it('names the wall the pushbox in effect touches, by its edge exactly at 0 or the width', () => {
    const [standing] = initialMovement(
      [DEFAULT_MOVEMENT_PARAMETERS, DEFAULT_MOVEMENT_PARAMETERS],
      DEFAULT_ARENA_RULES,
    );
    const { width } = DEFAULT_ARENA_RULES;
    // Standing pushbox 6000 wide, airborne 4000.
    expect(wallAt({ ...standing, x: 3000 }, width)).toBe('left');
    expect(wallAt({ ...standing, x: 3001 }, width)).toBeNull();
    expect(wallAt({ ...standing, x: width - 3000 }, width)).toBe('right');
    expect(wallAt({ ...standing, x: width - 3001 }, width)).toBeNull();
    const airborne = { ...standing, grounded: false, y: 5000 };
    expect(wallAt({ ...airborne, x: 3000 }, width)).toBeNull();
    expect(wallAt({ ...airborne, x: width - 2000 }, width)).toBe('right');
  });
});

describe('schemas', () => {
  it('accept both placeholder sets and the default arena', () => {
    expect(movementParametersSchema.parse(DEFAULT_MOVEMENT_PARAMETERS)).toEqual(
      DEFAULT_MOVEMENT_PARAMETERS,
    );
    expect(movementParametersSchema.parse(RAMPED_MOVEMENT_PARAMETERS)).toEqual(
      RAMPED_MOVEMENT_PARAMETERS,
    );
    expect(arenaRulesSchema.parse(DEFAULT_ARENA_RULES)).toEqual({ width: 96_000 });
  });

  it('reject odd widths, non-positive or non-integer values and maxSeparation above width', () => {
    const rejects = (path: string[], value: unknown) => {
      const copy = JSON.parse(JSON.stringify(DEFAULT_MOVEMENT_PARAMETERS)) as Record<
        string,
        unknown
      >;
      let node = copy;
      for (const key of path.slice(0, -1)) node = node[key] as Record<string, unknown>;
      node[path.at(-1) ?? ''] = value;
      expect(movementParametersSchema.safeParse(copy).error?.issues[0]?.path).toEqual(path);
    };
    rejects(['pushboxes', 'standing', 'width'], 6001);
    rejects(['walkAcceleration'], 0);
    rejects(['groundFriction'], -1);
    rejects(['gravity'], 1.5);
    rejects(['pushboxes', 'airborne', 'height'], 0);
    expect(
      arenaRulesSchema.safeParse({ width: 1000, maxSeparation: 1001 }).error?.issues[0]?.path,
    ).toEqual(['maxSeparation']);
  });
});
