// The practice purse, kept in this browser for anyone who hasn't signed in: practice $CROWN (the same one token as on
// chain, but play money here), decrees, ravens, marches and a chronicle. Every number here is local, and the HUD says so.
import { HOUSES } from './layout.ts';
import { emitPlay } from './play.ts';

export interface Entry { t: number; text: string; house?: number }
export interface Ledger {
  /** Practice $CROWN in this browser. */
  crown: number;
  /** When the practice Mint last handed out $CROWN. */
  claimedAt: number;
  people: number[];
  chronicle: Entry[];
  marches: { id: string; from: number; to: number; started: number }[];
  /** Rounds won in each house's hall. */
  favour: number[];
}

const KEY = 'crown.practice';
/** What the practice Mint hands out, once a day (the testnet faucet gives the same). */
export const PRACTICE_CLAIM = 1000;
/** Practice hall entries match the contract's: 20 $CROWN, 25 at House Marrow's hall. */
export const practiceEntry = (h: number) => (h === 6 ? 25 : 20);

/** The last thing of each kind you did, with a timestamp: missions watch these. */
export const flags: { bought?: { h: number; t: number }; raven?: { to: number; t: number }; march?: { to: number; t: number }; race?: { place: number; house: number; t: number } } = {};
function fresh(): Ledger {
  return {
    crown: PRACTICE_CLAIM,
    claimedAt: Date.now(),
    people: HOUSES.map((h) => 40 + ((h.id * 31) % 7) * 6),
    chronicle: [{ t: Date.now(), text: 'You took a seat in the realm of Vael.' }],
    marches: [],
    favour: HOUSES.map(() => 0),
  };
}
export const ledger: Ledger = (() => {
  try { const s = localStorage.getItem(KEY); if (s) return { ...fresh(), ...JSON.parse(s), marches: [] }; } catch { /* private window */ }
  return fresh();
})();
function save(text?: string, house?: number) {
  if (text) ledger.chronicle.unshift({ t: Date.now(), text, house });
  ledger.chronicle.length = Math.min(ledger.chronicle.length, 60);
  try { localStorage.setItem(KEY, JSON.stringify({ ...ledger, marches: [] })); } catch { /* private window */ }
  emitPlay();
}

/** The practice Mint's daily handout. Returns what was given (0 if it's too soon). */
export function claimPractice() {
  if (Date.now() - ledger.claimedAt < 86_400_000) return 0;
  ledger.crown += PRACTICE_CLAIM; ledger.claimedAt = Date.now();
  save(`Took ${PRACTICE_CLAIM.toLocaleString()} practice $CROWN at the Aldous Mint.`);
  return PRACTICE_CLAIM;
}
/** Choose your house for practice play (on chain you join it at the Mint). */
export function choosePractice(h: number) {
  flags.bought = { h, t: Date.now() };
  save(`Stood with House ${HOUSES[h].name} at the Aldous Mint.`, h);
}
/** Spend practice $CROWN. False if the purse is short. */
export function spend(amount: number, why: string, house?: number) {
  if (amount > ledger.crown + 1e-9) return false;
  ledger.crown -= amount;
  save(`${why} (${fmt(amount)} practice $CROWN).`, house);
  return true;
}

export const DECREES = [
  { id: 'levy', name: 'Raise the levies', burn: 60, note: 'Burns $CROWN; more people come to the banner.' },
  { id: 'bless', name: 'Bless the harvest', burn: 40, note: 'Burns $CROWN; the next harvest pays more.' },
  { id: 'wall', name: 'Mend the walls', burn: 50, note: 'Burns $CROWN; your house is harder to take this season.' },
] as const;
export function decree(h: number, id: (typeof DECREES)[number]['id']) {
  const d = DECREES.find((x) => x.id === id)!;
  if (ledger.crown < d.burn) return false;
  ledger.crown -= d.burn;
  if (id === 'levy') ledger.people[h] += 6;
  save(`House ${HOUSES[h].name} decreed: ${d.name.toLowerCase()} (${d.burn} practice $CROWN burned).`, h);
  return true;
}
export function raven(from: number, to: number, text: string) {
  flags.raven = { to, t: Date.now() };
  save(`A raven flew from House ${HOUSES[from].name} to House ${HOUSES[to].name}: “${text.slice(0, 140)}”`, from);
}
export function muster(from: number, to: number) {
  flags.march = { to, t: Date.now() };
  ledger.marches.push({ id: `m${Date.now()}`, from, to, started: Date.now() });
  save(`House ${HOUSES[from].name} marched on House ${HOUSES[to].name}.`, from);
}
/** A hall game's entry, paid from the practice purse. */
export function playBurn(h: number, amount: number, game: string) {
  if (amount > ledger.crown + 1e-9) return false;
  ledger.crown -= amount;
  save(`Played ${game} in the hall of House ${HOUSES[h].name}: ${fmt(amount)} practice $CROWN entry.`, h);
  return true;
}
export function note(text: string, house?: number) { save(text, house); }
/** A reward: practice $CROWN into the purse (the HUD shows the "+" ticking up). */
export function pay(amount: number, why: string) { ledger.crown += amount; lastPay.amount = amount; lastPay.t = Date.now(); save(`${why} (+${fmt(amount)} practice $CROWN).`); }
export const lastPay = { amount: 0, t: 0 };

export const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}k` : Math.round(n).toLocaleString());
