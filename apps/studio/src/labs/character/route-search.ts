// The Routes panel's search controller (ticket 0640): it owns the search worker. One worker per
// search, terminated when its report arrives, on Cancel, on `dispose` (the panel unmounts) and
// when the selection changes; a message from a worker it terminated changes nothing. Headless: the
// worker comes from a factory, so the Node tests drive it with a fake.
import type { ComboReport } from '@mortal-doctrine/analysis';
import type { RouteRequest, RouteSelection, RouteWorkerMessage } from './routes';

/** What the controller uses of a `Worker`. */
export interface SearchWorker {
  onmessage: ((event: { readonly data: RouteWorkerMessage }) => void) | null;
  onerror: ((event: { readonly message?: string }) => void) | null;
  postMessage(request: RouteRequest): void;
  terminate(): void;
}

export type SearchStatus =
  | { readonly kind: 'idle' }
  | { readonly kind: 'running'; readonly steps: number; readonly budget: number }
  | { readonly kind: 'cancelled'; readonly steps: number; readonly budget: number }
  | { readonly kind: 'done'; readonly request: RouteRequest; readonly report: ComboReport }
  | { readonly kind: 'failed'; readonly message: string };

export interface SearchController {
  readonly status: SearchStatus;
  /**
   * The selection the panel shows. A different one than before stops the running search and
   * forgets the last result.
   */
  select(selection: RouteSelection): void;
  /** Starts a search of `request` (its selection becomes the current one), stopping any other. */
  run(request: RouteRequest): void;
  /** Stops the running search: `cancelled`. Nothing when none runs. */
  cancel(): void;
  /** Stops the running search for good: later calls and messages change nothing. */
  dispose(): void;
}

const IDLE: SearchStatus = { kind: 'idle' };
const keyOf = ({
  attacker,
  defender,
  starter,
  named,
  meter,
  position,
  stance,
  hit,
}: RouteSelection) =>
  JSON.stringify([attacker, defender, starter, named, meter, position, stance, hit]);

/** A controller creating its workers with `create`, telling `onChange` each new status. */
export function createSearchController(
  create: () => SearchWorker,
  onChange: (status: SearchStatus) => void,
): SearchController {
  let status: SearchStatus = IDLE;
  let worker: SearchWorker | null = null;
  let selected: string | undefined;
  let disposed = false;
  const set = (next: SearchStatus) => {
    status = next;
    onChange(next);
  };
  const stop = () => {
    const running = worker;
    worker = null;
    if (!running) return;
    running.onmessage = null;
    running.onerror = null;
    running.terminate();
  };
  return {
    get status() {
      return status;
    },
    select(selection) {
      if (disposed) return;
      const key = keyOf(selection);
      if (key === selected) return;
      selected = key;
      stop();
      if (status.kind !== 'idle') set(IDLE);
    },
    run(request) {
      if (disposed) return;
      stop();
      selected = keyOf(request);
      const own = create();
      worker = own;
      // Ignored once `stop` has run, even when the message was already queued.
      const live = () => worker === own;
      own.onmessage = ({ data }) => {
        if (!live()) return;
        if (data.type === 'progress') {
          set({ kind: 'running', steps: data.steps, budget: data.budget });
        } else {
          stop();
          set({ kind: 'done', request, report: data.report });
        }
      };
      own.onerror = (event) => {
        if (!live()) return;
        stop();
        set({ kind: 'failed', message: event.message ?? 'the search worker failed' });
      };
      set({ kind: 'running', steps: 0, budget: request.budget });
      own.postMessage(request);
    },
    cancel() {
      const current = status;
      if (disposed || current.kind !== 'running') return;
      stop();
      set({ kind: 'cancelled', steps: current.steps, budget: current.budget });
    },
    dispose() {
      disposed = true;
      stop();
    },
  };
}
