// The HUD for play mode: taking a seat, the "E" prompt, the controls, your purse, and the panel behind each place.
import { useEffect, useState } from 'react';
import { BODIES, openPanel, pause, play, practise, setMode, takeSeat, usePlay, type Prompt } from './realm/play.ts';
import { QUALITIES, QUALITY, QUALITY_NAME, setQuality } from './realm/quality.ts';
import { HOUSES } from './realm/layout.ts';
import { PRACTICE_CLAIM, fmt, ledger } from './realm/ledger.ts';
import { live, setWatch, useRace, laneLen, laneR, M, MID, standings } from './realm/race.ts';
import { RaceHud } from './RaceHud.tsx';
import { startDrive } from './realm/drive.ts';
import { NearMark, RobinhoodChain } from './NearMark.tsx';
import { FullMap, RaceTicker, Radar, openMap, waypoint } from './Radar.tsx';
import { PLACES, STABLES } from './realm/places.ts';
import { NearPill } from './NearMark.tsx';
import { Bark, AreaName, Card, Objective, Status, Talk, Tips, WatchHud } from './StoryHud.tsx';
import { Touch } from './Touch.tsx';
import { TOUCH } from './realm/play.ts';
import { GameHud } from './games/GameHud.tsx';
import { ShopPanel } from './ShopPanel.tsx';
import { Fade, RoadBar } from './StoryHud.tsx';
import { LORDS, beatenHouse, nextHint, nextHouse, road, story } from './realm/missions.ts';
import { doorOf, libDoor, roomOf } from './realm/rooms.ts';
import { ChainBar } from './chain/ChainBar.tsx';
import { claimFaucet, claimPracticeCrown, join } from './chain/game.ts';
import { ADDR, CONTRACT, EXPLORER, onChain, openSignIn, short, units, useChain } from './chain/evm.ts';
import { SignIn } from './chain/SignIn.tsx';
import { JUDGE, JudgeCard } from './JudgeCard.tsx';
import { OFFLINE } from './realm/offline.ts';
import { musicOn, setMusic } from './realm/music.ts';
import './realm/cues.ts'; // doors, pages, clicks and the Mint clerk follow play from here

export function PlayHud() {
  const p = usePlay();
  const watching = useRace().watch && !p.racing && !p.game;
  const c = useChain();
  return (
    <>
      {p.picking && <SeatPicker />}
      {!OFFLINE && c.signingIn && <SignIn suggest={c.signInHint || play.seat?.name} />}
      {!OFFLINE && JUDGE && <JudgeCard />}
      {p.mode === 'play' && p.seat && !p.picking && (
        <>
          {p.racing && <DriveHud />}
          {!p.racing && !p.game && p.inside < 0 && <Radar size={TOUCH ? 108 : 210} />}
          {!p.racing && !p.game && p.inside < 0 && !p.panel && !watching && <RaceTicker />}
          <Status />
          <WatchHud />
          {!p.game && !p.racing && <ChainBar />}
          <AreaName />
          <RoadBar />
          {watching && <RaceHud />}
          {!p.panel && !p.racing && !p.game && !watching && <Objective />}
          {p.prompt && !p.driving && !p.panel && !p.racing && !p.game && !story.talk && !watching && <div className="prompt"><kbd>E</kbd><b>{p.prompt.verb}</b> {p.prompt.what}</div>}
          {p.racing && !TOUCH && <Help />}
          {!p.game && <Tips />}
          <Talk />
          <Bark />
          <Card />
          {TOUCH && <Touch />}
          <FullMap />
          {p.panel && <Panel prompt={p.panel} />}
          {p.paused && <Pause />}
          <GameHud />
          <Fade />
        </>
      )}
    </>
  );
}

const nth = (n: number) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th');

