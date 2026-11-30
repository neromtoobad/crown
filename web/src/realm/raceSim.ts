// The chariot race itself: a pure function of its seed, its laps and the whips cracked during it, stepped at a fixed
// 10 Hz. It runs on whole numbers only, because the EVM has no floating point: contracts-race/src/RaceSim.sol is the
// same code in Solidity, and the contract runs it to settle a race, so the browser's replay and the chain's result agree
// to the bit (web/tools/race-fixture.ts writes contracts-race/test/fixtures/races.json from this file; forge checks it).
// Keep the two in step: same operations, same order, same constants.
//
// Integer rules (both sides): every division truncates toward zero (Math.trunc here, `/` on int256 in Solidity), and
// every intermediate stays below 2^53 so JS numbers hold it exactly (the largest is BASE * FORM, about 2.8e13, and
// V * 1e7, about 3.8e14). Floats appear only in the read-only views at the bottom of `Runner`, for drawing.

const IDS = [0, 1, 2, 3, 4, 5, 6, 7];

/** The arena in its own frame: two straights of length L joined by half-circles around the ends of the spina. */
export const ARENA = { L: 120, R: 50, lanes: 8, inner: 9, gap: 5.3 };
/** World units per metre: the people of the realm are drawn a little over 3.5 units tall. */
export const M = 1.85;
export const laneR = (lane: number) => ARENA.inner + lane * ARENA.gap;
export const laneLen = (r: number) => 2 * ARENA.L + 2 * Math.PI * r;
/** The length of the middle lane (about 413.1 units): drawing only. The sim uses the integer constants below. */
export const MID = laneLen(laneR(3.5));

/** A point on the lane of radius r, `s` units from the finish line (the middle of the near straight). */
export function lanePoint(r: number, s: number, out: { x: number; z: number; yaw: number }) {
  const { L } = ARENA;
  const P = laneLen(r);
  let u = (((s + L / 2) % P) + P) % P; // measured from the start of the near straight
  if (u < L) { out.x = -L / 2 + u; out.z = r; out.yaw = Math.PI / 2; return out; }
  u -= L;
  if (u < Math.PI * r) { const a = u / r; out.x = L / 2 + r * Math.sin(a); out.z = r * Math.cos(a); out.yaw = Math.PI / 2 + a; return out; }
  u -= Math.PI * r;
  if (u < L) { out.x = L / 2 - u; out.z = -r; out.yaw = -Math.PI / 2; return out; }
  u -= L;
  const a = u / r;
  out.x = -L / 2 - r * Math.sin(a); out.z = -r * Math.cos(a); out.yaw = -Math.PI / 2 + a;
  return out;
}

/** Every race is run for a cup named after one of the judges. Names only. */
export const CUPS = [
  { name: 'The Palomir Cup', laps: 3 },
  { name: 'The Lorimer Stakes', laps: 2 },
  { name: 'The Marlowe Derby', laps: 3 },
  { name: "Garrow's Lantern Sprint", laps: 1 },
  { name: 'The Aldous Purse', laps: 2 },
  { name: 'The Quillon Classic', laps: 3 },
  { name: 'The Harrow Gold', laps: 2 },
];

/** One sim tick, in seconds (for the real-time stepping in race.ts). The sim itself counts whole ticks. */
export const DT = 0.1;
/** No race runs longer than this (3 minutes); a team that hasn't finished by then is placed by distance. */
export const MAX_TICKS = 1800;

// ---- Fixed-point scales and constants (RaceSim.sol has the same literals) ----
/** Fractions (form, drift, stamina) are millionths. */
export const ONE = 1_000_000;
/** Progress round the course is in billionths of a lap. */
export const LAP = 1_000_000_000;
/** Speeds are in millionths of a world unit per second. 26 units a second (about 14 m/s): a fair team. */
const BASE = 26_000_000;
const HALF_BASE = 13_000_000; // below half pace a team pulls away more slowly
const COOL = 11_700_000; // 45% of BASE: the cool-down lap
/** Lanes are counted in hundredths of a lane; a team drifts at most 0.16 of a lane a tick. */
const LN = 100;
const LANE_STEP = 16;
/** How long a lap is for a team at lane position `ln` (hundredths), in 1e-5 units: 0.75 * MID + 0.25 * the lane's own
 *  length, so the inside is shorter, though not by the full geometry. LAP_A = (0.75 * MID + 0.25 * (240 + 18π)) * 1e5,
 *  LAP_B = 0.25 * 2π * 5.3 * 1e5 / 100, both rounded. */
