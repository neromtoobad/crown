// The HUD for play mode: taking a seat, the "E" prompt, the controls, your purse, and the panel behind each place.
import { useEffect, useState } from 'react';
import { BODIES, openPanel, pause, play, practise, setMode, takeSeat, usePlay, type Prompt } from './realm/play.ts';
import { HOUSES } from './realm/layout.ts';
import { DECREES, PRACTICE_CLAIM, decree, fmt, ledger, muster, raven } from './realm/ledger.ts';
import { live, setWatch, useRace, laneLen, laneR, M, MID, standings } from './realm/race.ts';
import { RaceHud } from './RaceHud.tsx';
import { startDrive } from './realm/drive.ts';
import { NearMark, RobinhoodChain } from './NearMark.tsx';
import { FullMap, RaceTicker, Radar, openMap, waypoint } from './Radar.tsx';
import { PLACES, STABLES } from './realm/places.ts';
import { NearPill } from './NearMark.tsx';
import { Bark, AreaName, Card, Objective, Status, Talk, Tips } from './StoryHud.tsx';
import { Touch } from './Touch.tsx';
import { TOUCH } from './realm/play.ts';
import { GameHud } from './games/GameHud.tsx';
import { Fade, SealBar, SealGlyph } from './StoryHud.tsx';
import { MISSIONS, WARDENS, nextHint, story } from './realm/missions.ts';
import { ROOMS, doorOf, libDoor } from './realm/rooms.ts';
import { ChainBar } from './chain/ChainBar.tsx';
import { claimCrown, claimFaucet, claimPracticeCrown, crownOf, endSeason, houseFavour, join, myFavour, standWith, type Crown } from './chain/game.ts';
import { ADDR, CONTRACT, EXPLORER, onChain, openSignIn, short, units, useChain } from './chain/evm.ts';
import { SignIn } from './chain/SignIn.tsx';
import { useBoard } from './chain/board.ts';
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
          {!p.game && !p.racing && <ChainBar />}
          <AreaName />
          <SealBar />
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
  // Signed in: take the seat, and join the chosen house for the season on chain if you haven't joined one yet.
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
              ? `${fmt(c.balance)} $CROWN. You play for House ${HOUSES[c.me.house].name} this season. Hall rounds, seals and bets all sign in this browser, with no popups.`
              : `${fmt(c.balance)} $CROWN. Pick your house below: you join it for the season on the way in. Everything you pay into the halls counts as its favour.`}</span></div>
          ) : (
            <div><b>Sign in to play</b><span>With Google or just a name. You get a key in this browser, a little gas and some test $CROWN on Robinhood Chain testnet. No wallet needed.</span></div>
          )}
          {!c.account && <button type="button" className="near-btn" onClick={() => openSignIn(name)} disabled={!!c.busy}>Sign in</button>}
          {c.error && !c.busy && <p className="err">{c.error}</p>}
        </div>}
        <label>Who walks for you</label>
        <div className="chips">{BODIES.map((b) => <button type="button" key={b.id} className={b.id === body ? 'on' : ''} onClick={() => setBody(b.id)}>{b.name}</button>)}</div>
        <label>Your house</label>
        <div className="houses">{HOUSES.map((x) => {
          // Joined on chain this season: that's your house until the season turns.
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
          <button type="submit" className="go" disabled={entering || !!c.busy}>{entering ? `Joining House ${h.name}…` : c.account && c.me?.house === undefined ? `Join House ${h.name} and enter` : c.account || OFFLINE ? `Enter the realm as House ${HOUSES[c.me?.house ?? house].name}` : 'Sign in to enter'}</button>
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
  const seat = play.seat!;
  const mine = HOUSES[seat.house];
  const h = prompt.house !== undefined ? HOUSES[prompt.house] : mine;
  return (
    <div className="scrim" onClick={close}>
      <div className={`panel ${prompt.panel === 'seals' ? 'book' : ''}`} style={{ ['--c' as string]: h.colors[0] }} onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={close} aria-label="Close">Esc</button>
        {prompt.panel === 'mint' && <MintPanel />}
        {prompt.panel === 'board' && <Board />}
        {prompt.panel === 'war' && <WarPanel house={seat.house} />}
        {prompt.panel === 'gate-of' && <GateOf house={h.id} />}
        {prompt.panel === 'lord' && <LordPanel house={h.id} />}
        {prompt.panel === 'council' && <Council />}
        {prompt.panel === 'raven' && <Raven />}
        {prompt.panel === 'library' && <Library />}
        {prompt.panel === 'march' && <March />}
        {prompt.panel === 'race' && <RacePanel onGo={close} />}
        {prompt.panel === 'seals' && <SealBook />}
      </div>
    </div>
  );
}

function MintPanel() {
  usePlay();
  useChain();
  return onChain() ? <ChainMint /> : <PracticeMint />;
}

/** On chain the Mint hands out test $CROWN and is where you join a house for the season. */
function ChainMint() {
  const c = useChain();
  const me = c.me, realm = c.realm;
  const [h, setH] = useState(me?.house ?? play.seat!.house);
  const x = HOUSES[h];
  const wait = (me?.faucetAt ?? 0) - Date.now(), mins = Math.ceil(wait / 60_000);
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(i); }, []);
  return (
    <>
      <div className="eyebrow">The Aldous Mint · Robinhood Chain testnet</div>
      <h2>Test $CROWN, and your house for the season</h2>
      <div className="mint-on"><RobinhoodChain h={22} href={`${EXPLORER}/address/${ADDR.token}`} /><span>$CROWN is live on Robinhood Chain testnet</span></div>
      <p className="lede">Every hall entry, the Gate’s toll, a Library stake, a bet and a whip is paid in $CROWN. Of every fee, 85% goes to the season pot, 10% to the treasury and 5% is burned. Join a house for the season and everything you pay in counts as its favour. When the season ends, the house with the most favour is crowned and its players share the pot.</p>
      <dl className="stats">
        <div><dt>You hold</dt><dd>{fmt(c.balance)} $CROWN</dd></div>
        <div><dt>Gas</dt><dd>{c.eth.toFixed(5)} ETH</dd></div>
        <div><dt>Season {realm?.season ?? '…'} pot</dt><dd>{fmt(units(realm?.pot))} $CROWN</dd></div>
      </dl>
      <div className="trade">
        <button className="go" disabled={!!c.busy || wait > 0} onClick={() => void claimFaucet().catch(() => {})}>Claim 1,000 test $CROWN</button>
        <span className="honest">{wait > 0 ? `Once a day. Next claim in ${Math.floor(mins / 60)} h ${mins % 60} min.` : 'Once a day, from the faucet.'}</span>
      </div>
      {me?.house !== undefined ? (
        <p className="slip">You play for <b>House {HOUSES[me.house].name}</b> this season, with {fmt(units(me.favour))} favour so far. You can switch when the season turns.</p>
      ) : (
        <>
          <h3>Join a house for season {realm?.season ?? ''}</h3>
          <div className="chips">{HOUSES.map((y) => <button key={y.id} className={y.id === h ? 'on' : ''} onClick={() => setH(y.id)}>{y.name}</button>)}</div>
          <dl className="stats">
            <div><dt>Favour this season</dt><dd>{fmt(houseFavour(h))}</dd></div>
            <div><dt>Players</dt><dd>{realm?.houses[h]?.members ?? 0}</dd></div>
          </dl>
          <div className="trade"><button className="go" disabled={!!c.busy || !me} onClick={() => void join(h).catch(() => {})}>Join House {x.name}</button></div>
          <p className="honest">Once a season: no switching until it turns.</p>
        </>
      )}
      <p className="honest">Live testnet: the <a href={`${EXPLORER}/address/${ADDR.token}`} target="_blank" rel="noreferrer">$CROWN token</a> and the <a href={`${EXPLORER}/address/${CONTRACT}`} target="_blank" rel="noreferrer">Realm contract</a>. Everything signs in this browser.</p>
    </>
  );
}