/** Your place, lap, lane and whips while you drive. */
function DriveHud() {
  const race = useRace().race;
  const h = play.seat!.house, x = HOUSES[h];
  if (race.driver !== h) {
    return <div className="drive-hud wait" style={{ ['--c' as string]: x.colors[0] }}><b>At the stables</b><span>You take the reins of House {x.name} in the next race. Watching {race.cup.name} until then.</span></div>;
  }
  const order = standings(race), you = race.runners[h], place = order.indexOf(you) + 1;
  const lap = Math.min(race.cup.laps, Math.floor(you.p) + 1);
  const ahead = order[place - 2];
  const gap = ahead ? Math.round(((ahead.p - you.p) * MID) / M) : 0;
  return (
    <div className="drive-hud" style={{ ['--c' as string]: x.colors[0] }}>
      <div className="big">{race.phase === 'parade' ? `${Math.max(0, Math.ceil(9 - race.t))}` : nth(place)}<small>{race.phase === 'parade' ? 'to the off' : `of ${order.length}`}</small></div>
      <div className="rows">
        <b>{race.cup.name}</b>
        <span>{race.phase === 'parade' ? `Lane ${you.lane + 1} · under starter's orders` : you.finish !== undefined ? `Finished in ${you.finish.toFixed(1)}s` : `Lap ${lap} of ${race.cup.laps} · lane ${Math.round(you.tl) + 1}${ahead ? ` · ${gap} m behind ${HOUSES[ahead.house].name}` : ' · leading'}`}</span>
        <span className="whips">{Array.from({ length: 3 }, (_, i) => <i key={i} className={i < race.yourWhips ? 'on' : ''} />)} whips{you.want ? <em className="wait">Waiting for the lane to clear…</em> : you.blocked ? <em>Boxed in, change lane</em> : null}</span>
      </div>
    </div>
  );
}

function Help() {
  const p = usePlay();
  const rows = p.racing
    ? [['A D', 'change lane'], ['Space', 'whip'], ['Esc', 'leave the race']]
    : p.driving
      ? [['W S', 'drive and brake'], ['A D', 'steer'], ['Space', 'crack the whip'], ['E', 'step down']]
      : [['W A S D', 'walk'], ['Shift', 'run'], ['Mouse', 'look (click to lock)'], ['E', 'use or ride'], ['C', 'call your chariot']];
  return <div className="help">{rows.map(([k, v]) => <div key={k}><kbd>{k}</kbd>{v}</div>)}</div>;
}

function SeatPicker() {
  const [body, setBody] = useState(play.seat?.body ?? 'lord-ram');
  const [house, setHouse] = useState(play.seat?.house ?? 2);
  const [name, setName] = useState(play.seat?.name ?? '');
  const [motto, setMotto] = useState(play.seat?.motto ?? '');
  const [entering, setEntering] = useState(false);
  const c = useChain();
  const h = HOUSES[house];
  const seat = () => ({ body, house, name: name.trim() || 'A nameless lord', motto: motto.trim() });
  // Signed in: take the seat, and raise the chosen banner on chain (the Realm's join) if you haven't yet.
  const enter = async () => {
    if (OFFLINE) { practise(); takeSeat(seat()); return; }
    if (!c.account) { openSignIn(name); return; }
    if (c.me && c.me.house === undefined) {
      setEntering(true);
      try { await join(house); } catch { /* the chain bar shows why; you can join at the Mint */ }
      setEntering(false);
    }
    takeSeat({ ...seat(), house: c.me?.house ?? house });
  };
  return (
    <div className="scrim">
      <form className="picker" style={{ ['--c' as string]: h.colors[0], ['--c2' as string]: h.colors[1] }}
        onSubmit={(e) => { e.preventDefault(); void enter(); }}>
        <div className="eyebrow">The realm of Vael</div>
        <h1>Take your seat</h1>
        {!OFFLINE && <div className={`wallet-step ${c.account ? 'on' : ''}`}>
          <NearMark size={22} />
          {c.account ? (
            <div><b>{c.me?.name || short(c.account)}</b><span>{c.me?.house !== undefined
              ? `${fmt(c.balance)} $CROWN. You ride under the banner of House ${HOUSES[c.me.house].name}. Hall rounds and bets all sign in this browser, with no popups.`
              : `${fmt(c.balance)} $CROWN. Pick your banner below. Hall rounds and bets all sign in this browser, with no popups.`}</span></div>
          ) : (
            <div><b>Sign in to play</b><span>With Google or just a name. You get a key in this browser, a little gas and some test $CROWN on Robinhood Chain testnet. No wallet needed.</span></div>
          )}
          {!c.account && <button type="button" className="near-btn" onClick={() => openSignIn(name)} disabled={!!c.busy}>Sign in</button>}
          {c.error && !c.busy && <p className="err">{c.error}</p>}
        </div>}
        <label>Who walks for you</label>
        <div className="chips">{BODIES.map((b) => <button type="button" key={b.id} className={b.id === body ? 'on' : ''} onClick={() => setBody(b.id)}>{b.name}</button>)}</div>
        <label>Your banner · your own hall, and the chariot you drive</label>
        <div className="houses">{HOUSES.map((x) => {
          // Raised on chain already: that's your banner for now.
          const locked = c.me?.house !== undefined && c.me.house !== x.id;
          return (
            <button type="button" key={x.id} disabled={locked} className={x.id === (c.me?.house ?? house) ? 'on' : ''} style={{ ['--c' as string]: x.colors[0], ['--c2' as string]: x.colors[1] }} onClick={() => setHouse(x.id)}>
              <i /><span><b>{x.name}</b><small>{x.sigil}</small></span>
            </button>
          );
        })}</div>
        <div className="row2">
          <div><label htmlFor="nm">Your name</label><input id="nm" value={name} maxLength={28} placeholder="Ser Ada of Vinehold" onChange={(e) => setName(e.target.value)} /></div>
          <div><label htmlFor="mo">Your words</label><input id="mo" value={motto} maxLength={40} placeholder="We do not kneel" onChange={(e) => setMotto(e.target.value)} /></div>
        </div>
        <div className="actions">
          <button type="button" className="ghost" onClick={() => { play.picking = false; setMode('map'); }}>Not now</button>
          {!OFFLINE && !c.account && <button type="button" className="link practise" onClick={() => { practise(); takeSeat(seat()); }}>Practice without signing in</button>}
          <button type="submit" className="go" disabled={entering || !!c.busy}>{entering ? `Raising the banner of House ${h.name}…` : c.account || OFFLINE ? `Ride under House ${HOUSES[c.me?.house ?? house].name}` : 'Sign in to enter'}</button>
        </div>
      </form>
    </div>
  );
}

