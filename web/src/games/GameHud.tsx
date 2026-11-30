// The hall game's cards and HUD: the intro (name, rule, keys, entry), the round's own HUD, the result.
import { LIBRARY, hallHouse } from '../realm/rooms.ts';
import { SealGlyph } from '../StoryHud.tsx';
import { fmt, ledger } from '../realm/ledger.ts';
import { TOUCH, openPanel, usePlay } from '../realm/play.ts';
import { HOUSES } from '../realm/layout.ts';
import { beginRound, gameDef, quitGame, session } from './host.ts';
import { sigilURL } from '../realm/sigils.ts';
import { useMemo } from 'react';
import { JUDGED, LIB_STAKE, entryOf, held, joinedHouse } from '../chain/game.ts';
import { onChain, useChain } from '../chain/evm.ts';

export function GameHud() {
  const p = usePlay();
  const c = useChain();
  const room = session.room;
  const def = room && gameDef(room.game);
  const sig = useMemo(() => (room && room.house !== LIBRARY ? sigilURL(room.house, 120, hallHouse(room.house).colors[1]) : ''), [room]);
  if (!p.game || !room || !def) return null;
  const h = hallHouse(room.house), lib = room.house === LIBRARY;
  const live = onChain(), cost = lib ? LIB_STAKE : entryOf(room.house);
  const short = live && held(room.house) < cost;
  // Two halls are judged by the contract itself; in the others the chain can't see the game, so it takes the player's word.
  const judged = !lib && JUDGED.includes(room.house);
  const style = { ['--c' as string]: h.colors[0], ['--c2' as string]: h.colors[1] };
  const toMint = () => { quitGame(); openPanel({ id: 'mint', verb: 'Visit', what: 'the Aldous Mint', panel: 'mint' }); };
  if (session.phase === 'play') return (
    <>
      {def.Hud && <def.Hud />}
      {!TOUCH && <div className="game-esc"><kbd>Esc</kbd> leave the table</div>}
      {session.leaving > performance.now() && (
        <div className="game-leave" style={style}>
          <b>Leave the table?</b>
          <span>{lib
            ? (session.staked > 0 ? `The round counts as lost and your ${session.staked} ${live ? '$CROWN stake goes to the Library’s bank' : 'practice $CROWN stake stays on the table'}.` : 'The game counts as lost.')
            : live ? `The round counts as lost. The ${fmt(cost)} $CROWN entry is already paid.` : `The round counts as lost. The ${fmt(cost)} practice $CROWN entry is already paid.`}</span>
          {TOUCH ? <span className="leave-keys">Tap Leave again to go · Keep playing to stay</span> : <span className="leave-keys"><kbd>Esc</kbd> again to leave · any other key to keep playing</span>}
        </div>
      )}
    </>
  );
  if (session.phase === 'intro') return (
    <div className="game-card" style={style}>
      {lib ? <div className="sig glyph"><SealGlyph seal="Library" size={64} /></div> : <img className="sig" src={sig} alt="" />}
      <small>{lib ? 'Quillon’s Library · across the table from Hobb Quillon' : `The hall of House ${h.name}`}</small>
      <h2>{def.name}</h2>
      <p>{def.pitch}</p>
      <div className="keys">{def.keys.filter(([k]) => !(lib && live && k === 'Space')).map(([k, v]) => <div key={k}><kbd>{k}</kbd><span>{v}</span></div>)}</div>
      <div className="entry">
        {live
          ? (lib
            ? <><b>Stake: {LIB_STAKE} $CROWN on the table.</b><span>It signs here, from your key. The contract rolls your five dice from that block; you make one bid, and Hobb’s five are rolled from the block that takes it. A true bid pays fair odds less 5% from the Library’s bank; a short one goes to the bank. No browser can report this win.</span></>
            : <><b>Entry: {fmt(cost)} $CROWN.</b><span>{short ? `You hold ${fmt(held(room.house))}: claim some at the Mint first.` : `You hold ${fmt(held(room.house))}.`} 85% goes to the realm’s prize pot, 10% to the treasury and 5% is burned.</span></>)
          : lib
          ? (session.free ? <><b>Hobb stands you the first game.</b><span>Win it and he pays you {LIB_STAKE} practice $CROWN. After this the stake is {LIB_STAKE}.</span></> : <><b>Stake: {LIB_STAKE} practice $CROWN on the table.</b><span>Win and he pays it back nearly twice over. Lose and Hobb keeps it.</span></>)
          : session.free
          ? <><b>The house stands you this round.</b><span>After this, a round costs {fmt(cost)} practice $CROWN.</span></>
          : <><b>Entry: {fmt(cost)} practice $CROWN.</b><span>{held() >= cost ? `You hold ${fmt(held())}.` : 'Take some at the Aldous Mint first.'} Sign in to play for test $CROWN on Robinhood Chain.</span></>}
      </div>
      {live && !lib && (judged
        ? <div className="verdict on">Judged: the contract rolls this round’s seed when you enter and replays your moves to decide the win.</div>
        : <div className="verdict">Score on your word: the chain can’t watch this game, so a win here adds no $CROWN. It still counts for your road.</div>)}
      {session.error && <div className="err">{session.error}</div>}
      {session.busy && <div className="err ok">{c.busy || 'Waiting for the chain'}…</div>}
      {short && <div className="go"><button className="ghost" disabled={!!c.busy} onClick={toMint}>Claim test $CROWN at the Mint</button></div>}
      <div className="go"><button disabled={session.busy || short} onClick={beginRound}><kbd>E</kbd> Play</button><button className="ghost" onClick={quitGame}><kbd>Esc</kbd> Not now</button></div>
    </div>
  );
  const r = session.result!;
  if (session.busy) return <div className="game-card result" style={style}><small>{def.name}</small><h2>One moment</h2><p>{c.busy || 'Waiting for the chain'}…</p></div>;
  return (
    <div className={`game-card result ${r.won ? 'won' : 'lost'}`} style={style}>
      <small>{def.name}</small>
      <h2>{r.won ? 'Won' : 'Lost'}</h2>
      <p>{r.line}</p>
      {r.won && live && <div className="entry"><b>{lib ? `+${session.payout.toFixed(2)} $CROWN from the Library’s bank, paid` : judged ? `A win in the hall of House ${h.name}, judged` : `A win in the hall of House ${h.name}, recorded`}</b><span>{lib ? 'The contract rolled both cups and paid the bid.' : judged ? 'The contract replayed your moves against the seed it rolled at the door and judged the win itself. It counts for your road.' : 'It counts for your road and the hall’s tally of wins. The chain can’t watch this game, so a reported win pays nothing: the entry was the transaction.'}</span></div>}
      {!r.won && live && <div className="entry"><b>{lib ? 'The stake goes to the Library’s bank' : 'The entry is spent'}</b><span>The round is closed. Try again whenever you like.</span></div>}
      {r.won && !live && <div className="entry"><b>+{fmt(session.payout)} practice $CROWN {lib ? 'from the Library’s table' : `from the treasury of House ${h.name}`}</b><span>{lib ? 'Hobb nods. That one he’ll remember.' : `Favour with House ${h.name}: ${ledger.favour[room.house]}`}</span></div>}
      <div className="go"><button disabled={session.busy} onClick={beginRound}><kbd>E</kbd> Again ({lib ? `${LIB_STAKE} $CROWN` : `${fmt(cost)} $CROWN`})</button><button className="ghost" onClick={quitGame}><kbd>Esc</kbd> Done</button></div>
    </div>
  );
}
