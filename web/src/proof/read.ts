// The proof page's reader. Every number on proof.html comes from here, and everything here comes from the chain: a
// few contract reads (pinned to one block) and the event logs of the four contracts from their deployment block to that
// same block. Nothing is cached on a server and nothing is typed in by hand: what can't be rebuilt from these is left
// off the page and said so.
//
// The public RPC rate-limits (HTTP 429). The reads go out as one JSON-RPC batch, the logs as one getLogs call for all
// four contracts per block range (the range halves if the RPC refuses it), and viem's transport backs off and retries
// on 429. "Read again" only fetches the blocks since the last read.
import { decodeEventLog, type Abi, type Address, type Hex } from 'viem';
import { crownAbi, faucetAbi, racesAbi, realmAbi } from '../chain/abi.ts';
import { ADDR, FROM_BLOCK, pub } from '../chain/evm.ts';
import { runRace } from '../realm/raceSim.ts';

export type Contract = 'realm' | 'races' | 'token' | 'faucet';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = Record<string, any>;
export interface Ev { c: Contract; name: string; args: Args; block: bigint; tx: Hex; i: number }

export const ZERO = '0x0000000000000000000000000000000000000000';
const lc = (a: unknown) => String(a).toLowerCase();
const AT: Record<string, { c: Contract; abi: Abi }> = {
  [lc(ADDR.realm)]: { c: 'realm', abi: realmAbi as unknown as Abi },
  [lc(ADDR.races)]: { c: 'races', abi: racesAbi as unknown as Abi },
  [lc(ADDR.token)]: { c: 'token', abi: crownAbi as unknown as Abi },
  [lc(ADDR.faucet)]: { c: 'faucet', abi: faucetAbi as unknown as Abi },
};

// ---------- Fetching ----------

/** Every event of the four contracts read so far, oldest first, and the last block they cover. */
const seen = { to: undefined as bigint | undefined, events: [] as Ev[] };
let step = 5_000_000n;

async function logs(from: bigint, to: bigint, onStep: (s: string) => void) {
  const out: Ev[] = [];
  for (let a = from; a <= to;) {
    const b = a + step - 1n < to ? a + step - 1n : to;
    onStep(`Reading events in blocks ${a.toLocaleString()} to ${b.toLocaleString()}`);
    let raw;
    try {
      raw = await pub.getLogs({ address: [ADDR.realm, ADDR.races, ADDR.token, ADDR.faucet], fromBlock: a, toBlock: b });
    } catch (e) {
      // Too many logs or too wide a range for this RPC: ask for half as much. (429s are already retried by viem.)
      if (step > 1_000n) { step /= 2n; await new Promise((r) => setTimeout(r, 600)); continue; }
      throw e;
    }
    for (const l of raw) {
      const k = AT[lc(l.address)];
      if (!k || l.blockNumber === null || l.transactionHash === null) continue;
      try {
        const d = decodeEventLog({ abi: k.abi, data: l.data, topics: l.topics });
        out.push({ c: k.c, name: String(d.eventName), args: (d.args ?? {}) as Args, block: l.blockNumber, tx: l.transactionHash, i: l.logIndex ?? 0 });
      } catch { /* an event not in our ABIs */ }
    }
    a = b + 1n;
  }
  return out.sort((x, y) => (x.block === y.block ? x.i - y.i : x.block < y.block ? -1 : 1));
}

export interface Reads {
  block: bigint;
  time: number; // the block's timestamp, seconds
  cap: bigint; // CrownToken.SUPPLY
  totalSupply: bigint;
  balRealm: bigint;
  balRaces: bigint;
  balFaucet: bigint;
  season: number;
  seasonEnds: number;
  seasonSecs: number;
  pot: bigint;
  libraryBank: bigint;
  raceCount: number;
  seasonsClosed: number;
  treasury: Address;
  houses: { id: number; favour: bigint; rounds: number; wins: number; entry: bigint; members: number }[];
}