const LORD_LINES: Record<number, string[]> = {
  0: ['Greywater remembers every debt. Do you?', 'The tide brings ships, and ships bring coin. Come back with either.'],
  1: ['Redfield feeds this realm. Remember that when you count your bread.', 'Boars do not bargain. We charge.'],
  2: ['Vinehold pours for friends and poisons for the rest. Which are you?', 'A golden ram climbs where others fall.'],
  3: ['The marsh swallows armies. Ask Corrin.', 'Speak softly. The asp hears everything.'],
  4: ['Pinewatch sees your march before you take a step.', 'Wisdom is patience with a long memory.'],
  5: ['Stonedeep has iron enough for every sword in Vael. For a price.', 'The bull does not move. The bull is moved for.'],
  6: ['Snow keeps High Marrow, and so does the queen.', 'The lynx waits on the ridge until you tire.'],
  7: ['From Gullcrest you can see every sail. Even yours.', 'The hawk strikes once.'],
};

function Panel({ prompt }: { prompt: Prompt }) {
  const close = () => openPanel(undefined);
  const mine = HOUSES[play.seat!.house];
  const h = (prompt.house !== undefined && HOUSES[prompt.house]) || mine;
  return (
    <div className="scrim" onClick={close}>
      <div className={`panel ${prompt.panel === 'seals' ? 'book' : ''}`} style={{ ['--c' as string]: h.colors[0] }} onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={close} aria-label="Close">Esc</button>
        {prompt.panel === 'mint' && <MintPanel />}
        {prompt.panel === 'lord' && <LordPanel house={h.id} />}
        {prompt.panel === 'council' && <ThronePanel />}
        {prompt.panel === 'library' && <Library />}
        {prompt.panel === 'race' && <RacePanel onGo={close} />}
        {prompt.panel === 'seals' && <RoadBook />}
        {(prompt.panel === 'tavern' || prompt.panel === 'smithy' || prompt.panel === 'shop') && <ShopPanel />}
      </div>
    </div>
  );
}

function MintPanel() {
  usePlay();
  useChain();
  return onChain() ? <ChainMint /> : <PracticeMint />;
}

