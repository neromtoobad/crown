// The other lords at the Hippodrome: every bet, whip and collection on the Races contract by anyone but you, read
// from its events (with names from the Realm's Named events). The NEAR build's AI rival agents haven't moved to
// Robinhood Chain yet; when they do, their moves show up here like anyone else's.
import { useSyncExternalStore } from 'react';
import { racesAbi } from './abi.ts';
import { ADDR, chain, eventAbi, onChain, scan, units } from './evm.ts';
import { loadNames, names } from './board.ts';
import { OFFLINE } from '../realm/offline.ts';

export interface Rival { id: string; account: string; name: string; house: number }
export interface RivalEvent { t: number; who: string; kind: 'bet' | 'whip' | 'claim'; race: number; house?: number; amount?: number; tick?: number; tx?: string }
export interface Feed { rivals: Rival[]; events: RivalEvent[] }

const BET = eventAbi(racesAbi, 'Bet'), WHIP = eventAbi(racesAbi, 'Whip'), CLAIM = eventAbi(racesAbi, 'RaceClaimed');
const store = { feed: undefined as Feed | undefined, v: 0, to: undefined as bigint | undefined, events: [] as RivalEvent[] };
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined, users = 0, pulling = false;

async function pull() {
  if (OFFLINE || !onChain() || pulling) return;
  pulling = true;
  try {
    const from = store.to === undefined ? undefined : store.to + 1n;
    const [b, w, c] = await Promise.all([scan(ADDR.races, BET, undefined, from), scan(ADDR.races, WHIP, undefined, from), scan(ADDR.races, CLAIM, undefined, from), loadNames()]);
    const at = (l: { blockNumber: bigint | null; logIndex: number | null }) => Number(l.blockNumber ?? 0n) * 1000 + (l.logIndex ?? 0);
    for (const l of b.logs) store.events.push({ t: at(l), who: String(l.args.player), kind: 'bet', race: Number(l.args.race), house: Number(l.args.house), amount: units(l.args.amount as bigint), tx: l.transactionHash ?? undefined });
    for (const l of w.logs) store.events.push({ t: at(l), who: String(l.args.player), kind: 'whip', race: Number(l.args.race), house: Number(l.args.house), tick: Number(l.args.tick), tx: l.transactionHash ?? undefined });
    for (const l of c.logs) store.events.push({ t: at(l), who: String(l.args.player), kind: 'claim', race: Number(l.args.race), amount: units(l.args.amount as bigint), tx: l.transactionHash ?? undefined });
    store.to = [b.to, w.to, c.to].reduce((a, x) => (x < a ? x : a));
    store.events.sort((x, y) => x.t - y.t);
    store.events = store.events.slice(-400);
    const me = chain.account?.toLowerCase();
    const others = store.events.filter((e) => e.who.toLowerCase() !== me);
    const rivals = new Map<string, Rival>();
    for (const e of others) {
      const k = e.who.toLowerCase();
      if (!rivals.has(k)) rivals.set(k, { id: e.who, account: e.who, name: names.get(k) ?? `${e.who.slice(0, 6)}…${e.who.slice(-4)}`, house: e.house ?? 0 });
    }
    store.feed = { rivals: [...rivals.values()], events: others };
    store.v++; subs.forEach((f) => f());
  } catch { /* the feed is optional */ }
  pulling = false;
}

/** The other lords' moves, polled every 5 s while any component uses it. */
export function useRivals(): Feed | undefined {
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      if (users++ === 0) { void pull(); timer = setInterval(pull, 10000); }
      return () => { subs.delete(f); if (--users === 0 && timer) { clearInterval(timer); timer = undefined; } };
    },
    () => store.v,
  );
  return store.feed;
}

export const rivalOf = (feed: Feed | undefined, id?: string) => feed?.rivals.find((r) => r.id.toLowerCase() === id?.toLowerCase());