async function reads(): Promise<Reads> {
  const head = await pub.getBlockNumber();
  // A couple of blocks back, so every node behind the public RPC has the state.
  const blockNumber = head > 2n ? head - 2n : head;
  const tok = { address: ADDR.token, abi: crownAbi, blockNumber } as const;
  const rlm = { address: ADDR.realm, abi: realmAbi, blockNumber } as const;
  const [blk, cap, totalSupply, balRealm, balRaces, balFaucet, realm, seasonsClosed, raceCount] = await Promise.all([
    pub.getBlock({ blockNumber }),
    pub.readContract({ ...tok, functionName: 'SUPPLY' }),
    pub.readContract({ ...tok, functionName: 'totalSupply' }),
    pub.readContract({ ...tok, functionName: 'balanceOf', args: [ADDR.realm] }),
    pub.readContract({ ...tok, functionName: 'balanceOf', args: [ADDR.races] }),
    pub.readContract({ ...tok, functionName: 'balanceOf', args: [ADDR.faucet] }),
    pub.readContract({ ...rlm, functionName: 'getRealm' }),
    pub.readContract({ ...rlm, functionName: 'seasonsClosed' }),
    pub.readContract({ address: ADDR.races, abi: racesAbi, blockNumber, functionName: 'raceCount' }),
  ]);
  return {
    block: blockNumber, time: Number(blk.timestamp), cap, totalSupply, balRealm, balRaces, balFaucet,
    season: realm.season, seasonEnds: Number(realm.seasonEnds), seasonSecs: Number(realm.seasonSecs), pot: realm.pot,
    libraryBank: realm.libraryBank, raceCount, seasonsClosed, treasury: realm.treasury,
    houses: realm.houses.map((h, id) => ({ id, favour: h.favour, rounds: Number(h.rounds), wins: Number(h.wins), entry: h.entry, members: h.members })),
  };
}

/** Read the chain: the state at one block, and every event up to that block (only the new blocks after the first time). */
let reading: Promise<Proof> | undefined;
export function readChain(onStep: (s: string) => void): Promise<Proof> {
  // One read at a time, so two can't both add the same blocks' events.
  reading ??= readOnce(onStep).finally(() => { reading = undefined; });
  return reading;
}
async function readOnce(onStep: (s: string) => void): Promise<Proof> {
  onStep('Reading the contracts');
  const r = await reads();
  const from = seen.to === undefined ? FROM_BLOCK : seen.to + 1n;
  if (from <= r.block) {
    const fresh = await logs(from, r.block, onStep);
    seen.events.push(...fresh);
    seen.to = r.block;
  }
  onStep('Adding it up');
  return build(r, seen.events.filter((e) => e.block <= r.block));
}

// ---------- Adding it up ----------

export interface Sum { count: number; amount: bigint; last?: Hex }
const sum = (evs: Ev[], f: (e: Ev) => bigint): Sum =>
  evs.reduce<Sum>((s, e) => ({ count: s.count + 1, amount: s.amount + f(e), last: e.tx }), { count: 0, amount: 0n });

export interface FeeRow { kind: number; c: Contract; count: number; gross: bigint; pot: bigint; treasury: bigint; burned: bigint }
export interface RaceRow {
  n: number; laps: number; seed?: number; calledTx?: Hex; settledTx?: Hex; block?: bigint;
  status: 'betting' | 'running' | 'settled' | 'void';
  bets: bigint; bettors: number; whips: [number, number][];
  order?: number[]; finishMs?: number[]; ticks?: number; payout: bigint; claimed: bigint; swept: boolean; offAt?: number;
  /** The race re-run here in the browser (raceSim.ts) from its seed and whips: does it match the chain's result? */
  replay?: 'match' | 'differs';
  sim?: string;
}
export interface SeasonRow { season: number; house: number; pot: bigint; favour: bigint; claimed: bigint; claims: number; rolled?: bigint; tx: Hex }
export interface Check { label: string; chain: bigint; rebuilt: bigint }

