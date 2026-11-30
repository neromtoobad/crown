// The Marlowe Hippodrome on chain (Races.sol): read the latest race, keep the track showing it, and do the chores any
// player may do (start a race at the off, settle it once the whips are in, call the next one). Bets and whips are paid
// in $CROWN; the contract runs the race in its own simulator, the same whole-number race the track draws (raceSim.ts).
import { live, showChainRace, type ChainRaceView } from '../realm/race.ts';
import { HOUSES } from '../realm/layout.ts';
import { fmt, note } from '../realm/ledger.ts';
import { ADDR, call, chain, ev, onChain, pub, units, wei } from './evm.ts';
import { racesAbi } from './abi.ts';

/** Matches the contract: betting closes at the off; the race starts (its seed drawn from that block), and whips count
 *  for the first 40 s from the start. */
export const WHIP_SECS = 40;
/** What a whip costs, in $CROWN (Races.whipCost). */
export const WHIP_COST = 10;
/** The smallest bet, in $CROWN (Races.minBet). */
export const MIN_BET = 10;
/** ETH a player needs before trying to settle: ~13.3M gas limit at 0.012 gwei, plus a little. */
export const SETTLE_ETH = 0.00017;
// (a player only settles a race themself with 3x this; otherwise the keeper does)

const settling = new Set<number>(), calling = new Set<number>(), starting = new Set<number>();

/** The latest race on chain and your ticket in it. */
export async function readRace(n: number, who?: `0x${string}`): Promise<ChainRaceView> {
  const [r, t] = await Promise.all([
    pub.readContract({ address: ADDR.races, abi: racesAbi, functionName: 'getRace', args: [n] }),
    who ? pub.readContract({ address: ADDR.races, abi: racesAbi, functionName: 'getTicket', args: [n, who] }) : Promise.resolve(undefined),
  ]);
  return {
    n: r.n, seed: r.seed, laps: r.laps,
    offMs: Number(r.offAt) * 1000,
    startMs: r.started ? Number(r.startedAt) * 1000 : undefined,
    whips: r.whipTicks.map((tk, i) => [tk, r.whipHouses[i]] as [number, number]),
    settled: r.settled, voided: r.voided, order: [...r.order], finishMs: [...r.finishMs],
    pools: r.pools.map(units), payout: units(r.payout),
    ticket: t && t.backed ? { bets: t.bets.map(units), whips: t.whips, claimed: t.claimed, owed: units(t.owed) } : undefined,
  };
}

export async function pollRace() {
  if (!onChain()) return;
  try {
    const count = await pub.readContract({ address: ADDR.races, abi: racesAbi, functionName: 'raceCount' });
    if (count === 0) { maybeCall(-1); return; }
    const cv = await readRace(count - 1, chain.account);
    showChainRace(cv);
    const now = Date.now();
    // At the off anyone may start the race: the contract draws its seed from that block, after the last bet. A whip
    // or a settle would start it too; starting it now just shows the race running sooner, to whoever is watching.
    if (!cv.settled && cv.startMs === undefined && now > cv.offMs + 1500 && (cv.ticket || live.watch) && !starting.has(cv.n)) {
      starting.add(cv.n);
      call('Starting the race: the seed is drawn on chain', 'races', 'startRace', [cv.n], true).catch(() => {}).finally(() => void pollRace());
    }
    // Anyone may settle a race once the whip window has closed: the contract runs it. Settling is the heaviest call in
    // the game (a 3-lap race used 10.16M gas, ~0.0001 ETH), more than a new player's gas drip, so the realm's keeper
    // (/api/lord, the drip wallet) settles it for everyone. A lord with plenty of ETH may still settle it themself.
    const runFrom = cv.startMs ?? cv.offMs;
    // Any signed-in tab asks: the keeper checks the race itself and settles it once, so a race never sits unsettled.
    if (!cv.settled && now > runFrom + (WHIP_SECS + 2) * 1000 && !settling.has(cv.n)) {
      settling.add(cv.n);
      const mine = chain.eth >= SETTLE_ETH * 3;
      (mine ? call('Settling the race on chain', 'races', 'settle', [cv.n], true).then(() => undefined) : keeperSettle())
        .then(() => readRace(cv.n))
        .then((done) => {
          if (done.voided) note(`Race ${cv.n} was void on chain: every bet can be taken back.`);
          else if (done.settled) note(`Race ${cv.n} settled on chain: House ${HOUSES[done.order[0]]?.name ?? '?'} first.`);
          else settling.delete(cv.n);
        })
        .catch((e) => { console.warn('[chain] settle', e); setTimeout(() => settling.delete(cv.n), 10_000); })
        .finally(() => void pollRace());
    }
    if (cv.settled) {
      maybeCall(cv.n);
    }
  } catch (e) { console.warn('[chain] race', e); }
}