const LAP_A = 38_396_348;
const LAP_B = 8_325;
/** dP = V * DIST_K / lapLen: V (1e-6 units/s) * 0.1 s, over lapLen (1e-5 units), in 1e-9 laps. */
const DIST_K = 10_000_000;
/** Lengths in billionths of a lap of the middle lane (units / MID * 1e9): a length and a half, a length, 0.8 of one. */
const AHEAD_GAP = 36_310_666; // 15 units
const BODY_GAP = 24_207_111; // 10 units: nose to tail
const CLEAR_GAP = 19_365_689; // 8 units
/** Whips: +14% for 22 ticks (2.2 s), at a cost in stamina. */
const WHIP_TICKS = 22;
/** Random rolls are 32-bit: `x < R_xxx` is `rand() < xxx` exactly (thresholds are ceil(p * 2^32)). */
const R_LAST_LAP_WHIP = 85_899_346; // 0.02
const R_WHIP = 17_179_870; // 0.004
const R_BOXED_MOVE = 343_597_384; // 0.08
const R_RAIL_MOVE = 107_374_183; // 0.025
const TWO32 = 4294967296;
const HALF32 = 2147483648;

/** A mulberry32: 32-bit integer steps, returning a whole number in [0, 2^32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}
const seedOf = (n: number) => Math.imul(n + 0x9e37, 0x85ebca6b) ^ 0xc2b2ae35;
const tdiv = (a: number, b: number) => Math.trunc(a / b);

export class Runner {
  /** `lane` is where the team started; `tl` the lane it is heading for (it drifts there a little each tick). */
  house: number; lane: number; tl: number;
  /** Held up by a team just ahead in the same lane, this tick. */
  blocked = false;
  /** A lane change the driver asked for that waits (up to 2 s) for the lane to clear. */
  want: 0 | -1 | 1 = 0; wantUntil = 0;
  /** Practice pool (gold staked on this team in a practice race). */
  pool: number;

  // The sim's state, all whole numbers.
  /** Progress in billionths of a lap, now and at the previous tick. */
  pI = 0; prevPI = 0;
  /** Speed, in millionths of a unit a second. */
  vI = 0;
  /** Lane position in hundredths of a lane, now and at the previous tick. */
  lnI: number; prevLnI: number;
  /** Form, drift and stamina in millionths. */
  formI: number; driftI = 0; staminaI = ONE;
  /** Ticks of whip left. */
  whipT = 0;
  /** Microseconds after the off when the team crossed the line; 0 until it does. */
  finUs = 0;
  /** Distance along its own lane in 1e-7 units, now and at the previous tick (the wheels and the gait). */
  distI = 0; prevDistI = 0;

  constructor(house: number, lane: number, formI: number, pool: number) {
    this.house = house; this.lane = lane; this.tl = lane; this.lnI = lane * LN; this.prevLnI = this.lnI;
    this.formI = formI; this.pool = pool;
  }

  // Read-only float views, for drawing and the HUD. The sim never reads these.
  /** Laps run. */
  get p() { return this.pI / LAP; }
  get prevP() { return this.prevPI / LAP; }
  /** Speed in laps (of the middle lane) a second, as before: `v * MID` is units a second. */
  get v() { return this.vI / ONE / MID; }
  /** Lane position (it can sit between lanes while moving). */
  get ln() { return this.lnI / LN; }
  get prevLn() { return this.prevLnI / LN; }
  get form() { return this.formI / ONE; }
  get drift() { return this.driftI / ONE; }
  get stamina() { return this.staminaI / ONE; }
  /** Seconds of whip left. */
  get whip() { return this.whipT * DT; }
  /** Seconds after the off when the team crossed the line. */
  get finish(): number | undefined { return this.finUs > 0 ? this.finUs / 1e6 : undefined; }
  /** The finish as the contract reports it: whole milliseconds, rounded. */
  get finishMs(): number | undefined { return this.finUs > 0 ? tdiv(this.finUs + 500, 1000) : undefined; }
  /** Distance travelled in units along its own lane. */
  get dist() { return this.distI / 1e7; }
  /** `dist` at the previous tick: the scene draws between the two, so motion is smooth at any frame rate. */
  get prev() { return this.prevDistI / 1e7; }
}

