// Writes contracts-race/test/fixtures/races.json: races run by the browser's integer sim (raceSim.ts), which the
// Solidity port (contracts-race/src/RaceSim.sol) must match to the bit. Run from web/: node tools/race-fixture.ts
// (node 22.6+ strips the types; older 22.x needs --experimental-strip-types). Then, in contracts-race/: forge test.
import { writeFileSync } from 'node:fs';
import { CUPS, MAX_TICKS, newRace, runRace, tick } from '../src/realm/raceSim.ts';

type Whips = [number, number][];
interface Case { name: string; seed: number; laps: number; whips: Whips }

let x = 20261130;
const next = () => (x = (Math.imul(x, 1103515245) + 12345) >>> 0);
const pick = <T>(a: readonly T[]) => a[next() % a.length];
const LAPS = [...new Set(CUPS.map((c) => c.laps))].sort(); // 1, 2, 3: every lap count the game runs
/** The tick each house crossed the line in a race with these whips (for whipping teams that have finished). */
function finishTicks(seed: number, laps: number, whips: Whips) {
  const r = newRace(0, seed, laps);
  r.whips = whips.map(([t, h]) => ({ tick: t, house: h, by: 'you' }));
  const at: number[] = [];
  while (r.phase !== 'done' && r.tick < MAX_TICKS) { tick(r); r.runners.forEach((ru, h) => { if (ru.finUs > 0 && at[h] === undefined) at[h] = r.tick; }); }
  return at;
}

const cases: Case[] = [];
// 1. Varied seeds, every lap count, 0 to 30 whips anywhere in the race (some past its end).
for (let i = 0; i < 60; i++) {
  const laps = LAPS[i % LAPS.length], seed = next();
  const k = i % 6 === 0 ? 0 : next() % 31;
  const whips: Whips = [];
  for (let j = 0; j < k; j++) whips.push([1 + (next() % (laps * 190 + 40)), next() % 8]);
  // Every fourth race repeats some whips: the same tick twice for one house, and the same tick for several houses.
  if (i % 4 === 1 && whips.length) { const [t, h] = whips[0]; whips.push([t, h], [t, (h + 3) % 8], [t, (h + 5) % 8]); }
  cases.push({ name: `random-${i}`, seed, laps, whips });
}
// 2. Whips cracked over teams that have already finished (they change nothing but stamina, and must still match).
for (let i = 0; i < 6; i++) {
  const laps = LAPS[i % LAPS.length], seed = next();
  const base: Whips = Array.from({ length: 8 }, () => [1 + (next() % 150), next() % 8] as [number, number]);
  const fin = finishTicks(seed, laps, base);
  const whips = base.slice();
  for (let h = 0; h < 8; h++) if (fin[h] !== undefined) whips.push([fin[h] + 1 + (next() % 5), h], [fin[h] + 1, h]);
  cases.push({ name: `after-finish-${i}`, seed, laps, whips });
}
// 3. Edge cases.
cases.push({ name: 'seed-zero', seed: 0, laps: 3, whips: [] });
cases.push({ name: 'seed-max', seed: 0xffffffff, laps: 1, whips: [] });
cases.push({ name: 'all-whipped-at-1', seed: 7, laps: 2, whips: Array.from({ length: 8 }, (_, h) => [1, h] as [number, number]) });
cases.push({ name: 'tick-zero-and-far', seed: 99, laps: 1, whips: [[0, 3], [MAX_TICKS, 2], [MAX_TICKS + 1, 1], [5000, 4], [0xffffffff, 5]] });
cases.push({ name: 'same-tick-storm', seed: 31337, laps: 3, whips: Array.from({ length: 30 }, (_, j) => [120, j % 8] as [number, number]) });
cases.push({ name: 'one-house-flogged', seed: 4242, laps: 3, whips: Array.from({ length: 25 }, (_, j) => [1 + j * 20, 6] as [number, number]) });
// Everyone whipped as soon as a whip runs out, for the whole 40 s whip window: stamina hits zero (a heavy stress case).
cases.push({ name: 'whip-window-storm', seed: 555, laps: 3, whips: Array.from({ length: 8 * 19 }, (_, j) => [1 + Math.floor(j / 8) * 22, j % 8] as [number, number]) });
// 4. Races cut off at MAX_TICKS (more laps than any cup runs): the teams still out are placed by distance.
cases.push({ name: 'cutoff-11-laps-a', seed: 1, laps: 11, whips: [] });
cases.push({ name: 'cutoff-11-laps-b', seed: 2, laps: 11, whips: [[50, 0], [51, 1]] });
cases.push({ name: 'cutoff-12-laps', seed: 3, laps: 12, whips: [] });
cases.push({ name: 'cutoff-nobody-finishes', seed: 9, laps: 255, whips: [] });
// 5. The longest race found: the 3-lap seed with the most ticks among 20000, no whips (the gas ceiling).
{
  let best = { seed: 0, ticks: 0 };
  for (let i = 0; i < 20000; i++) { const seed = Math.imul(i + 1, 2654435761) >>> 0; const t = runRace(seed, 3, []).ticks; if (t > best.ticks) best = { seed, ticks: t }; }
  cases.push({ name: `longest-of-20000 (${best.ticks} ticks)`, seed: best.seed, laps: 3, whips: [] });
}

const races = cases.map((c) => {
  const o = runRace(c.seed, c.laps, c.whips);
  return { name: c.name, seed: c.seed, laps: c.laps, whipTicks: c.whips.map((w) => w[0]), whipHouses: c.whips.map((w) => w[1]), order: o.order, finishMs: o.finishMs, lanes: o.lanes, ticks: o.ticks };
});
const out = new URL('../../contracts-race/test/fixtures/races.json', import.meta.url);
writeFileSync(out, JSON.stringify({ count: races.length, races }, null, 1));
const ticks = races.map((r) => r.ticks);
console.log(`${races.length} races written to ${out.pathname}; ticks ${Math.min(...ticks)} to ${Math.max(...ticks)}; whips up to ${Math.max(...races.map((r) => r.whipTicks.length))}`);
