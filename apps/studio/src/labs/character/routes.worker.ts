// The Routes panel's search worker (ticket 0640): one request in, the combo explorer run for its
// one situation, its progress and then its report out. The controller (`route-search.ts`)
// terminates it when the report arrives or the search is no longer wanted; nothing here outlives
// the search.
import { combos } from '@mortal-doctrine/analysis';
import { comboOptions, type RouteRequest, type RouteWorkerMessage } from './routes';

/** The worker's global, as far as this module uses it (the app is typed with the DOM lib). */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<RouteRequest>) => void) | null;
  postMessage(message: RouteWorkerMessage): void;
};

scope.onmessage = ({ data }) => {
  const post = (message: RouteWorkerMessage) => scope.postMessage(message);
  const report = combos({
    ...comboOptions(data),
    progress: (steps, budget) => post({ type: 'progress', steps, budget }),
  });
  post({ type: 'result', report });
};
