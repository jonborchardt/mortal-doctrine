// The `pnpm balance` command as a pure function: arguments in, exit code and output out. No
// Node, DOM or React API; `scripts/balance.ts` is its thin Node entry. Later tickets add
// subcommands here.
import {
  ERROR_PRESETS,
  matchup,
  matchupMarkdown,
  reportMarkdown,
  rosterMarkdown,
  tournament,
  tournamentReport,
} from '@mortal-doctrine/analysis';
import { CHARACTERS, MATCHUPS, ROSTER, session } from './roster';

const PRESETS = Object.keys(ERROR_PRESETS) as (keyof typeof ERROR_PRESETS)[];
const DEFAULT_SEEDS = 5;
const DEFAULT_ERROR = 'strong';

export const USAGE = [
  'Usage: pnpm balance tournament [--characters a,b] [--seeds n] [--error preset]',
  '       pnpm balance matchup [<attacker> <defender>]',
  '  subcommands: tournament, matchup',
  `  matchup: both of ${CHARACTERS.join(', ')}, or neither (every ordered pair, flags only)`,
  `  --characters: ${CHARACTERS.join(', ')} (default: all)`,
  `  --seeds: a positive integer (default ${DEFAULT_SEEDS})`,
  `  --error: ${PRESETS.join(', ')} (default ${DEFAULT_ERROR})`,
].join('\n');

export interface CommandResult {
  readonly exitCode: number;
  readonly output: string;
}

const failure = (problem: string): CommandResult => ({
  exitCode: 1,
  output: `${problem}\n${USAGE}`,
});

const isCharacter = (id: string): id is (typeof CHARACTERS)[number] =>
  (CHARACTERS as readonly string[]).includes(id);

/** `matchup`: one ordered pair's table, or with no argument every ordered pair's flags. */
function runMatchup(rest: readonly string[], fighters: typeof MATCHUPS): CommandResult {
  if (!rest.every(isCharacter)) {
    return failure(`Unknown character "${rest.find((id) => !isCharacter(id))}".`);
  }
  const [attacker, defender] = rest;
  const pair = (one: (typeof CHARACTERS)[number], two: (typeof CHARACTERS)[number]) =>
    matchup({ attacker: fighters[one], defender: fighters[two], session });
  if (rest.length === 0) {
    const pairs = CHARACTERS.flatMap((one) => CHARACTERS.map((two) => pair(one, two)));
    return { exitCode: 0, output: rosterMarkdown(pairs) };
  }
  if (rest.length !== 2 || attacker === undefined || defender === undefined) {
    return failure('matchup needs an attacker and a defender, or no argument.');
  }
  return { exitCode: 0, output: matchupMarkdown(pair(attacker, defender)) };
}

/**
 * Runs the command line `args` (without `node` and the script). `tournament`: every plan of the
 * chosen characters against every plan, from both sides, over seeds `1..n` of the error preset;
 * the output is the Markdown report. `matchup`: the matchup matrix of an attacker against a
 * defender, or the flags of every ordered pair, over `fighters` (the roster's entries; a test
 * passes shorter move tables). A wrong argument gives exit code 1 and the valid values.
 */
export function run(args: readonly string[], fighters = MATCHUPS): CommandResult {
  const [subcommand, ...rest] = args;
  if (subcommand === 'matchup') return runMatchup(rest, fighters);
  if (subcommand !== 'tournament') {
    return failure(
      subcommand === undefined ? 'No subcommand.' : `Unknown subcommand "${subcommand}".`,
    );
  }
  let characters: readonly string[] = CHARACTERS;
  let seeds = DEFAULT_SEEDS;
  let error: string = DEFAULT_ERROR;
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    const value = rest[index + 1];
    if (value === undefined) return failure(`${flag} needs a value.`);
    if (flag === '--characters') characters = value.split(',');
    else if (flag === '--seeds') {
      if (!/^[1-9]\d*$/.test(value))
        return failure(`--seeds "${value}" is not a positive integer.`);
      seeds = Number(value);
    } else if (flag === '--error') error = value;
    else return failure(`Unknown option "${flag}".`);
  }
  const unknown = characters.find((id) => !(CHARACTERS as readonly string[]).includes(id));
  if (unknown !== undefined) return failure(`Unknown character "${unknown}".`);
  const preset = error as keyof typeof ERROR_PRESETS;
  if (!PRESETS.includes(preset)) return failure(`Unknown error preset "${error}".`);
  const options = {
    entrants: ROSTER.filter(({ character }) => characters.includes(character)),
    session,
    error: ERROR_PRESETS[preset],
    seeds,
  };
  return {
    exitCode: 0,
    output: reportMarkdown(tournamentReport(options, [...tournament(options)])),
  };
}