/** On chain the Mint hands out test $CROWN from the faucet. */
function ChainMint() {
  const c = useChain();
  const me = c.me;
  const wait = (me?.faucetAt ?? 0) - Date.now(), mins = Math.ceil(wait / 60_000);
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(i); }, []);
  return (
    <>
      <div className="eyebrow">The Aldous Mint · Robinhood Chain testnet</div>
      <h2>Test $CROWN</h2>
      <div className="mint-on"><RobinhoodChain h={22} href={`${EXPLORER}/address/${ADDR.token}`} /><span>$CROWN is live on Robinhood Chain testnet</span></div>
      <p className="lede">Every hall round, Library stake, race bet and whip is paid in $CROWN. Of every fee, 85% goes to the realm’s prize pot, 10% to the treasury and 5% is burned.</p>
      <dl className="stats">
        <div><dt>You hold</dt><dd>{fmt(c.balance)} $CROWN</dd></div>
        <div><dt>Gas</dt><dd>{c.eth.toFixed(5)} ETH</dd></div>
      </dl>
      <div className="trade">
        <button className="go" disabled={!!c.busy || wait > 0} onClick={() => void claimFaucet().catch(() => {})}>Claim 1,000 test $CROWN</button>
        <span className="honest">{wait > 0 ? `Once a day. Next claim in ${Math.floor(mins / 60)} h ${mins % 60} min.` : 'Once a day, from the faucet.'}</span>
      </div>
      <p className="honest">Live testnet: the <a href={`${EXPLORER}/address/${ADDR.token}`} target="_blank" rel="noreferrer">$CROWN token</a> and the <a href={`${EXPLORER}/address/${CONTRACT}`} target="_blank" rel="noreferrer">Realm contract</a>. Everything signs in this browser.</p>
    </>
  );
}