export interface Whip { tick: number; house: number; by: 'you' | 'lord' }
/** A lane change asked for by the player driving a team: -1 is inward (to the left), +1 outward. */
export interface Move { tick: number; house: number; dir: -1 | 1 }
export interface Race {
  n: number; seed: number; cup: (typeof CUPS)[number];
  phase: 'parade' | 'run' | 'done';
  t: number; tick: number; runners: Runner[]; whips: Whip[]; moves: Move[];
  backed?: number; yourWhips: number;
  /** The race's generator: whole numbers in [0, 2^32). */
  rand: () => number; doneAt?: number;
  /** The house whose chariot the player drives, if any: its lord neither steers nor whips. */
  driver?: number;
  /** A race the contract called: its clock is the chain's and it is settled there. */
  chain?: boolean;
}

/** Race n of the practice calendar, or (with `seed` and `laps`) a race the contract called. */
export function newRace(n: number, seed = seedOf(n) >>> 0, laps?: number): Race {
  const rand = rng(seed);
  const lanes = IDS.slice();
  for (let i = lanes.length - 1; i > 0; i--) { const j = Math.floor((rand() * (i + 1)) / TWO32); [lanes[i], lanes[j]] = [lanes[j], lanes[i]]; }
  const runners = IDS.map((id) => {
    const formI = 950_000 + Math.floor((rand() * 100_000) / TWO32); // 0.95 to 1.05
    const pool = 200 + Math.floor((rand() * 1600 + HALF32) / TWO32); // practice only, but drawn to keep the stream in step
    return new Runner(id, lanes.indexOf(id), formI, pool);
  });
  const cup = laps === undefined ? CUPS[n % CUPS.length] : { ...CUPS[n % CUPS.length], laps };
  return { n, seed, cup, phase: 'parade', t: 0, tick: 0, runners, whips: [], moves: [], yourWhips: 3, rand };
}

/** Is lane `l` clear beside `ru` (no team within 0.85 of a lane and 0.8 of a length either way)? */
function clear(r: Race, ru: Runner, l: number) {
  if (l < 0 || l > ARENA.lanes - 1) return false;
  const at = l * LN;
  for (const o of r.runners) if (o !== ru && Math.abs(o.lnI - at) < 85 && Math.abs(o.pI - ru.pI) < CLEAR_GAP) return false;
  return true;
}
/** The team right ahead of `ru` in its lane, within a length and a half, if any. */
function ahead(r: Race, ru: Runner) {
  let best: Runner | undefined, bg = AHEAD_GAP;
  for (const o of r.runners) {
    if (o === ru || o.finUs > 0 || Math.abs(o.lnI - ru.lnI) > 70) continue;
    const g = o.pI - ru.pI;
    if (g > 0 && g < bg) { bg = g; best = o; }
  }
  return best;
}

