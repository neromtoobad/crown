// What the game asks of the purse: on chain (Robinhood Chain testnet, in $CROWN) when signed in, and on the practice
// purse otherwise. Results come from the events of each call's receipt.
import { HOUSES } from '../realm/layout.ts';
import { buy as practiceBuy, flags, fmt, ledger, note, sell as practiceSell } from '../realm/ledger.ts';
import { ADDR, SEAL_NAMES, call, chain, ev, onChain, pub, rememberName, units, wei } from './evm.ts';
import { realmAbi } from './abi.ts';
import { coins, fanfare } from '../realm/sound.ts';

/** Coin on the counter when a trade goes through. */
const ding = (got: number, n: number) => { if (got > 0) coins(n); return got; };

/** What you can pay a house's hall with: on chain your $CROWN (every entry is paid in it), in practice the house coin. */
export const held = (h: number) => (onChain() ? chain.balance : ledger.held[h]);
/** A hall's entry: on chain in $CROWN (from the contract), in practice the game's own coin count. */
export const entryOf = (h: number, practice: number) => (onChain() && chain.realm ? units(chain.realm.houses[h]?.entry) : practice);
/** The currency a house's hall is paid in, for the HUD. */
export const coinOf = (h: number) => (onChain() ? 'CROWN' : HOUSES[h].coin);
/** Favour: on chain a house's whole favour this season; in practice your rounds won there. */
export const houseFavour = (h: number) => (onChain() ? units(chain.realm?.houses[h]?.favour) : ledger.favour[h] ?? 0);
/** Your own favour: on chain this season's, all for the house you joined. */
export const myFavour = (h: number) => (onChain() ? (chain.me?.house === h ? units(chain.me.favour) : 0) : ledger.favour[h] ?? 0);
/** The house you joined this season on chain (undefined: none yet, or practising). */
export const joinedHouse = () => (onChain() ? chain.me?.house : undefined);

// ---------- The practice Mint (house coins on a curve, kept in this browser) ----------

export async function buyCoin(h: number, gold: number): Promise<number> { return ding(practiceBuy(h, gold), 6); }
export async function sellCoin(h: number, q: number): Promise<number> { return ding(practiceSell(h, q), 3); }

// ---------- The Mint on chain: test $CROWN, and joining a house ----------

/** Take the faucet's daily test $CROWN. */
export async function claimFaucet() {
  const s = await call('Claiming test $CROWN from the faucet', 'faucet', 'claim');
  const got = units(ev<{ amount: bigint }>(s, 'Claimed')?.amount);
  note(`Took ${fmt(got)} test $CROWN from the faucet at the Aldous Mint.`);
  coins(6);
  return got;
}

/** Join a house for this season: once, no switching until the season turns. */
export async function join(h: number) {
  await call(`Joining House ${HOUSES[h].name} for the season`, 'realm', 'join', [h]);
  flags.bought = { h, t: Date.now() };
  note(`Joined House ${HOUSES[h].name} for season ${chain.realm?.season ?? ''}, on chain.`, h);
  fanfare(false);
}

/** Your name on the leaderboard: 2 to 24 of a-z, 0-9 and '-'. */
export const nameSlug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '');
export async function setName(name: string, quiet = false) {
  const n = nameSlug(name);
  if (n.length < 2) throw new Error('A name needs two letters or more.');
  await call(`Writing your name, ${n}`, 'realm', 'setName', [n], quiet);
  if (chain.account) rememberName(chain.account, n);
  return n;
}

// ---------- The halls ----------

/** $CROWN put on Hobb's table for one wager on chain (the Library's smallest stake). */
export const LIB_STAKE = 10;
/** The Gate's toll: its trial is a drive the chain can't see, so its seal is paid for (85% to the season pot). */
export const GATE_TOLL = 10;
/** House indexes of the halls the chain judges (contracts/src/lib/Halls.sol: Signals 0, Cups 2). */
export const JUDGED = [0, 2];

const seeds = new Map<number, number>();
/** A hall round's entry on chain: $CROWN under the fee rule, counted as favour. The Library takes a stake instead.
 *  Resolves to the round id. */
export async function enterHall(hall: number, library: boolean): Promise<number> {
  if (library) {
    const s = await call(`Staking ${LIB_STAKE} $CROWN at Hobb’s table`, 'realm', 'stake', [wei(LIB_STAKE)]);
    const st = ev<{ round: bigint }>(s, 'Staked');
    if (!st) throw new Error('The stake went through but the chain sent no round.');
    return Number(st.round);
  }
  const fee = fmt(units(chain.realm?.houses[hall]?.entry ?? 0n));
  const s = await call(`Paying the entry: ${fee} $CROWN`, 'realm', 'enter', [hall]);
  const e = ev<{ round: bigint; judged: boolean; seed: number }>(s, 'Entered');
  if (!e) throw new Error('The entry went through but the chain sent no round.');
  if (e.judged) seeds.set(Number(e.round), Number(e.seed));
  return Number(e.round);
}

/** Close a hall round. In the halls the chain judges (Cups, Signals) `play` decides it: one byte per move, replayed
 *  against the round's seed; `won` and `grade` are ignored there. */
