// A lab's selection in the URL query (ticket 0548): what the Character Lab and the Animation Lab
// read on mount and keep current, so a selection survives a hot update, an invalid edit and a
// reload. `resolveSelection` and `clipEntries` are pure (the Node tests run them); the two query
// functions touch `window`.
import type { Clip } from '@mortal-doctrine/animation';
import type { ClipTable } from '@mortal-doctrine/match-view';

/** Something selectable by id (a move, a clip) with its last frame. */
export interface SelectionEntry {
  readonly id: string;
  readonly last: number;
}

/** `frame` within `0..last`; 0 for a non-number. */
export const clampFrame = (frame: number, last: number): number =>
  Number.isNaN(frame) ? 0 : Math.min(Math.max(frame, 0), last);

/** The entry with `id`, or the first entry when there is none (any more). */
export const findById = <T extends { readonly id: string }>(
  entries: readonly [T, ...T[]],
  id: string | null,
): T => entries.find((candidate) => candidate.id === id) ?? entries[0];

/**
 * A wanted `id` and `frame` against what a definition has now: the entry with that id, or the
 * first entry when it is gone; the frame clamped to `0..last` of that entry (0 for a non-number).
 * `undefined` when there is nothing to select.
 */
export function resolveSelection<T extends SelectionEntry>(
  entries: readonly T[],
  id: string | null,
  frame: number,
): { readonly entry: T; readonly frame: number } | undefined {
  const entry = entries.find((candidate) => candidate.id === id) ?? entries[0];
  if (!entry) return undefined;
  return { entry, frame: clampFrame(frame, entry.last) };
}

/**
 * A clip of a `ClipTable` under its table key (`moves.light`, `hitstun.standing`, `idle`,
 * `neutral.old.idle`).
 */
export interface ClipEntry extends SelectionEntry {
  readonly clip: Clip;
}

/** `clip` under `id`. `last` is the clip's duration (the playhead's last position). */
export const clipEntry = (id: string, clip: Clip): ClipEntry => ({ id, clip, last: clip.duration });

/**
 * Every clip of `table`, one entry per table key. Keys, not clip ids: several keys may share one
 * clip.
 */
export function clipEntries(table: ClipTable): ClipEntry[] {
  const { moves, hitstun, blockstun, throws, neutral, ...single } = table;
  const group = (name: string, clips: Iterable<readonly [string, Clip]>) =>
    [...clips].map(([id, clip]) => clipEntry(`${name}.${id}`, clip));
  return [
    ...group('moves', moves),
    ...group('hitstun', Object.entries(hitstun)),
    ...group('blockstun', Object.entries(blockstun)),
    ...group('throws', throws),
    // The match clips are optional in the type; a loaded character has them all. The table's
    // `stateAttachment` and `attachmentsByMode` are not clips.
    ...Object.entries(single).flatMap(([id, clip]) =>
      clip && 'duration' in clip ? [clipEntry(id, clip)] : [],
    ),
    // The neutral clips of each listed mode value: `neutral.<value>.<idle|walk|crouch|air>`.
    ...Object.entries(neutral?.values ?? {}).flatMap(([value, clips]) =>
      group(`neutral.${value}`, Object.entries(clips)),
    ),
  ];
}

/** The value of `key` in the page's query, or `null`. */
export const queryValue = (key: string): string | null =>
  new URLSearchParams(window.location.search).get(key);

/** `queryValue` as a whole number; `NaN` when missing or not a number. */
export const queryFrame = (): number => Number.parseInt(queryValue('frame') ?? '', 10);

/** Sets `values` in the page's query in place (`null` removes a key): no navigation, no history entry. */
export function replaceQuery(values: Readonly<Record<string, string | number | null>>): void {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(values)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, String(value));
  }
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
}
