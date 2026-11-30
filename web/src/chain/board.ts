// The leaderboard, read from the Realm's own events: who joined which house this season (Joined), the favour each
// player earned (FavourEarned), and their names (Named). Scanned from the deployment block once, then only new blocks.
import { useEffect, useState } from 'react';
import { realmAbi } from './abi.ts';
import { ADDR, chain, eventAbi, pub, readRealm, scan, units } from './evm.ts';

export interface BoardPlayer { address: `0x${string}`; name: string; house: number | undefined; favour: number }
export interface Board { season: number; players: BoardPlayer[]; houses: { id: number; favour: number; members: number }[]; block: bigint }

const NAMED = eventAbi(realmAbi, 'Named'), JOINED = eventAbi(realmAbi, 'Joined'), FAVOUR = eventAbi(realmAbi, 'FavourEarned');

/** Every player's latest name, from Named events (shared with the race card). */
export const names = new Map<string, string>();
let namesTo: bigint | undefined;
export async function loadNames() {
  const { logs, to } = await scan(ADDR.realm, NAMED, undefined, namesTo === undefined ? undefined : namesTo + 1n);
  for (const l of logs) names.set(String(l.args.player).toLowerCase(), String(l.args.name));
  namesTo = to;
}
export const nameOf = (a: string) => names.get(a.toLowerCase());

interface SeasonScan { to?: bigint; joined: Map<string, number>; favour: Map<string, bigint> }
const seasons = new Map<number, SeasonScan>();

export async function loadBoard(season?: number): Promise<Board> {
  const realm = chain.realm ?? (await readRealm());
  const s = season ?? realm.season;
  const sc: SeasonScan = seasons.get(s) ?? { joined: new Map(), favour: new Map() };
  seasons.set(s, sc);
  const from = sc.to === undefined ? undefined : sc.to + 1n;
  const [j, f] = await Promise.all([
    scan(ADDR.realm, JOINED, { season: s }, from),
    scan(ADDR.realm, FAVOUR, { season: s }, from),
    loadNames(),
  ]);
  for (const l of j.logs) sc.joined.set(String(l.args.player).toLowerCase(), Number(l.args.house));
  for (const l of f.logs) {
    const k = String(l.args.player).toLowerCase();
    sc.favour.set(k, (sc.favour.get(k) ?? 0n) + BigInt(l.args.amount as bigint));
  }
  sc.to = j.to < f.to ? j.to : f.to;
  const who = new Set([...sc.joined.keys(), ...sc.favour.keys()]);
  const players = [...who].map((a) => ({
    address: a as `0x${string}`, name: names.get(a) ?? '', house: sc.joined.get(a), favour: units(sc.favour.get(a) ?? 0n),
  })).sort((a, b) => b.favour - a.favour || a.address.localeCompare(b.address));
  const hf = s === realm.season
    ? realm.houses.map((h) => h.favour)
    : await pub.readContract({ address: ADDR.realm, abi: realmAbi, functionName: 'getHouseFavour', args: [s] });
  const houses = hf.map((x, id) => ({ id, favour: units(x), members: [...sc.joined.values()].filter((h) => h === id).length }))
    .sort((a, b) => b.favour - a.favour || a.id - b.id);
  return { season: s, players, houses, block: sc.to };
}

/** The board for the current season, read now and every 15 s while shown. */
export function useBoard() {
  const [board, setBoard] = useState<Board>();
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    const go = () => loadBoard().then((b) => { if (alive) { setBoard(b); setErr(''); } }, (e: Error) => alive && setErr(e.message.split('\n')[0]));
    void go();
    const i = setInterval(go, 15000);
    return () => { alive = false; clearInterval(i); };
  }, []);
  return { board, err };
}
