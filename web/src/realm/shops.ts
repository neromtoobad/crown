// More places to go in: a tavern, a smithy and a shop in every town (the capital and the eight seats), each in a real
// house a few strides from the town's well, with a painted sign hanging over the door and a lamp beside it. Walk up
// and press E to go in. Inside, the keeper sells what each place sells, in practice $CROWN only:
//   tavern  a drink and the talk of the town (a rumour that's true: the next lord on your road, work going, the Watch);
//           a round for the room, after which nobody here saw a thing (the Watch loses you); a bed till morning.
//   smithy  new shoes for your horses (the chariot runs faster) or iron-rimmed wheels (the whip comes back sooner).
//   shop    a hooded cloak (the Watch spots you from less far) or a spyglass (the radar sees further).
// What you buy lasts a day of play (24 minutes, a whole turn of the sun), and a night's sleep counts against it.
// The smithy and the shop shut at nine at night and open at six; the tavern never shuts.
// Every place of a kind shares one room off the map (rooms.ts); the keeper and the name change with the town.
import { CAPITAL, HOUSES } from './layout.ts';
import { HOMES } from './Buildings.tsx';
import { marketLayout } from './Market.tsx';
import { free } from './collide.ts';
import { ground } from './heights.ts';
import { emitPlay, play } from './play.ts';
import { ledger, spend } from './ledger.ts';
import { LORDS, nextHouse, say } from './missions.ts';
import { jobs, OFFER, offering, townName } from './jobs.ts';
import { watch } from './watch.ts';
import { DAY_SECONDS, sky } from './sky.ts';
import { TAVERN, enterRoom, fade, smallDoor } from './rooms.ts';

export type ShopKind = 'tavern' | 'smithy' | 'shop';
export const KINDS: ShopKind[] = ['tavern', 'smithy', 'shop'];
/** What each kind is called on the prompt and the radar. */
export const KIND_NAME: Record<ShopKind, string> = { tavern: 'tavern', smithy: 'smithy', shop: 'shop' };

/** Who keeps each place, by town (the capital first, then the eight houses in order). */
const NAMES: Record<ShopKind, { name: string; keeper: string; body: 'peasant-m' | 'peasant-f' }[]> = {
  tavern: [
    { name: 'The Ember and Crown', keeper: 'Aldo', body: 'peasant-m' },
    { name: 'The Grey Heron', keeper: 'Nell', body: 'peasant-f' },
    { name: 'The Sheaf and Boar', keeper: 'Bram', body: 'peasant-m' },
    { name: 'The Golden Cask', keeper: 'Livia', body: 'peasant-f' },
    { name: 'The Drowned Lantern', keeper: 'Tobin', body: 'peasant-m' },
    { name: 'The Owl’s Rest', keeper: 'Hester', body: 'peasant-f' },
    { name: 'The Pick and Pint', keeper: 'Dunstan', body: 'peasant-m' },
    { name: 'The Snowbound', keeper: 'Ingrid', body: 'peasant-f' },
    { name: 'The Cliff Gull', keeper: 'Corwin', body: 'peasant-m' },
  ],
  smithy: [
    { name: 'Harlan’s Forge', keeper: 'Harlan', body: 'peasant-m' },
    { name: 'The Anchor Forge', keeper: 'Marta', body: 'peasant-f' },
    { name: 'Edric’s Smithy', keeper: 'Edric', body: 'peasant-m' },
    { name: 'The Ram’s Anvil', keeper: 'Rosalind', body: 'peasant-f' },
    { name: 'Fenn’s Smithy', keeper: 'Fenn', body: 'peasant-m' },
    { name: 'The Pine Forge', keeper: 'Gilda', body: 'peasant-f' },
    { name: 'Ulric’s Ironworks', keeper: 'Ulric', body: 'peasant-m' },
    { name: 'The Frost Forge', keeper: 'Sigrid', body: 'peasant-f' },
    { name: 'Bertram’s Smithy', keeper: 'Bertram', body: 'peasant-m' },
  ],
  shop: [
    { name: 'Pell’s Store', keeper: 'Pell', body: 'peasant-m' },
    { name: 'The Harbour Chandler', keeper: 'Orla', body: 'peasant-f' },
    { name: 'Wat’s Store', keeper: 'Wat', body: 'peasant-m' },
    { name: 'The Vine Market', keeper: 'Beatrix', body: 'peasant-f' },
    { name: 'Quentin’s Store', keeper: 'Quentin', body: 'peasant-m' },
    { name: 'The Woodsman’s Store', keeper: 'Mirabel', body: 'peasant-f' },
    { name: 'Cuthbert’s Store', keeper: 'Cuthbert', body: 'peasant-m' },
    { name: 'The Fur Trader', keeper: 'Agnes', body: 'peasant-f' },
    { name: 'Lorne’s Store', keeper: 'Lorne', body: 'peasant-m' },
  ],
};