export interface Proof {
  reads: Reads;
  events: number;
  firstBlock: bigint;
  supply: { minted: Sum; burnedEvents: Sum; burnedByFees: bigint; otherBurns: bigint; dropped: bigint };
  fees: FeeRow[];
  spent: { entries: Sum; stakes: Sum; bets: Sum; whips: Sum; tolls: Sum; total: bigint };
  paid: { library: Sum; libraryLost: number; walkedOut: number; raceWins: Sum; raceRefunds: Sum; crowns: Sum; total: bigint; raceOwed: bigint };
  halls: { rounds: Sum; finished: number; wins: number; judgedWins: number; perHall: { rounds: number; wins: number }[] };
  otherIn: { libraryFunded: Sum; gifts: Sum };
  treasuryGot: bigint;
  pot: { fromEntries: bigint; fromTolls: bigint; fromWhips: bigint; fromTakeout: bigint; unbacked: bigint; swept: bigint; gifts: bigint; rolled: bigint; crowned: bigint; rebuilt: bigint };
  bank: { edge: bigint; funded: bigint; lost: bigint; paidOut: bigint; rebuilt: bigint; openWagers: bigint; openRounds: number };
  held: { realm: { pot: bigint; bank: bigint; openWagers: bigint; unclaimedCrowns: bigint; expected: bigint }; races: { openBets: bigint; owed: bigint; expected: bigint } };
  faucet: { claims: Sum; drips: Sum; stocked: Sum; out: bigint; recipients: number };
  houseFavourRebuilt: bigint[];
  seasons: SeasonRow[];
  races: RaceRow[];
  players: { count: number; joinedThisSeason: number; faucetOnly: number };
  checks: Check[];
}

