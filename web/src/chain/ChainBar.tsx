// Top left in play: sign in, who you are (address, $CROWN, ETH for gas), and what is being signed right now.
import { useEffect, useState } from 'react';
import { NearMark } from '../NearMark.tsx';
import { EXPLORER, chain, disconnect, onChain, openSignIn, refresh, restore, short, useChain } from './evm.ts';
import { startRacePolling } from './races.ts';
import { TOUCH, openPanel, wallet } from '../realm/play.ts';
import { fmt } from '../realm/ledger.ts';
import { OFFLINE } from '../realm/offline.ts';

let started = false;
/** Bring back a player signed in on an earlier visit, and start following the races. Safe to call more than once. */
export function startChain() {
  if (OFFLINE || started) return;
  started = true;
  wallet.connected = onChain;
  void restore();
  startRacePolling();
}
export function ChainBar() {
  const c = useChain();
  const [, tick] = useState(0);
  useEffect(() => {
    startChain();
    const i = setInterval(() => { if (chain.account) void refresh(); tick((n) => n + 1); }, 12000);
    return () => clearInterval(i);
  }, []);
  const fresh = c.lastTx && Date.now() - c.lastTx.t < 7000;
  useEffect(() => { if (!fresh) return; const t = setTimeout(() => tick((n) => n + 1), 7200); return () => clearTimeout(t); }, [fresh]);
  if (OFFLINE) return null;
  return (
    <div className="chainbar">
      {c.account ? (
        <div className="who" title={`Signed in on Robinhood Chain testnet as ${c.account}`}>
          <NearMark size={13} />
          <a href={`${EXPLORER}/address/${c.account}`} target="_blank" rel="noreferrer"><b>{c.me?.name || short(c.account)}</b></a>
          <span>{fmt(c.balance)} $CROWN · {c.eth < 0.00001 ? 'out of gas' : `${c.eth.toFixed(5)} ETH`}</span>
          <button className="board-btn" onClick={() => openPanel({ id: 'board', verb: 'Read', what: 'the leaderboard', panel: 'board' })} title="The leaderboard">Board</button>
          <button onClick={() => void disconnect()} aria-label="Sign out">×</button>
        </div>
      ) : (
        <button className="connect practice" onClick={() => openSignIn()}><span className="tag">Practice</span><NearMark size={13} />{TOUCH ? 'Sign in' : 'Sign in to play'}</button>
      )}
      {c.busy && <div className="busy"><i />{c.busy}…</div>}
      {!c.busy && c.error && <div className="err">{c.error}</div>}
      {!c.busy && !c.error && fresh && c.lastTx && (
        c.lastTx.hash
          ? <a className="done" href={`${EXPLORER}/tx/${c.lastTx.hash}`} target="_blank" rel="noreferrer">✓ {c.lastTx.what} ·</a>
          : <a className="done" href={`${EXPLORER}/address/${c.account}`} target="_blank" rel="noreferrer">✓ {c.lastTx.what} ·</a>
      )}
    </div>
  );
}