export async function finishHall(round: number, won: boolean, grade: number, play?: number[]) {
  const bytes = `0x${(play ?? []).map((b) => (b & 0xff).toString(16).padStart(2, '0')).join('')}` as `0x${string}`;
  const g = Math.round(Math.max(0, Math.min(1, grade)) * 100);
  const s = await call('Recording the round', 'realm', 'finish', [BigInt(round), won, g, bytes], true);
  const f = ev<{ won: boolean; judged: boolean; score: number; grade: number; favour: bigint }>(s, 'Finished');
  return { won: !!f?.won, judged: !!f?.judged, score: Number(f?.score ?? 0), grade: Number(f?.grade ?? 0), favour: units(f?.favour ?? 0n), hash: s.hash };
}
/** The seed a judged hall round is played from (rolled by the contract at `enter`, in its event). */
export async function hallSeed(round: number): Promise<number | undefined> {
  if (seeds.has(round)) return seeds.get(round);
  for (let i = 0; i < 4; i++) {
    const [ok, seed] = await pub.readContract({ address: ADDR.realm, abi: realmAbi, functionName: 'hallSeed', args: [BigInt(round)] }).catch(() => [false, 0] as const);
    if (ok) return seed;
    await new Promise((r) => setTimeout(r, 600));
  }
  return undefined;
}

// ---------- Quillon's Library: a wager the contract settles ----------

export interface Library { bank: bigint; min: bigint; max: bigint; edge_bps: number; odds: number[]; of: number; cup: { mine: number[]; height: number } | null }
export interface LibResult { round: number; won: boolean; bid?: [number, number]; mine?: number[]; his?: number[]; shown?: number; paid?: bigint }
/** The Library's bank and odds, and (with a round) your five dice, rolled on chain when you staked. */
export async function library(round?: number): Promise<Library> {
  const v = await pub.readContract({ address: ADDR.realm, abi: realmAbi, functionName: 'getLibrary', args: [BigInt(round ?? 0)] });
  return {
    bank: v.bank, min: v.min, max: v.max, edge_bps: Number(v.edgeBps), odds: v.odds.map(Number), of: Number(v.outOf),
    cup: v.open ? { mine: [...v.mine], height: Number(v.height) } : null,
  };
}
/** What a true bid pays back in all, in $CROWN, when Hobb's cup must show `need` more of the face (0 if none). */
export const libPays = (lib: Library, stake: number, need: number) =>
  need < 1 || need > 5 ? 0 : (stake * lib.of / lib.odds[need - 1]) * (1 - lib.edge_bps / 10_000);
/** What is wagered of a stake: the stake less the edge, taken when you sit down. */
export const libWager = (lib: Library, stake: number) => stake * (1 - lib.edge_bps / 10_000);
/** The chance a bid needing `need` more from Hobb's five dice is true. */
export const libChance = (lib: Library, need: number) => (need < 1 ? 1 : need > 5 ? 0 : lib.odds[need - 1] / lib.of);
/** Can the bank pay this bid? The contract won't take one whose winnings are over half the bank. */
export const libCovers = (lib: Library, stake: number, need: number) => need >= 1 && need <= 5 && libPays(lib, stake, need) - libWager(lib, stake) <= units(lib.bank) / 2;
/** Bid on the table: the contract rolls Hobb's dice from this block and pays a true bid. */
export async function bidLibrary(round: number, count: number, face: number): Promise<LibResult> {
  const s = await call('Hobb lifts his cup', 'realm', 'bid', [BigInt(round), count, face]);
  const r = ev<{ won: boolean; mine: readonly number[]; his: readonly number[]; shown: number; paid: bigint; count: number; face: number }>(s, 'LibraryResult');
  if (!r) throw new Error('The bid went through but the chain sent no result.');
  return { round, won: r.won, bid: [count, face], mine: [...r.mine], his: [...r.his], shown: r.shown, paid: r.paid };
}

/** Take a Warden's seal on chain (the contract checks what it can see; a seal it refuses stays a practice seal). The
 *  Gate's seal costs its toll in $CROWN. */
export async function takeSeal(i: number) {
  if (!onChain()) return false;
  if (chain.me?.seals.includes(SEAL_NAMES[i])) return true;
  try {
    await call(i === 0 ? `Paying the Gate’s toll: ${GATE_TOLL} $CROWN` : 'Sealing it on chain', 'realm', 'seal', [i], i !== 0);
    return true;
  } catch { return false; }
}

// ---------- The Ashen Throne: seasons ----------

export interface Crown { season: number; ended: boolean; crowned: number | null; pot: bigint; favour: bigint; mine: bigint; share: bigint; claimed: boolean; closed: boolean; endedAt: number }
/** What a finished season paid out, and what's yours (null while the season is still running). */
export async function crownOf(season: number, account: string): Promise<Crown | null> {
  const v = await pub.readContract({ address: ADDR.realm, abi: realmAbi, functionName: 'getCrown', args: [season, account as `0x${string}`] });
  if (!v.ended) return null;
  return { season: v.season, ended: v.ended, crowned: v.crowned === 255 ? null : v.crowned, pot: v.pot, favour: v.favour, mine: v.mine, share: v.share, claimed: v.claimed, closed: v.closed, endedAt: Number(v.endedAt) * 1000 };
}

/** End the season once it's due: the house with the most favour is crowned. Anyone can call it. */
export async function endSeason(): Promise<number | null> {
  const s = await call('Crowning the house with the most favour', 'realm', 'endSeason');
  const c = ev<{ house: number; season: number }>(s, 'SeasonCrowned');
  const h = c && c.house !== 255 ? Number(c.house) : null;
  if (h !== null) fanfare(true);
  note(h === null ? 'The season ended with no favour earned: nobody was crowned.' : `House ${HOUSES[h].name} took the Ashen Throne, on chain.`, h ?? undefined);
  return h;
}

/** Take your share of a crowned season's pot (paid in $CROWN). */
export async function claimCrown(season: number, amount: number) {
  await call(`Taking your share of the season pot: ${fmt(amount)} $CROWN`, 'realm', 'claimCrown', [season]);
  fanfare(true); coins(10);
  note(`Took ${fmt(amount)} $CROWN from the pot of season ${season}, on chain.`);
}

/** The faucet's next claim time, for the Mint (0: now). */
export const faucetAt = () => chain.me?.faucetAt ?? 0;