function build(r: Reads, evs: Ev[]): Proof {
  const by = (c: Contract, name: string) => evs.filter((e) => e.c === c && e.name === name);
  const big = (x: unknown) => BigInt(x as bigint);

  // Supply: minted once at deploy (Transfer from 0), burned = Transfer to 0.
  const transfers = by('token', 'Transfer');
  const minted = sum(transfers.filter((e) => lc(e.args.from) === ZERO), (e) => big(e.args.value));
  const burnedEvents = sum(transfers.filter((e) => lc(e.args.to) === ZERO), (e) => big(e.args.value));

  // Fees, by contract and kind.
  const feeEvs = evs.filter((e) => e.name === 'Fee' && (e.c === 'realm' || e.c === 'races'));
  const fees: FeeRow[] = [];
  for (const e of feeEvs) {
    const kind = Number(e.args.kind);
    let row = fees.find((f) => f.kind === kind && f.c === e.c);
    if (!row) fees.push((row = { kind, c: e.c, count: 0, gross: 0n, pot: 0n, treasury: 0n, burned: 0n }));
    const p = big(e.args.pot), t = big(e.args.treasury), b = big(e.args.burned);
    row.count++; row.pot += p; row.treasury += t; row.burned += b; row.gross += p + t + b;
  }
  fees.sort((a, b) => a.kind - b.kind);
  const feeOf = (kind: number) => fees.filter((f) => f.kind === kind);
  const feeSum = (kind: number, k: 'gross' | 'pot') => feeOf(kind).reduce((s, f) => s + f[k], 0n);
  const feeTx = (kind: number) => feeEvs.filter((e) => Number(e.args.kind) === kind).at(-1)?.tx;
  const burnedByFees = fees.reduce((s, f) => s + f.burned, 0n);
  const treasuryGot = fees.reduce((s, f) => s + f.treasury, 0n);

  // What players paid in.
  const entered = by('realm', 'Entered');
  const staked = by('realm', 'Staked');
  const bets = by('races', 'Bet');
  const whipEvs = by('races', 'Whip');
  const entries = sum(entered, (e) => big(e.args.entry));
  const stakes = sum(staked, (e) => big(e.args.stake));
  const betSum = sum(bets, (e) => big(e.args.amount));
  // A Whip event carries no amount and a Sealed event no toll: their fee events do (pot + treasury + burned = the cost).
  const whips: Sum = { count: whipEvs.length, amount: feeSum(4, 'gross'), last: whipEvs.at(-1)?.tx ?? feeTx(4) };
  const tolls: Sum = { count: feeOf(1).reduce((s, f) => s + f.count, 0), amount: feeSum(1, 'gross'), last: feeTx(1) };

  // What the game paid out.
  const libResults = by('realm', 'LibraryResult');
  const library = sum(libResults.filter((e) => e.args.won), (e) => big(e.args.paid));
  const voided = new Set(by('races', 'RaceVoided').map((e) => Number(e.args.race)));
  const raceClaims = by('races', 'RaceClaimed');
  const raceWins = sum(raceClaims.filter((e) => !voided.has(Number(e.args.race))), (e) => big(e.args.amount));
  const raceRefunds = sum(raceClaims.filter((e) => voided.has(Number(e.args.race))), (e) => big(e.args.amount));
  const crownClaims = by('realm', 'CrownClaimed');
  const crowns = sum(crownClaims, (e) => big(e.args.amount));

  // Halls: they pay no $CROWN (a win is favour, seals and tallies), so they are counted, not summed.
  const finished = by('realm', 'Finished');
  const perHall = Array.from({ length: 8 }, (_, h) => ({
    rounds: entered.filter((e) => Number(e.args.hall) === h).length,
    wins: finished.filter((e) => Number(e.args.hall) === h && e.args.won).length,
  }));

  // Money put in that isn't a player's play: the Library's bank funded, and gifts to the pot (not from the Races).
  const libraryFunded = sum(by('realm', 'LibraryFunded'), (e) => big(e.args.amount));
  const potAdded = by('realm', 'PotAdded');
  const gifts = sum(potAdded.filter((e) => lc(e.args.from) !== lc(ADDR.races)), (e) => big(e.args.amount));

  // Races, one row each.
  const races = new Map<number, RaceRow>();
  const race = (n: number) => {
    let x = races.get(n);
    if (!x) races.set(n, (x = { n, laps: 0, status: 'betting', bets: 0n, bettors: 0, whips: [], payout: 0n, claimed: 0n, swept: false }));
    return x;
  };
  const bettors = new Map<number, Set<string>>();
  for (const e of by('races', 'RaceCalled')) Object.assign(race(Number(e.args.race)), { laps: Number(e.args.laps), offAt: Number(e.args.offAt), calledTx: e.tx, sim: String(e.args.sim) });
  for (const e of bets) {
    const x = race(Number(e.args.race));
    x.bets += big(e.args.amount);
    const s = bettors.get(x.n) ?? new Set();
    s.add(lc(e.args.player)); bettors.set(x.n, s); x.bettors = s.size;
  }
  for (const e of by('races', 'RaceStarted')) Object.assign(race(Number(e.args.race)), { seed: Number(e.args.seed), status: 'running' });
  for (const e of whipEvs) race(Number(e.args.race)).whips.push([Number(e.args.tick), Number(e.args.house)]);
  let unbacked = 0n;
  for (const e of by('races', 'RaceSettled')) {
    const x = race(Number(e.args.race));
    const total = big(e.args.total), payout = big(e.args.payout);
    Object.assign(x, {
      status: 'settled', seed: Number(e.args.seed), order: [...e.args.order].map(Number), finishMs: [...e.args.finishMs].map(Number),
      ticks: Number(e.args.ticks), payout, settledTx: e.tx, block: e.block,
    });
    // Nobody backed the winner: what was left after the takeout went to the season pot.
    if (payout === 0n) unbacked += total - (total * 500n) / 10_000n;
  }
  for (const e of by('races', 'RaceVoided')) Object.assign(race(Number(e.args.race)), { status: 'void', payout: big(e.args.total), settledTx: e.tx, block: e.block });
  for (const e of raceClaims) race(Number(e.args.race)).claimed += big(e.args.amount);
  const sweptEvs = by('races', 'RaceSwept');
  for (const e of sweptEvs) race(Number(e.args.race)).swept = true;
  const swept = sweptEvs.reduce((s, e) => s + big(e.args.amount), 0n);
  for (const x of races.values()) {
    if (x.status !== 'settled' || x.seed === undefined || !x.order) continue;
    const re = runRace(x.seed, x.laps, x.whips);
    const same = re.ticks === x.ticks && re.order.every((h, i) => h === x.order![i]) && re.finishMs.every((m, i) => m === x.finishMs![i]);
    x.replay = same ? 'match' : 'differs';
  }
  const raceList = [...races.values()].sort((a, b) => b.n - a.n);
  const raceOwed = raceList.filter((x) => (x.status === 'settled' || x.status === 'void') && !x.swept).reduce((s, x) => s + x.payout - x.claimed, 0n);
  const openBets = raceList.filter((x) => x.status === 'betting' || x.status === 'running').reduce((s, x) => s + x.bets, 0n);

  // Seasons crowned, their claims, and what rolled on.
  const rolled = new Map(by('realm', 'CrownRolled').map((e) => [Number(e.args.season), big(e.args.amount)]));
  const seasons: SeasonRow[] = by('realm', 'SeasonCrowned').map((e) => {
    const s = Number(e.args.season);
    const cl = crownClaims.filter((c) => Number(c.args.season) === s);
    return {
      season: s, house: Number(e.args.house), pot: big(e.args.pot), favour: big(e.args.favour), tx: e.tx,
      claimed: cl.reduce((t, c) => t + big(c.args.amount), 0n), claims: cl.length, rolled: rolled.get(s),
    };
  }).sort((a, b) => b.season - a.season);
  const unclaimedCrowns = seasons.filter((s) => s.rolled === undefined && s.house !== 255).reduce((t, s) => t + s.pot - s.claimed, 0n);

  // The season pot rebuilt: every 85% share and every addition, less the pots set aside for crowned houses.
  const pot = {
    fromEntries: feeSum(0, 'pot'), fromTolls: feeSum(1, 'pot'), fromWhips: feeSum(4, 'pot'), fromTakeout: feeSum(2, 'pot'),
    unbacked, swept, gifts: gifts.amount,
    rolled: [...rolled.values()].reduce((s, x) => s + x, 0n),
    crowned: seasons.reduce((s, x) => s + x.pot, 0n),
    rebuilt: 0n,
  };
  pot.rebuilt = pot.fromEntries + pot.fromTolls + pot.fromWhips + pot.fromTakeout + pot.unbacked + pot.swept + pot.gifts + pot.rolled - pot.crowned;

  // The Library's bank rebuilt: 85% of the edge, funding, lost wagers in; wins (beyond the wager returned) out.
  const wagerOf = new Map(staked.map((e) => [big(e.args.round), big(e.args.wager)]));
  const closedRounds = new Set(libResults.map((e) => big(e.args.round)));
  let lost = 0n, paidOut = 0n;
  for (const e of libResults) {
    const w = wagerOf.get(big(e.args.round)) ?? 0n;
    if (e.args.won) paidOut += big(e.args.paid) - w; else lost += w;
  }
  const open = staked.filter((e) => !closedRounds.has(big(e.args.round)));
  const openWagers = open.reduce((s, e) => s + big(e.args.wager), 0n);
  const bank = { edge: feeSum(3, 'pot'), funded: libraryFunded.amount, lost, paidOut, rebuilt: 0n, openWagers, openRounds: open.length };
  bank.rebuilt = bank.edge + bank.funded + bank.lost - bank.paidOut;

  // The faucet.
  const claims = sum(by('faucet', 'Claimed'), (e) => big(e.args.amount));
  const drips = sum(by('faucet', 'Dripped'), (e) => big(e.args.amount));
  const stocked = sum(transfers.filter((e) => lc(e.args.to) === lc(ADDR.faucet)), (e) => big(e.args.value));
  const out = transfers.filter((e) => lc(e.args.from) === lc(ADDR.faucet)).reduce((s, e) => s + big(e.args.value), 0n);
  const fed = new Set([...by('faucet', 'Claimed'), ...by('faucet', 'Dripped')].map((e) => lc(e.args.to)));

  // House favour this season, rebuilt from FavourEarned.
  const houseFavourRebuilt = Array.from({ length: 8 }, () => 0n);
  for (const e of by('realm', 'FavourEarned')) if (Number(e.args.season) === r.season) houseFavourRebuilt[Number(e.args.house)] += big(e.args.amount);

  // Players: addresses that did something in the game.
  const acts: [Contract, string, string][] = [
    ['realm', 'Joined', 'player'], ['realm', 'Entered', 'player'], ['realm', 'Staked', 'player'], ['realm', 'Sealed', 'player'],
    ['realm', 'Named', 'player'], ['races', 'Bet', 'player'], ['races', 'Whip', 'player'],
  ];
  const players = new Set(acts.flatMap(([c, n, k]) => by(c, n).map((e) => lc(e.args[k]))));
  const joinedThisSeason = new Set(by('realm', 'Joined').filter((e) => Number(e.args.season) === r.season).map((e) => lc(e.args.player))).size;

  const spentTotal = entries.amount + stakes.amount + betSum.amount + whips.amount + tolls.amount;
  const paidTotal = library.amount + raceWins.amount + raceRefunds.amount + crowns.amount;
  const realmExpected = pot.rebuilt + bank.rebuilt + openWagers + unclaimedCrowns;
  const racesExpected = openBets + raceOwed;

  const checks: Check[] = [
    { label: 'Supply burned: the drop in totalSupply vs the burn events', chain: r.cap - r.totalSupply, rebuilt: burnedEvents.amount },
    { label: 'Minted: SUPPLY vs mint events', chain: r.cap, rebuilt: minted.amount },
    { label: 'Season pot: Realm.pot() vs rebuilt from events', chain: r.pot, rebuilt: pot.rebuilt },
    { label: 'Library bank: Realm.libraryBank() vs rebuilt from events', chain: r.libraryBank, rebuilt: bank.rebuilt },
    { label: 'Realm holds: balanceOf(Realm) vs pot + bank + open stakes + unclaimed crowns', chain: r.balRealm, rebuilt: realmExpected },
    { label: 'Races holds: balanceOf(Races) vs open bets + winnings not yet claimed', chain: r.balRaces, rebuilt: racesExpected },
    { label: 'Faucet holds: balanceOf(Faucet) vs sent in less handed out', chain: r.balFaucet, rebuilt: stocked.amount - out },
    { label: 'House favour this season: Realm vs FavourEarned events', chain: r.houses.reduce((s, h) => s + h.favour, 0n), rebuilt: houseFavourRebuilt.reduce((s, x) => s + x, 0n) },
  ];

  return {
    reads: r, events: evs.length, firstBlock: FROM_BLOCK,
    supply: { minted, burnedEvents, burnedByFees, otherBurns: burnedEvents.amount - burnedByFees, dropped: r.cap - r.totalSupply },
    fees,
    spent: { entries, stakes, bets: betSum, whips, tolls, total: spentTotal },
    paid: {
      library, libraryLost: libResults.filter((e) => !e.args.won && Number(e.args.count) > 0).length,
      walkedOut: libResults.filter((e) => Number(e.args.count) === 0).length,
      raceWins, raceRefunds, crowns, total: paidTotal, raceOwed,
    },
    halls: {
      rounds: entries, finished: finished.length, wins: finished.filter((e) => e.args.won).length,
      judgedWins: finished.filter((e) => e.args.won && e.args.judged).length, perHall,
    },
    otherIn: { libraryFunded, gifts },
    treasuryGot,
    pot, bank,
    held: {
      realm: { pot: pot.rebuilt, bank: bank.rebuilt, openWagers, unclaimedCrowns, expected: realmExpected },
      races: { openBets, owed: raceOwed, expected: racesExpected },
    },
    faucet: { claims, drips, stocked, out, recipients: fed.size },
    houseFavourRebuilt,
    seasons,
    races: raceList,
    players: { count: players.size, joinedThisSeason, faucetOnly: [...fed].filter((a) => !players.has(a)).length },
    checks,
  };
}
