import { Suspense, useEffect, useState } from 'react';
import { Realm, type Focus } from './realm/Realm.tsx';
import { March, Promenade, Travellers, type MarchOrder } from './realm/People.tsx';
import { Lives } from './realm/Lives.tsx';
import { Traffic } from './realm/Traffic.tsx';
import { Watch } from './realm/Watch.tsx';
import { Jobs } from './realm/Jobs.tsx';
import { ShopSigns } from './realm/Shops.tsx';
import { DayNight } from './realm/DayNight.tsx';
/** ?nolives leaves the townsfolk out (to measure what they cost). */
const NO_LIVES = new URLSearchParams(location.search).has('nolives');
const NO_TRAFFIC = new URLSearchParams(location.search).has('notraffic');
const NO_DAY = new URLSearchParams(location.search).has('noday');
import { EnvViewer, Viewer } from './Viewer.tsx';
import { Arena } from './realm/Race.tsx';
import { RaceHud } from './RaceHud.tsx';
import { useRace } from './realm/race.ts';
import { NearMark, NearPill } from './NearMark.tsx';
import { CAPITAL, HOUSES } from './realm/layout.ts';
import { PlayerWorld } from './realm/Player.tsx';
import { Outdoors } from './realm/Realm.tsx';
import { StoryWorld } from './realm/Story.tsx';
import { PlayHud } from './PlayHud.tsx';
import { LOW, setMode, useBoot, usePlay } from './realm/play.ts';
import { Loader } from './Loader.tsx';
import { Rotate } from './Rotate.tsx';
import { ledger } from './realm/ledger.ts';
import { startChain } from './chain/ChainBar.tsx';
import { useChain } from './chain/evm.ts';
import { OFFLINE } from './realm/offline.ts';
import { Oops } from './Oops.tsx';

const DEMO_MARCH: MarchOrder = { id: 'demo', from: 1, to: 2, started: 0 };

export function App() {
  // The model viewers (?view=, ?env=) are tools for building the game, not part of it.
  const q = new URLSearchParams(location.search), view = import.meta.env.DEV && q.get('view'), env = import.meta.env.DEV && q.get('env');
  if (env) return <div className="app"><Suspense fallback={null}><EnvViewer name={env} /></Suspense></div>;
  if (view) return <div className="app"><Viewer name={view} /></div>;
  return <Oops><Game /></Oops>;
}

function Game() {
  const [focus, setFocus] = useState<Focus>();
  const [picked, setPicked] = useState<number | 'capital'>();
  const pick = (k: number | 'capital') => {
    setPicked(k);
    const [x, z] = k === 'capital' ? CAPITAL.pos : HOUSES[k].pos;
    setFocus({ x: x + (k === 'capital' ? 30 : 0), z, dist: k === 'capital' ? 260 : 150 });
  };
  const watching = useRace().watch;
  const mode = usePlay().mode;
  const account = useChain().account;
  const ready = useBoot();
  useEffect(() => { startChain(); }, []);
  const h = typeof picked === 'number' && !watching && mode === 'map' ? HOUSES[picked] : undefined;
  return (
    <div className="app">
      <Realm focus={focus} onPick={pick}>
        <Outdoors>
        {ready && <>
        <Suspense fallback={null}><Arena /></Suspense>
        <Suspense fallback={null}><Travellers url="/models/peasant-m.glb" count={LOW ? 9 : 22} followable /></Suspense>
        <Suspense fallback={null}><Travellers url="/models/peasant-f.glb" count={LOW ? 7 : 18} /></Suspense>
        <Suspense fallback={null}><Travellers url="/models/soldier.glb" count={LOW ? 3 : 8} /></Suspense>
        {!NO_LIVES && <Suspense fallback={null}><Lives /></Suspense>}
        {!NO_TRAFFIC && <Suspense fallback={null}><Traffic /></Suspense>}
        <Suspense fallback={null}><Watch /></Suspense>
        <Suspense fallback={null}><Jobs /></Suspense>
        <Suspense fallback={null}><ShopSigns /></Suspense>
        {HOUSES.map((h) => <Suspense key={h.id} fallback={null}><Promenade house={h.id} url={`/models/${h.lord}.glb`} /></Suspense>)}
        <Suspense fallback={null}><March url="/models/soldier.glb" order={DEMO_MARCH} ranks={LOW ? 4 : 8} /></Suspense>
        {ledger.marches.map((m) => <Suspense key={m.id} fallback={null}><March url="/models/soldier.glb" order={m} ranks={LOW ? 3 : 6} /></Suspense>)}
        </>}
        </Outdoors>
        {/* Outside the Outdoors group: its lamp lights stay in the scene (dark) in the halls. */}
        {ready && !NO_DAY && <DayNight />}
        {ready && <Suspense fallback={null}><PlayerWorld /></Suspense>}
        {ready && <Suspense fallback={null}><StoryWorld /></Suspense>}
      </Realm>
      {mode === 'map' && <RaceHud />}
      <Oops soft><PlayHud /></Oops>
      <Loader />
      <Rotate />
      {mode !== 'play' && <header className="top">
        <div className="mark">Crown</div>
        <div className="sub">The realm of Vael · eight houses · one Ashen Throne</div>
        <NearPill />
        <div className="top-actions">
          <a className="ghost proof-link" href="/proof" target="_blank" rel="noreferrer" title="Every $CROWN number, rebuilt from the chain">Proof</a>
          {mode === 'map' && <button className="ghost" onClick={() => { setPicked(undefined); setFocus({ x: 0, z: 60, dist: 980 }); }}>The whole realm</button>}
          <button className="seat-btn" onClick={() => setMode('play')}>{account || OFFLINE ? 'Take your seat' : 'Sign in & take your seat'}</button>
        </div>
      </header>}
      {h && (
        <aside className="card" style={{ ['--c' as string]: h.colors[0], ['--c2' as string]: h.colors[1] }}>
          <div className="eyebrow">{h.seat} · {h.land}</div>
          <h1>House {h.name}</h1>
          <p className="sigil">{h.sigil}</p>
        </aside>
      )}
    </div>
  );
}
