import { useState } from 'react';
import type { Fighter, Winner } from './roster';
import { MatchScreen, ResultScreen, SelectScreen, TitleScreen } from './screens';

type Picks = readonly [Fighter, Fighter];
type Screen =
  | { readonly name: 'title' }
  | { readonly name: 'select' }
  | { readonly name: 'match'; readonly picks: Picks }
  | { readonly name: 'result'; readonly picks: Picks; readonly winner: Winner };

// `?debug` adds the readouts and the Combat boxes toggle to the match screen; nothing else.
const DEBUG = new URLSearchParams(window.location.search).has('debug');

/** The game's flow: title → character select → match → result → rematch or back to select. */
export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'title' });
  const toSelect = () => setScreen({ name: 'select' });

  return (
    <main className="flex min-h-screen flex-col items-center gap-4 bg-neutral-950 p-6 text-neutral-100">
      <h1 className="text-3xl font-bold tracking-widest uppercase">Mortal Doctrine</h1>
      {screen.name === 'title' && <TitleScreen onStart={toSelect} />}
      {screen.name === 'select' && (
        <SelectScreen onReady={(picks) => setScreen({ name: 'match', picks })} />
      )}
      {screen.name === 'match' && (
        <MatchScreen
          picks={screen.picks}
          debug={DEBUG}
          onResult={(winner) => setScreen({ name: 'result', picks: screen.picks, winner })}
          onSelect={toSelect}
        />
      )}
      {screen.name === 'result' && (
        <ResultScreen
          winner={screen.winner}
          onRematch={() => setScreen({ name: 'match', picks: screen.picks })}
          onSelect={toSelect}
        />
      )}
    </main>
  );
}