/** One fixed tick of the race. */
export function tick(r: Race) {
  const k = ++r.tick;
  for (const w of r.whips) if (w.tick === k) r.runners[w.house].whipT = WHIP_TICKS;
  for (const m of r.moves) if (m.tick === k) { const ru = r.runners[m.house]; ru.want = m.dir; ru.wantUntil = k + 20; }
  for (const ru of r.runners) if (ru.want) {
    const to = ru.tl + ru.want;
    if (to < 0 || to > ARENA.lanes - 1 || k > ru.wantUntil) ru.want = 0;
    else if (clear(r, ru, to)) { ru.tl = to; ru.want = 0; }
  }
  const lapsP = r.cup.laps * LAP;
  for (const ru of r.runners) {
    const fin = ru.finUs > 0;
    const lord = ru.house !== r.driver;
    // The lords crack their own whips, more often on the last lap.
    if (lord && !fin && ru.whipT <= 0 && r.rand() < (lapsP - ru.pI < LAP ? R_LAST_LAP_WHIP : R_WHIP)) r.whips.push({ tick: k + 1, house: ru.house, by: 'lord' });
    // drift = drift * 0.97 + (rand - 0.5) * 0.012
    ru.driftI = tdiv(ru.driftI * 97, 100) + tdiv((r.rand() - HALF32) * 12_000, TWO32);
    let target = tdiv(BASE * ru.formI, ONE);
    target = tdiv(target * (ONE + ru.driftI), ONE);
    if (ru.whipT > 0) { target = tdiv(target * 114, 100); ru.staminaI = Math.max(0, ru.staminaI - 16_000); ru.whipT--; }
    else ru.staminaI = Math.min(ONE, ru.staminaI + 2_000);
    target = tdiv(target * (840_000 + tdiv(ru.staminaI * 16, 100)), ONE); // * (0.84 + 0.16 * stamina)
    if (fin) target = COOL; // the cool-down lap
    // Boxed in: a team just ahead in your lane sets your pace. A lord who is boxed in, or sees the rail open, changes lane.
    const front = fin ? undefined : ahead(r, ru);
    ru.blocked = !!front && front.vI < target;
    if (front) target = Math.min(target, front.pI - ru.pI < BODY_GAP ? tdiv(front.vI * 97, 100) : front.vI);
    if (lord && !fin && Math.abs(ru.lnI - ru.tl * LN) < 5) {
      const at = ru.tl, roll = r.rand();
      if (ru.blocked && roll < R_BOXED_MOVE) { const out = at + 1, inn = at - 1; ru.tl = clear(r, ru, out) ? out : clear(r, ru, inn) ? inn : at; }
      else if (!ru.blocked && roll < R_RAIL_MOVE && clear(r, ru, at - 1)) ru.tl = at - 1;
    }
    ru.vI += tdiv((target - ru.vI) * (ru.vI < HALF_BASE ? 5 : 9), 100);
    ru.prevLnI = ru.lnI;
    const d = ru.tl * LN - ru.lnI;
    ru.lnI += d > LANE_STEP ? LANE_STEP : d < -LANE_STEP ? -LANE_STEP : d;
    const before = ru.pI;
    ru.prevPI = before;
    ru.pI += tdiv(ru.vI * DIST_K, LAP_A + LAP_B * ru.lnI);
    ru.prevDistI = ru.distI;
    ru.distI += ru.vI;
    // Crossed the line this tick: interpolate when, in microseconds.
    if (!fin && ru.pI >= lapsP) ru.finUs = k * 100_000 - tdiv((ru.pI - lapsP) * 100_000, ru.pI - before);
  }
  if (r.doneAt === undefined && r.runners.every((ru) => ru.finUs > 0)) { r.doneAt = k * DT; r.phase = 'done'; }
}

/** Order by who is ahead: finishers by time, then the rest by distance (ties keep house order). */
export function standings(r: Race) {
  return [...r.runners].sort((a, b) =>
    a.finUs > 0 && b.finUs > 0 ? a.finUs - b.finUs : a.finUs > 0 ? -1 : b.finUs > 0 ? 1 : b.pI - a.pI);
}

/** Run a whole race the way the contract settles it (no player driving): every team over the line, or MAX_TICKS.
 *  `finishMs` is 0 for a team that never finished. Matches `RaceSim.run` in contracts-race. */
export function runRace(seed: number, laps: number, whips: readonly (readonly [number, number])[]) {
  const r = newRace(0, seed >>> 0, laps);
  r.whips = whips.map(([t, h]) => ({ tick: t, house: h, by: 'you' as const }));
  while (r.phase !== 'done' && r.tick < MAX_TICKS) tick(r);
  return {
    order: standings(r).map((ru) => ru.house),
    finishMs: r.runners.map((ru) => ru.finishMs ?? 0),
    lanes: r.runners.map((ru) => ru.lane),
    ticks: r.tick,
  };
}

export const totalPool = (r: Race) => r.runners.reduce((s, ru) => s + ru.pool, 0);
/** Pari-mutuel odds: everything staked, less a 5% burn, shared by the backers of the winner. */
export const odds = (r: Race, ru: Runner) => (totalPool(r) * 0.95) / ru.pool;