/** Off chain the Mint hands out practice $CROWN, kept in this browser, and you choose the house you stand with. */
function PracticeMint() {
  usePlay();
  const [h, setH] = useState(play.seat!.house);
  const [msg, setMsg] = useState('');
  const x = HOUSES[h];
  const next = ledger.claimedAt + 86_400_000;
  const ready = Date.now() >= next;
  return (
    <>
      <div className="eyebrow">The Aldous Mint · practice purse</div>
      <h2>One coin: the crown</h2>
      <p className="lede">Every hall, bet and whip in Vael is paid in $CROWN. The houses are teams, not coins: stand with one for the season, and everything you pay in counts as favour for it.</p>
      <dl className="stats">
        <div><dt>You hold</dt><dd>{fmt(ledger.crown)} practice $CROWN</dd></div>
        <div><dt>Your house</dt><dd>House {HOUSES[play.seat!.house].name}</dd></div>
      </dl>
      <div className="trade">
        <button className="go" disabled={!ready} onClick={() => void claimPracticeCrown().then((n) => setMsg(n ? `+${fmt(n)} practice $CROWN.` : ''))}>
          {ready ? `Take ${PRACTICE_CLAIM.toLocaleString()} practice $CROWN` : `Next handout at ${new Date(next).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
        </button>
      </div>
      <div className="chips">{HOUSES.map((y) => <button key={y.id} className={y.id === h ? 'on' : ''} onClick={() => setH(y.id)}>{y.name}</button>)}</div>
      <div className="trade"><button className="ghost" onClick={() => { standWith(h); setMsg(`You stand with House ${x.name}.`); }}>Stand with House {x.name}</button></div>
      {msg && <p className="slip">{msg}</p>}
      <p className="honest">Practice $CROWN lives in this browser and is worth nothing.{OFFLINE ? '' : ' Sign in to play for real test $CROWN on Robinhood Chain.'}</p>
    </>
  );
}

function WarPanel({ house }: { house: number }) {
  usePlay();
  const x = HOUSES[house];
  const [msg, setMsg] = useState('');
  return (
    <>
      <div className="eyebrow">{x.seat} · the war table</div>
      <h2>Decrees of House {x.name}</h2>
      <p className="lede">Decrees burn practice $CROWN. Burned crown is gone for good.</p>
      <div className="list">{DECREES.map((d) => (
        <button key={d.id} className="item" disabled={ledger.crown < d.burn} onClick={() => setMsg(decree(house, d.id) ? `${d.name}: done.` : '')}>
          <b>{d.name}</b><small>{d.note}</small><span>{d.burn.toLocaleString()} $CROWN</span>
        </button>
      ))}</div>
      <dl className="stats"><div><dt>People</dt><dd>{ledger.people[house]}</dd></div><div><dt>You hold</dt><dd>{fmt(ledger.crown)} practice $CROWN</dd></div></dl>
      {msg ? <p className="slip">{msg}</p> : ledger.crown < 40 && <p className="honest">You need practice $CROWN to decree. Take some at the Aldous Mint in Emberfall.</p>}
    </>
  );
}

function GateOf({ house }: { house: number }) {
  const x = HOUSES[house];
  return (
    <>
      <div className="eyebrow">{x.seat} · {x.land}</div>
      <h2>The gate of House {x.name}</h2>
      <p className="lede">The guards will not let a lord of another house in. Talk to their lord on the green, send a raven, or muster a march at the Harrow Gate.</p>
      <dl className="stats"><div><dt>People</dt><dd>{ledger.people[house]}</dd></div><div><dt>Favour</dt><dd>{fmt(houseFavour(house))}</dd></div></dl>
    </>
  );
}

function LordPanel({ house }: { house: number }) {
  const x = HOUSES[house];
  const own = house === play.seat!.house;
  const [i, setI] = useState(0);
  const lines = own ? ['My lord. The war table is ready, and the Mint is open in Emberfall.', 'Our banners stand. Say the word and we march.'] : LORD_LINES[house];
  return (
    <>
      <div className="eyebrow">{x.seat} · the village green</div>
      <h2>{own ? 'Your steward' : `The lord of House ${x.name}`}</h2>
      <blockquote>{lines[i % lines.length]}</blockquote>
      <div className="actions"><button className="ghost" onClick={() => setI(i + 1)}>Ask another thing</button></div>
      <p className="honest">Set lines for now.</p>
    </>
  );
}

function Council() {
  const c = useChain();
  const live = onChain() && !!c.realm;
  const realm = c.realm;
  const [past, setPast] = useState<Crown | null>();
  const [busy, setBusy] = useState(false);
  const season = realm?.season ?? 1;
  // Last season's result and your share of it, read fresh each time the hall opens (and after crowning or claiming).
  const load = () => { if (live && c.account && season > 1) void crownOf(season - 1, c.account).then(setPast).catch(() => setPast(null)); };
  useEffect(load, [live, c.account, season]); // eslint-disable-line react-hooks/exhaustive-deps
  const endsMs = realm ? realm.seasonEnds * 1000 : 0;
  const left = endsMs - Date.now();
  const fav = houseFavour;
  const order = HOUSES.map((x) => x.id).sort((a, b) => fav(b) - fav(a));
  const top = Math.max(1e-9, fav(order[0]));
  const clock = left > 0 ? `${Math.floor(left / 3_600_000)} h ${Math.floor((left % 3_600_000) / 60_000)} min left` : 'over: the throne is waiting for a crowning';
  const act = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } catch { /* the chain bar shows why */ } setBusy(false); load(); };
  const share = past ? units(past.share) : 0;
  return (
    <>
      <div className="eyebrow">Emberfall · the hall of the Ashen Throne{live ? ' · testnet' : ''}</div>
      <h2>Season {season} of the Ashen Throne</h2>
      <p className="lede">When a season ends, the house with the most favour takes the throne, and the season pot goes to the players who won it that favour, each by their own share. Favour comes from what you pay into the halls and whips, and more from rounds the chain judges you won.</p>
      {live ? (
        <dl className="stats">
          <div><dt>Season</dt><dd>{clock}</dd></div>
          <div><dt>Season pot</dt><dd>{fmt(units(realm!.pot))} $CROWN</dd></div>
        </dl>
      ) : null}
      {live && <div className="go-row"><button className="ghost" onClick={() => openPanel({ id: 'board', verb: 'Read', what: 'the leaderboard', panel: 'board' })}>The leaderboard: every player by favour</button></div>}
      {live && left <= 0 && (
        <div className="go-row"><button className="go" disabled={busy || !!c.busy} onClick={() => void act(endSeason)}>Crown the house with the most favour</button></div>
      )}
      {live && past && (
        <div className="throne-past">
          <b>Season {past.season}: {past.crowned === null ? 'nobody earned favour, so nobody was crowned.' : `House ${HOUSES[past.crowned].name} took the throne, with a pot of ${fmt(units(past.pot))} $CROWN.`}</b>
          {past.crowned !== null && (past.claimed
            ? <span>You took your share: {fmt(share)} $CROWN.</span>
            : past.closed
              ? <span>Claims for that season have closed.</span>
              : share > 0
                ? <button className="go" disabled={busy || !!c.busy} onClick={() => void act(() => claimCrown(past.season, share))}>Take your share: {fmt(share)} $CROWN</button>
                : <span>You earned no favour with House {HOUSES[past.crowned].name} that season, so there is no share for you.</span>)}
        </div>
      )}
      <div className="list throne-list">{order.map((h) => {
        const x = HOUSES[h], mine = live ? myFavour(h) : 0;
        return (
          <div key={h} className="item flat throne-row" style={{ ['--c' as string]: x.colors[0] }}>
            <b>House {x.name}</b><small>{fmt(fav(h))} favour{mine > 0 ? ` · ${fmt(mine)} of it yours` : ''}</small>
            <i style={{ width: `${(fav(h) / top) * 100}%` }} />
          </div>
        );
      })}</div>
      {live
        ? <p className="honest">Read from the <a href={`${EXPLORER}/address/${CONTRACT}`} target="_blank" rel="noreferrer">Realm contract</a>. Anyone can crown the house once the season is over (<code>endSeason</code>); each player takes their own share (<code>claimCrown</code>).</p>
        : <p className="honest">This is your practice favour, kept in this browser.</p>}
    </>
  );
}

/** The leaderboard: this season's players by favour, and the houses, read from the Realm's events. */
function Board() {
  const c = useChain();
  const { board, err } = useBoard();
  const me = c.account?.toLowerCase();
  const top = Math.max(1e-9, board?.houses[0]?.favour ?? 0);
  return (
    <>
      <div className="eyebrow">The leaderboard · season {board?.season ?? c.realm?.season ?? '…'} · Robinhood Chain testnet</div>
      <h2>Who leads the realm</h2>
      <p className="lede">Favour this season, from the Realm contract’s own events: every entry, whip and judged win. The house with the most is crowned when the season ends.</p>
      {!board && !err && <p className="honest">Reading the chain…</p>}
      {err && <p className="err">{err}</p>}
      {board && (
        <>
          <h3>The houses</h3>
          <div className="list throne-list">{board.houses.map((x) => {
            const h = HOUSES[x.id];
            return (
              <div key={x.id} className="item flat throne-row" style={{ ['--c' as string]: h.colors[0] }}>
                <b>House {h.name}</b><small>{fmt(x.favour)} favour · {x.members} {x.members === 1 ? 'player' : 'players'}</small>
                <i style={{ width: `${(x.favour / top) * 100}%` }} />
              </div>
            );
          })}</div>
          <h3>The players</h3>
          {board.players.length === 0 ? <p className="honest">Nobody has joined a house this season yet.</p> : (
            <ol className="board">{board.players.slice(0, 25).map((p, i) => (
              <li key={p.address} className={p.address === me ? 'mine' : ''} style={{ ['--c' as string]: p.house !== undefined ? HOUSES[p.house].colors[0] : 'var(--gold)' }}>
                <span className="pos">{i + 1}</span>
                <a href={`${EXPLORER}/address/${p.address}`} target="_blank" rel="noreferrer"><b>{p.name || short(p.address)}</b></a>
                <small>{p.house !== undefined ? `House ${HOUSES[p.house].name}` : 'no house'}</small>
                <span className="fav">{fmt(p.favour)}</span>
              </li>
            ))}</ol>
          )}
          <p className="honest">Read up to block {board.block.toString()} of <a href={`${EXPLORER}/address/${CONTRACT}`} target="_blank" rel="noreferrer">the Realm contract</a>.</p>
        </>
      )}
    </>
  );
}

function Raven() {
  const mine = play.seat!.house;
  const [to, setTo] = useState((mine + 1) % 8);
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  return (
    <>
      <div className="eyebrow">Emberfall · the rookery</div>
      <h2>Send a raven</h2>
      <div className="chips">{HOUSES.filter((x) => x.id !== mine).map((x) => <button key={x.id} className={x.id === to ? 'on' : ''} onClick={() => setTo(x.id)}>{x.name}</button>)}</div>
      <textarea value={text} maxLength={140} rows={3} placeholder={`To the lord of House ${HOUSES[to].name}…`} onChange={(e) => { setText(e.target.value); setSent(false); }} />
      <div className="actions"><button className="go" disabled={!text.trim()} onClick={() => { raven(mine, to, text.trim()); setText(''); setSent(true); }}>Send it</button></div>
      {sent && <p className="slip">The raven is away. It goes into the chronicle.</p>}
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

function March() {
  const mine = play.seat!.house;
  const [to, setTo] = useState((mine + 3) % 8);
  const [done, setDone] = useState(false);
  return (
    <>
      <div className="eyebrow">Emberfall · the Harrow Gate</div>
      <h2>Muster a march</h2>
      <p className="lede">Your house's soldiers leave {HOUSES[mine].seat} and take the roads to a rival seat. You can watch them go.</p>
      <div className="chips">{HOUSES.filter((x) => x.id !== mine).map((x) => <button key={x.id} className={x.id === to ? 'on' : ''} onClick={() => { setTo(x.id); setDone(false); }}>{x.name}</button>)}</div>
      <div className="actions"><button className="go" disabled={done} onClick={() => { muster(mine, to); setDone(true); }}>March on House {HOUSES[to].name}</button></div>
      {done && <p className="slip">The column is on the road.</p>}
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
      {onChain() && <p className="honest">The races are run by the contract: you bet test $CROWN and crack whips (10 $CROWN each, counted as favour), but you can’t drive them. Driving is a practice heat.</p>}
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
        <dl>
          <dt>{TOUCH ? 'Left thumb' : 'W A S D'}</dt><dd>walk · {TOUCH ? 'push to the edge' : 'Shift'} to run</dd>
          <dt>{TOUCH ? 'Use' : 'E'}</dt><dd>talk, trade, take the reins, step down</dd>
          <dt>{TOUCH ? 'Chariot' : 'C'}</dt><dd>whistle for your chariot</dd>
          <dt>{TOUCH ? 'Whip' : 'Space'}</dt><dd>crack the whip while driving</dd>
          <dt>{TOUCH ? 'Map' : 'M'}</dt><dd>the map · click it to set a waypoint</dd>
          {!TOUCH && <><dt>N</dt><dd>music on or off</dd></>}
        </dl>
        <footer><NearPill /><a href="/proof" target="_blank" rel="noreferrer">The proof page</a><span>{onChain() ? `Playing on Robinhood Chain testnet · ${short(CONTRACT)}` : 'Your purse and seals are kept in this browser.'}</span></footer>
      </nav>
    </div>
  );
}

/** J: the whole story on one page. Who the Wardens are, what each asks, where the halls are, what to do next. */
function SealBook() {
  usePlay();
  const c = useChain();
  const seals = story.saved.seals, mine = play.seat!.house;
  const sealedOnChain = (s?: string) => !!s && !!c.me?.seals.includes(s);
  const next = nextHint();
  return (
    <>
      <div className="eyebrow">The Seal Book · House {HOUSES[mine].name}</div>
      <h2>Seven seals for the Ashen Throne</h2>
      <p className="lede">{c.account
        ? 'The king of Vael is dead. By the old law the throne goes to whoever earns the seals of the Seven Wardens this season. Every house is a team you join for the season, and every game played in the halls is favour for your house.'
        : 'The king of Vael is dead. By the old law the throne goes to whoever earns the seals of the Seven Wardens this season. Every house strikes its own coin, and every game played in a house\'s hall burns some of it.'}</p>
      <div className="next"><b style={{ color: '#ffd23f' }}>Next · </b>{next.text.split('**').map((t, i) => (i % 2 ? <b key={i} style={{ color: '#ffd23f' }}>{t}</b> : <span key={i}>{t}</span>))}</div>
      <h3>Open to you any time, whatever the story · click for the route</h3>
      <div className="anytime">{([
        ['$', 'The Aldous Mint', c.account ? 'test $CROWN, and your house for the season' : 'practice $CROWN, and your house', [PLACES.find((x) => x.id === 'mint')!.x, PLACES.find((x) => x.id === 'mint')!.z]],
        ['H', 'The Marlowe Hippodrome', 'drive a chariot, or bet on the race', [STABLES[0], STABLES[1]]],
        ['L', 'Quillon’s Library', 'Liar’s Dice for a stake', [libDoor().out[0], libDoor().out[1]]],
        [HOUSES[mine].name[0], `Your hall at ${HOUSES[mine].seat}`, ROOMS.find((r) => r.house === mine)?.gameName ?? 'your house game', [doorOf(HOUSES[mine]).x, doorOf(HOUSES[mine]).z]],
      ] as [string, string, string, [number, number]][]).map(([icon, name, what, at]) => (
        <button key={name} className={icon === 'H' ? 'race' : ''} onClick={() => { waypoint.at = at; openPanel(); }}>
          <i>{icon}</i><span><b>{name}</b>{what}</span>
        </button>
      ))}</div>
      <h3>The Seven Wardens</h3>
      <ul className="wardens">{WARDENS.map((g) => {
        const m = MISSIONS.find((x) => x.giver.id === g.id)!;
        const done = !!m.seal && seals.includes(m.seal), open = !done && (!m.needs || m.needs());
        return (
          <li key={g.id} className={done ? 'done' : open ? 'open' : 'locked'}>
            <span className="wax"><SealGlyph seal={m.seal!} /></span>
            <div><b>{g.name}</b><em>{g.title}</em><p>{m.brief()}</p></div>
            <span className="state">{done ? (sealedOnChain(m.seal) ? 'Sealed ·' : 'Sealed') : open ? (story.run?.id === m.id ? 'Under way' : 'Open') : m.seal === 'Throne' ? 'Needs six seals' : 'After the Mint'}</span>
          </li>
        );
      })}</ul>
      <h3>The halls · walk in at any keep's lit door</h3>
      <div className="halls">{ROOMS.map((r) => (
        <div key={r.house} className={r.house === mine ? 'mine' : ''} style={{ ['--c' as string]: HOUSES[r.house].colors[0] }}>
          <b>{r.gameName}</b>{HOUSES[r.house].seat} · House {HOUSES[r.house].name}<br />{c.me ? <>House favour {fmt(houseFavour(r.house))} · {c.me.halls_won.includes(r.house) ? 'won' : 'not won yet'}</> : <>Favour {ledger.favour[r.house] ?? 0}</>}
        </div>
      ))}</div>
    </>
  );
}