export interface Shop {
  kind: ShopKind; town: number; name: string; keeper: string; body: 'peasant-m' | 'peasant-f';
  /** The door on the house front, the way it faces, the house floor, and where you stand to go in. */
  x: number; z: number; face: number; y: number; out: [number, number];
}
export const shops = {
  list: [] as Shop[],
  /** The place you're inside now (play.inside is its room; this says which town's). */
  at: undefined as Shop | undefined,
};
if (import.meta.env.DEV) Object.assign(window, { __shops: shops });

const TOWNS = [{ id: -1, cx: CAPITAL.pos[0] + 20, cz: CAPITAL.pos[1] + 10, size: 240 }, ...HOUSES.map((h) => ({ id: h.id, cx: h.pos[0], cz: h.pos[1] + 4, size: 180 }))];
const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

/** Pick three houses near each town's well: their front doors on open ground, apart from each other and from the
 *  person with work by the well. Waits until the town and the market are laid out (and the job givers placed). */
export function placeShops() {
  if (shops.list.length) return true;
  const mk = marketLayout();
  if (!mk || !HOMES.length || !jobs.givers.length) return false;
  const wells = mk.P.well ?? [];
  TOWNS.forEach((t, ti) => {
    const inTown = wells.filter((w) => Math.abs(w.x - t.cx) < t.size / 2 && Math.abs(w.z - t.cz) < t.size / 2);
    const w = inTown.sort((a, b) => dist(a.x, a.z, t.cx, t.cz) - dist(b.x, b.z, t.cx, t.cz))[0] ?? { x: t.cx, z: t.cz };
    const giver = jobs.givers.find((g) => g.town === t.id);
    const picks: Shop[] = [];
    const homes = HOMES.map((h) => {
      const fx = Math.sin(h.ry), fz = Math.cos(h.ry);
      const x = h.x + fx * (h.sz / 2), z = h.z + fz * (h.sz / 2);
      return { h, x, z, fx, fz, d: dist(x, z, w.x, w.z), floor: ground(h.x, h.z) };
    }).filter((c) => c.d > 9 && c.d < 120).sort((a, b) => (a.d - a.h.sx * a.h.sz * 0.05) - (b.d - b.h.sx * b.h.sz * 0.05));
    // The front door has to open onto the street, not halfway up a bank or out over a drop (the mountain and cliff
    // towns are steep): first try for level ground, then allow a little more.
    for (const tol of [0.5, 1, 1.8]) for (const c of homes) {
      if (picks.length === 3) break;
      const out: [number, number] = [c.x + c.fx * 3, c.z + c.fz * 3];
      if (Math.abs(ground(...out) - c.floor) > tol || Math.abs(ground(c.x + c.fx * 7, c.z + c.fz * 7) - c.floor) > tol * 2) continue;
      if (!free(out[0], out[1], 1.6) || !free(c.x + c.fx * 6, c.z + c.fz * 6, 1.6)) continue;
      if (picks.some((p) => dist(p.x, p.z, c.x, c.z) < 16)) continue;
      if (giver && dist(giver.x, giver.z, out[0], out[1]) < 7) continue;
      const kind = KINDS[picks.length], who = NAMES[kind][ti];
      picks.push({ kind, town: t.id, ...who, x: c.x, z: c.z, face: c.h.ry, y: c.floor - 0.4, out });
    }
    shops.list.push(...picks);
  });
  return true;
}

/** The door you're standing at, if any. */
export function shopNear(x: number, z: number) {
  let best: Shop | undefined, bd = 3.6;
  for (const s of shops.list) { const d = dist(x, z, s.out[0], s.out[1]); if (d < bd) { bd = d; best = s; } }
  return best;
}
/** Walk in (or, after hours, find the door shut). */
export function enterShop(s: Shop) {
  if (!isOpen(s)) {
    say([{ who: s.keeper, text: `We’re shut for the night, my lord. ${s.name} opens at six in the morning. The tavern’s still serving.` }]);
    return;
  }
  shops.at = s;
  smallDoor.at = { face: s.face, out: s.out };
  enterRoom(TAVERN + KINDS.indexOf(s.kind));
}
/** The smithy and the shop keep shop hours; the tavern never shuts. */
export const isOpen = (s: Shop, h = sky.hour) => s.kind === 'tavern' || (h >= 6 && h < 21);
export const where = (s: Shop) => `${s.name}, ${townName(s.town)}`;
export const townOf = (s: Shop) => townName(s.town);

// ---- what you can buy

