// The `pnpm balance` command as a pure function: arguments in, exit code and output out. No
// Node, DOM or React API; `scripts/balance.ts` is its thin Node entry. Later tickets add
// subcommands here.
import {
  ERROR_PRESETS,
  reportMarkdown,
  tournament,
  tournamentReport,
} from '@mortal-doctrine/analysis';
import { CHARACTERS, ROSTER, session } from './roster';

const PRESETS = Object.keys(ERROR_PRESETS) as (keyof typeof ERROR_PRESETS)[];
const DEFAULT_SEEDS = 5;
const DEFAULT_ERROR = 'strong';

export const USAGE = [
  'Usage: pnpm balance tournament [--characters a,b] [--seeds n] [--error preset]',
  '  subcommands: tournament',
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

/**
 * Runs the command line `args` (without `node` and the script). `tournament`: every plan of the
 * chosen characters against every plan, from both sides, over seeds `1..n` of the error preset;
 * the output is the Markdown report. A wrong argument gives exit code 1 and the valid values.
 */
export function run(args: readonly string[]): CommandResult {
  const [subcommand, ...rest] = args;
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