/** Ask the realm's keeper to settle the latest race (it pays the gas). */
async function keeperSettle() {
  const r = await fetch('/api/lord', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ via: 'settle' }) });
  const b = await r.json() as { error?: string };
  if (!r.ok) throw new Error(b.error ?? `keeper ${r.status}`);
}

/** The very first race is called while you watch. After that a race is called only when someone asks for one (the
 *  button, or a bet with no race open): an unbacked race still costs the keeper a full settle. */
function maybeCall(last: number) {
  if (last >= 0 || !live.watch || !chain.account || calling.has(last)) return;
  calling.add(last);
  void callRace(true).catch(() => {});
}

export async function callRace(quiet = false) {
  const s = await call('Calling the next race', 'races', 'callRace', [], quiet);
  const c = ev<{ race: number; laps: number }>(s, 'RaceCalled');
  if (c) note(`Race ${c.race} called at the Hippodrome: ${c.laps} ${c.laps === 1 ? 'lap' : 'laps'}, 90 s of betting.`);
  await pollRace();
}

export async function bet(house: number, crown: number) {
  const cv = live.chain!;
  await call(`Backing House ${HOUSES[house].name} with ${crown} $CROWN`, 'races', 'bet', [cv.n, house, wei(crown)]);
  live.race.backed = house;
  note(`Backed House ${HOUSES[house].name} with ${crown} $CROWN in race ${cv.n}, on chain.`, house);
  await pollRace();
}

export async function whip(house: number) {
  const cv = live.chain!;
  const s = await call(`Cracking the whip for ${HOUSES[house].name}`, 'races', 'whip', [cv.n, house]);
  const w = ev<{ tick: number }>(s, 'Whip');
  note(`Cracked a whip for House ${HOUSES[house].name} in race ${cv.n} at tick ${w?.tick ?? '?'}: ${WHIP_COST} $CROWN, counted as favour.`, house);
  await pollRace();
}

export async function collect() {
  const cv = live.chain!;
  const s = await call('Collecting your winnings', 'races', 'claimRace', [cv.n]);
  const got = units(ev<{ amount: bigint }>(s, 'RaceClaimed')?.amount ?? 0n);
  note(`Collected ${fmt(got)} $CROWN from race ${cv.n}, on chain.`);
  await pollRace();
}

/** What your ticket is owed once the race is settled: a share of the payout, or your bets back if it was void. */
export function winnings(cv: ChainRaceView) {
  if (!cv.settled || !cv.ticket || cv.ticket.claimed) return 0;
  return cv.ticket.owed ?? 0;
}

let timer: ReturnType<typeof setInterval> | undefined;
/** Start polling: every 3 s while you watch the Hippodrome or hold a ticket in the live race, else every 15 s (the
 *  public RPC rate-limits, and every open tab shares it). */
let lastPoll = 0;
export function startRacePolling() {
  if (timer) return;
  timer = setInterval(() => {
    if (!onChain()) return;
    const hot = live.watch || (!!live.chain?.ticket && !live.chain.settled);
    if (!hot && Date.now() - lastPoll < 15_000) return;
    lastPoll = Date.now();
    void pollRace();
  }, 3000);
  void pollRace();
}

if ((import.meta as { env?: { DEV?: boolean } }).env?.DEV && typeof window !== 'undefined') Object.assign(window, { __races: { pollRace, callRace, bet, whip, collect } });