/** Off chain the Mint hands out practice $CROWN, kept in this browser. */
function PracticeMint() {
  usePlay();
  const [msg, setMsg] = useState('');
  const next = ledger.claimedAt + 86_400_000;
  const ready = Date.now() >= next;
  return (
    <>
      <div className="eyebrow">The Aldous Mint · practice purse</div>
      <h2>One coin: the crown</h2>
      <p className="lede">Every hall round, bet and whip in Vael is paid in $CROWN. The house stands you your first round in every hall.</p>
      <dl className="stats">
        <div><dt>You hold</dt><dd>{fmt(ledger.crown)} practice $CROWN</dd></div>
        <div><dt>Your banner</dt><dd>House {HOUSES[play.seat!.house].name}</dd></div>
      </dl>
      <div className="trade">
        <button className="go" disabled={!ready} onClick={() => void claimPracticeCrown().then((n) => setMsg(n ? `+${fmt(n)} practice $CROWN.` : ''))}>
          {ready ? `Take ${PRACTICE_CLAIM.toLocaleString()} practice $CROWN` : `Next handout at ${new Date(next).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
        </button>
      </div>
      {msg && <p className="slip">{msg}</p>}
      <p className="honest">Practice $CROWN lives in this browser and is worth nothing.{OFFLINE ? '' : ' Sign in to play for real test $CROWN on Robinhood Chain.'}</p>
    </>
  );
}

function LordPanel({ house }: { house: number }) {
  usePlay();
  const x = HOUSES[house], lord = LORDS[house];
  const own = house === play.seat!.house;
  const [i, setI] = useState(0);
  const lines = own ? ['My lord. Your hall is always open to you, and the road is waiting.', 'Our banner rides with you. Bring the throne home.'] : [...lord.hello, ...LORD_LINES[house]];
  const state = own ? '' : beatenHouse(house) ? `You beat ${lord.name}. The hall stays open to you.` : nextHouse() === house ? `Next on your road: beat ${lord.name} at ${roomOf(house).gameName}, in the hall.` : 'Later on your road. The hall is barred until then.';
  return (
    <>
      <div className="eyebrow">{x.seat} · House {x.name}</div>
      <h2>{own ? 'Your steward' : lord.name}</h2>
      <blockquote>{lines[i % lines.length]}</blockquote>
      <div className="actions"><button className="ghost" onClick={() => setI(i + 1)}>Ask another thing</button></div>
      {state && <p className="honest">{state}</p>}
    </>
  );
}

/** Every chapter of the road, in order: the reins, the houses, and the throne. */
function RoadList() {
  usePlay();
  const done = (id: string) => story.saved.done.includes(id);
  const next = nextHouse();
  const row = (key: string, mark: string, title: string, what: string, st: 'done' | 'open' | 'locked', label: string, c?: string) => (
    <li key={key} className={st} style={c ? { ['--c' as string]: c } : undefined}>
      <span className="wax">{mark}</span>
      <div><b>{title}</b><p>{what}</p></div>
      <span className="state">{label}</span>
    </li>
  );
  const under = (id: string) => (story.run?.id === id ? 'Under way' : 'Next');
  return (
    <ul className="wardens road">
      {road().map((h, i) => {
        const x = HOUSES[h], st = beatenHouse(h) ? 'done' : next === h ? 'open' : 'locked';
        return row(`h${h}`, String(i + 1), `House ${x.name} · ${x.seat}`, `Beat ${LORDS[h].name} at ${roomOf(h).gameName}.`, st, st === 'done' ? 'Beaten' : st === 'open' ? under(`house-${h}`) : 'Barred', x.colors[0]);
      })}
      {row('crown', '♛', 'The Ashen Throne · Emberfall', 'Ride home and sit the throne.', done('crown') ? 'done' : next === undefined ? 'open' : 'locked', done('crown') ? 'Yours' : next === undefined ? under('crown') : 'Last')}
    </ul>
  );
}

/** The hall of the Ashen Throne: where the road ends. */
function ThronePanel() {
  usePlay();
  const r = road(), n = r.filter(beatenHouse).length, done = story.saved.done.includes('crown');
  return (
    <>
      <div className="eyebrow">Emberfall · the hall of the Ashen Throne</div>
      <h2>{done ? 'Your throne' : 'The Ashen Throne'}</h2>
      <p className="lede">{done
        ? `You sit the throne of Vael, ${play.seat!.name}. Every hall you beat and the Hippodrome are yours to play.`
        : n < r.length
          ? `By the old law the throne goes to whoever beats every lord of Vael at their own game. ${n} of ${r.length} houses have yielded to you.`
          : 'Every house has yielded. Walk up to the throne: it is yours.'}</p>
      <RoadList />
    </>
  );
}

function Library() {
  usePlay();
  return (
    <>
      <div className="eyebrow">Quillon's Library · the Book of Ages</div>
      <h2>The chronicle</h2>
      <ol className="chron">{ledger.chronicle.slice(0, 18).map((e, i) => (
        <li key={i} style={{ ['--c' as string]: e.house !== undefined ? HOUSES[e.house].colors[0] : 'var(--gold)' }}>
          <time>{new Date(e.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>{e.text}
        </li>
      ))}</ol>
    </>
  );
}

function RacePanel({ onGo }: { onGo: () => void }) {
  const race = useRace().race;
  const mine = HOUSES[play.seat!.house];
  const lane = race.runners.find((r) => r.house === mine.id)?.lane ?? 0;
  const run = race.phase !== 'parade';
  return (
    <>
      <div className="eyebrow">The Marlowe Hippodrome · the stables</div>
      <h2>{run ? 'The next race' : race.cup.name}</h2>
      {run ? <p className="lede">{race.cup.name} is running now. Take the reins and you drive House {mine.name}'s chariot in the race after it; you watch this one from the stands meanwhile. The inside lanes are shorter but crowded; a chariot in your way blocks you.</p> : <p className="lede">{race.cup.laps} {race.cup.laps === 1 ? 'lap' : 'laps'} of {Math.round(laneLen(laneR(3.5)) / M)} m. You drive House {mine.name}'s chariot from lane {lane + 1}. The inside lanes are shorter but crowded; a chariot in your way blocks you.</p>}
      <ul className="keys"><li><kbd>A</kbd><kbd>D</kbd> change lane</li><li><kbd>Space</kbd> whip (three cracks a race)</li></ul>
      <div className="actions">
        <button className="go" onClick={() => { startDrive(); onGo(); }}>{race.chain ? 'Drive in a practice heat' : run ? 'Take the reins in the next race' : 'Take the reins'}</button>
        <button className="ghost" onClick={() => { setWatch(true); onGo(); }}>{onChain() ? 'Watch and bet' : 'Watch from the stands'}</button>
      </div>
      {onChain() && <p className="honest">The races are run by the contract: you bet test $CROWN and crack whips (10 $CROWN each), but you can’t drive them. Driving is a practice heat.</p>}
      <p className="honest">Each move is logged with its tick, so the contract can replay the race and check the result.</p>
      {live.race.backed !== undefined && <p className="slip">You have backed House {HOUSES[live.race.backed].name} in this race.</p>}
    </>
  );
}

/** Esc or P: the pause menu. Where the desktop buttons used to sit over the game. */
function Pause() {
  const h = HOUSES[play.seat!.house];
  const [music, setMusicState] = useState(musicOn());
  return (
    <div className="pause" onClick={(e) => { if (e.target === e.currentTarget) pause(false); }}>
      <nav>
        <div className="pause-mark">Crown</div>
        <div className="pause-sub">{play.seat!.name} · House {h.name} · {h.seat}</div>
        <button onClick={() => pause(false)}>Resume</button>
        <button onClick={() => { pause(false); openMap(true); }}>Map of Vael</button>
        <button onClick={() => setMode('map')}>Leave for the realm view</button>
        <button onClick={() => { setMusic(!music); setMusicState(!music); }}>Music: {music ? 'on' : 'off'}</button>
        <button onClick={() => setQuality(QUALITIES[(QUALITIES.indexOf(QUALITY) + 1) % QUALITIES.length])}>Picture: {QUALITY_NAME[QUALITY]}</button>
        <p className="pause-note">{QUALITY === 'low' ? 'Low: lightest, for phones and older machines.' : QUALITY === 'high' ? 'High: full sharpness, eased off by itself if the game runs slow.' : 'Ultra: full sharpness always, finest shadows. Needs a strong graphics card.'} Changing it reloads the game; your seat and purse are kept.</p>
        <dl>
          <dt>{TOUCH ? 'Left thumb' : 'W A S D'}</dt><dd>walk · {TOUCH ? 'push to the edge' : 'Shift'} to run</dd>
          <dt>{TOUCH ? 'Use' : 'E'}</dt><dd>talk, trade, take the reins, step down</dd>
          <dt>{TOUCH ? 'Chariot' : 'C'}</dt><dd>whistle for your chariot</dd>
          <dt>{TOUCH ? 'Whip' : 'Space'}</dt><dd>crack the whip while driving</dd>
          <dt>{TOUCH ? 'Map' : 'M'}</dt><dd>the map · click it to set a waypoint</dd>
          {!TOUCH && <><dt>N</dt><dd>music on or off</dd></>}
        </dl>
        <footer><NearPill /><a href="/proof" target="_blank" rel="noreferrer">The proof page</a><span>{onChain() ? `Playing on Robinhood Chain testnet · ${short(CONTRACT)}` : 'Your purse and your road are kept in this browser.'}</span></footer>
      </nav>
    </div>
  );
}

/** J: the whole story on one page. Where the road runs, who waits in each hall, and what is open any time. */
function RoadBook() {
  usePlay();
  const c = useChain();
  const mine = play.seat!.house;
  const next = nextHint();
  const mint = PLACES.find((x) => x.id === 'mint')!;
  return (
    <>
      <div className="eyebrow">The Road Book · under the banner of House {HOUSES[mine].name}</div>
      <h2>The road to the Ashen Throne</h2>
      <p className="lede">The king of Vael is dead. Ride from house to house and beat each lord at their own game. Lose three times and they let you pass anyway. Then the throne is yours.</p>
      <div className="next"><b style={{ color: '#ffd23f' }}>Next · </b>{next.text.split('**').map((t, i) => (i % 2 ? <b key={i} style={{ color: '#ffd23f' }}>{t}</b> : <span key={i}>{t}</span>))}</div>
      <RoadList />
      <h3>Open any time, whatever the story · click for the route</h3>
      <div className="anytime">{([
        ['H', 'The Marlowe Hippodrome', 'drive a chariot, or bet on the race', [STABLES[0], STABLES[1]]],
        ['L', 'Quillon’s Library', 'Liar’s Dice for a stake', [libDoor().out[0], libDoor().out[1]]],
        ['$', 'The Aldous Mint', c.account ? 'test $CROWN from the faucet' : 'practice $CROWN', [mint.x, mint.z]],
        [HOUSES[mine].name[0], `Your hall at ${HOUSES[mine].seat}`, roomOf(mine).gameName, [doorOf(HOUSES[mine]).x, doorOf(HOUSES[mine]).z]],
      ] as [string, string, string, [number, number]][]).map(([icon, name, what, at]) => (
        <button key={name} className={icon === 'H' ? 'race' : ''} onClick={() => { waypoint.at = at; openPanel(); }}>
          <i>{icon}</i><span><b>{name}</b>{what}</span>
        </button>
      ))}</div>
    </>
  );
}