export type GoodId = 'shoes' | 'rims' | 'cloak' | 'glass';
export interface Good { id: GoodId; kind: ShopKind; name: string; price: number; does: string }
export const GOODS: Good[] = [
  { id: 'shoes', kind: 'smithy', name: 'New shoes for your horses', price: 25, does: 'Your chariot’s top speed goes up by a tenth.' },
  { id: 'rims', kind: 'smithy', name: 'Iron rims for your wheels', price: 30, does: 'The whip (Space) is ready again in 2 seconds, not 3.' },
  { id: 'cloak', kind: 'shop', name: 'A hooded cloak', price: 30, does: 'The Watch has to come a third closer to spot you.' },
  { id: 'glass', kind: 'shop', name: 'A spyglass', price: 35, does: 'The radar shows half as far again.' },
];
/** Game hours each thing you bought has left (24 when new). */
export const goods: Record<GoodId, number> = { shoes: 0, rims: 0, cloak: 0, glass: 0 };
if (import.meta.env.DEV) Object.assign(window, { __goods: goods });
export const has = (g: GoodId) => goods[g] > 0;

/** Wear what you bought down with the day (only while you play, and not while time stands still). */
export function tickGoods(dt: number) {
  if (play.mode !== 'play' || sky.stop) return;
  const h = (dt * 24) / DAY_SECONDS;
  for (const k of Object.keys(goods) as GoodId[]) if (goods[k] > 0) {
    goods[k] = Math.max(0, goods[k] - h);
    if (goods[k] === 0) emitPlay();
  }
}

export function buy(g: Good, s: Shop) {
  if (!spend(g.price, `Bought ${g.name.toLowerCase()} at ${where(s)}`)) return `Not enough practice $CROWN: it’s ${g.price}.`;
  goods[g.id] = 24;
  return `${g.name}: ${g.does.charAt(0).toLowerCase()}${g.does.slice(1)} For a day of play.`;
}

// ---- the tavern

export const DRINK = 3, ROUND = 15, BED = 20;
let lastRumour = -1;
/** Something true that's being said in the tavern. */
function rumour(s: Shop): string {
  const out: string[] = [];
  const n = nextHouse();
  if (n !== undefined) out.push(`They say ${LORDS[n].name} sits in the hall at ${HOUSES[n].seat} waiting for anyone with the nerve to play. Nobody’s beaten them yet this season.`);
  const work = jobs.givers.filter((g) => g.town !== s.town && offering(g));
  if (work.length) {
    const g = work[Math.floor(Math.random() * work.length)];
    out.push(`${g.name} over in ${townName(g.town)} was in last night. ${OFFER[g.next]}, they said, and it pays. Ask by the well.`);
  }
  if (watch.level > 0) out.push('The Watch were in asking about you not an hour ago. I said I’d never seen you. Keep your head down.');
  out.push('There’s racing at the Marlowe Hippodrome at any hour. Drive your own chariot, or bet from the stands.');
  out.push('The Watch can’t see far after dark, or in rain or fog. Folk with something to hide travel at night.');
  out.push(`Go and see the smith, my lord. New shoes and your chariot runs like the wind for a day.`);
  if (sky.weather !== 'clear') out.push(sky.weather === 'rain' ? 'Rain like this keeps the Watch under the eaves. Half of them won’t see past the next house.' : 'In a fog like this you could walk past the whole Watch and they’d never know.');
  let i = Math.floor(Math.random() * out.length);
  if (out.length > 1 && i === lastRumour) i = (i + 1) % out.length;
  lastRumour = i;
  return out[i];
}

export function drink(s: Shop) {
  if (!spend(DRINK, `A drink at ${where(s)}`)) return false;
  say([{ who: `${s.keeper}, who keeps ${s.name}`, text: rumour(s) }]);
  return true;
}
/** Everyone drinks on you, and nobody saw a thing. */
export const tavernCheer = { at: -99 };
export function round(s: Shop) {
  if (!spend(ROUND, `Stood a round at ${where(s)}`)) return false;
  tavernCheer.at = performance.now() / 1000;
  const was = watch.level;
  watch.level = 0; watch.unseen = 0;
  say([{ who: `${s.keeper}, who keeps ${s.name}`, text: was ? 'A round on the lord! … And if the Watch comes asking, there’s nobody in here but honest drinkers.' : 'A round on the lord! You’ll not want for friends in this town.' }]);
  return true;
}
/** Sleep in a bed upstairs till seven in the morning. Only from dusk on. */
export const canSleep = (h = sky.hour) => h >= 18 || h < 6;
export function sleep(s: Shop) {
  if (!canSleep()) return false;
  if (!spend(BED, `A bed for the night at ${where(s)}`)) return false;
  const skipped = (7 - sky.hour + 24) % 24;
  fade.at = performance.now(); fade.dur = 2400;
  setTimeout(() => {
    sky.hour = 7; sky.next = NaN;
    for (const k of Object.keys(goods) as GoodId[]) goods[k] = Math.max(0, goods[k] - skipped);
    watch.level = 0; watch.unseen = 0;
    play.panel = undefined;
    emitPlay();
    setTimeout(() => { fade.dur = 900; }, 1300);
    say([{ who: `${s.keeper}, who keeps ${s.name}`, text: 'Morning, my lord. Seven o’clock and a fine day for it. Mind the step on your way out.' }]);
  }, 1200);
  return true;
}
/** What it says on the purse line of the panel. */
export const purse = () => ledger.crown;
