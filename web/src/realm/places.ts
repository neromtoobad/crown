// Places in the realm where E does something: the Mint counter, the hall of the throne, the Library, the Hippodrome
// stables, every hall's door and every lord on their village green.
import { HIPPODROME, HOUSES, LANDMARKS, yardOf } from './layout.ts';
import { ARENA } from './race.ts';
import { play, type Prompt, type Seat } from './play.ts';
import { LIBRARY, LIB_ROOM, ROOMS, SHOP, SHOP_ROOM, SMITHY, SMITHY_ROOM, TAVERN, TAVERN_ROOM, THRONE_HALL, THRONE_ROOM, THRONE_SEAT, doorOf, inRoom, isShopRoom, libDoor, throneDoor } from './rooms.ts';
import { shopNear, shops } from './shops.ts';

export interface Place extends Prompt { x: number; z: number; r: number }

/** Which halls the story has opened to you (set by the story, so this file needn't import it). */
export const gate = { open: (_h: number) => true };

const MINT_RY = 0.2; // matches Buildings.tsx
const [mx, mz] = LANDMARKS[4].pos;

/** A point in the Hippodrome's own frame, in world coordinates. */
function arena(ax: number, az: number): [number, number] {
  const c = Math.cos(HIPPODROME.rot), s = Math.sin(HIPPODROME.rot);
  return [HIPPODROME.pos[0] + ax * c + az * s, HIPPODROME.pos[1] - ax * s + az * c];
}
export const STABLES = arena(0, -(ARENA.R + 24));

export const PLACES: Place[] = [
  { id: 'mint', verb: 'Trade', what: 'at the Aldous Mint counter', panel: 'mint', x: mx + Math.sin(MINT_RY) * 20, z: mz + Math.cos(MINT_RY) * 20, r: 8 },
  { id: 'door-lib', verb: 'Enter', what: "Quillon's Library", panel: 'enter', house: LIBRARY, x: libDoor().out[0], z: libDoor().out[1], r: 5 },
  { id: 'council', verb: 'Enter', what: 'the hall of the Ashen Throne', panel: 'enter', house: THRONE_ROOM, x: throneDoor().out[0], z: throneDoor().out[1], r: 7 },
  { id: 'stables', verb: 'Race', what: 'drive a chariot, or bet from the stands', panel: 'race', x: STABLES[0], z: STABLES[1], r: 14 },
  ...HOUSES.flatMap((h): Place[] => {
    const [yx, yz] = yardOf(h);
    const door = doorOf(h);
    return [
      { id: `door-${h.id}`, verb: 'Enter', what: `the hall of House ${h.name}`, panel: 'enter', house: h.id, x: door.x + Math.sin(door.face) * 3, z: door.z + Math.cos(door.face) * 3, r: 7 },
      { id: `lord-${h.id}`, verb: 'Talk', what: `to the lord of House ${h.name}`, panel: 'lord', house: h.id, x: yx, z: yz, r: 13 },
    ];
  }),
];

/** Inside each hall: the way out, the lord on the dais and the house's game. */
export const ROOM_PLACES: Place[] = ROOMS.flatMap((r): Place[] => {
  const h = HOUSES[r.house];
  const at = (lx: number, lz: number) => { const [x, z] = inRoom(r, lx, lz); return { x, z }; };
  return [
    { id: `leave-${r.house}`, verb: 'Leave', what: `the hall of House ${h.name}`, panel: 'leave', house: r.house, ...at(0, r.d / 2 - 1.5), r: 4 },
    { id: `hall-lord-${r.house}`, verb: 'Talk', what: `to the lord of House ${h.name}`, panel: 'lord', house: r.house, ...at(0, -r.d / 2 + 11.5), r: 4.5 },
    { id: `game-${r.house}`, verb: 'Play', what: `${r.gameName}`, panel: 'game', house: r.house, ...at(r.station[0], r.station[1] + 3.5), r: 4 },
  ];
});
// Inside the Library: the door, the dice table, the chronicle on its lectern, and the two scribes at their desks.
{
  const r = LIB_ROOM, at = (lx: number, lz: number) => { const [x, z] = inRoom(r, lx, lz); return { x, z }; };
  ROOM_PLACES.push(
    { id: 'leave-lib', verb: 'Leave', what: "Quillon's Library", panel: 'leave', house: LIBRARY, ...at(0, r.d / 2 - 0.5), r: 2.6 },
    { id: 'game-lib', verb: 'Sit down', what: 'to Liar’s Dice with Hobb Quillon', panel: 'game', house: LIBRARY, ...at(0, 3.6), r: 2.6 },
    { id: 'chronicle', verb: 'Read', what: 'the chronicle, the Book of Ages', panel: 'library', ...at(-8.5, -8.5), r: 3.2 },
    { id: 'scribes', verb: 'Ask', what: 'the scribes Claude and Codex what to do next', panel: 'scribes', ...at(9, -7.5), r: 3.6 },
  );
}
// Inside the throne hall: the door, and the foot of the throne's stair, where the council of the realm is held.
{
  const r = THRONE_HALL, at = (lx: number, lz: number) => { const [x, z] = inRoom(r, lx, lz); return { x, z }; };
  ROOM_PLACES.push(
    { id: 'leave-throne', verb: 'Leave', what: 'the hall of the Ashen Throne', panel: 'leave', house: THRONE_ROOM, ...at(0, r.d / 2 - 1.5), r: 4 },
    { id: 'throne-council', verb: 'Stand', what: 'before the Ashen Throne', panel: 'council', ...at(0, THRONE_SEAT.stair + 2.5), r: 5 },
  );
}

// Inside the tavern, the smithy and the shop: the door, and the keeper (behind the bar, at the anvil, at the counter).
for (const [r, i, panel] of [[TAVERN_ROOM, TAVERN, 'tavern'], [SMITHY_ROOM, SMITHY, 'smithy'], [SHOP_ROOM, SHOP, 'shop']] as const) {
  const at = (lx: number, lz: number) => { const [x, z] = inRoom(r, lx, lz); return { x, z }; };
  const keeper = panel === 'tavern' ? at(-1.2, -r.d / 2 + 6.6) : panel === 'smithy' ? at(2.4, -2.2) : at(0.6, -r.d / 2 + 7);
  ROOM_PLACES.push(
    { id: `leave-${panel}`, verb: 'Leave', what: `the ${panel}`, panel: 'leave', house: i, ...at(0, r.d / 2 - 0.8), r: 2.2 },
    { id: `keeper-${panel}`, verb: 'Talk', what: `to the ${panel === 'tavern' ? 'keeper' : panel === 'smithy' ? 'smith' : 'shopkeeper'}`, panel, house: i, ...keeper, r: 2.8 },
  );
}

/** The nearest thing you can do from (x, z), if any. A hall the story hasn't reached yet is barred: you can only knock. */
export function findPlace(x: number, z: number, seat: Seat): Prompt | undefined {
  let best: Place | undefined, bd = Infinity;
  for (const p of play.inside >= 0 ? ROOM_PLACES : PLACES) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < p.r && d < bd) { bd = d; best = p; }
  }
  // The tavern, the smithy and the shop in every town (their doors are found once the towns are laid out).
  if (play.inside < 0) {
    const s = shopNear(x, z);
    if (s && Math.hypot(s.out[0] - x, s.out[1] - z) < bd) return { id: `door-${s.kind}-${s.town}`, verb: 'Enter', what: `${s.name}, the ${s.kind}`, panel: 'shop-door' };
  }
  if (best && isShopRoom(play.inside) && shops.at && best.panel !== 'leave') {
    const s = shops.at;
    return { ...best, what: `to ${s.keeper}${s.kind === 'smithy' ? ', the smith' : ''}` };
  }
  if (best?.panel === 'leave' && isShopRoom(play.inside) && shops.at) return { ...best, what: shops.at.name };
  if (!best) return undefined;
  if (best.panel === 'enter' && best.house! < HOUSES.length && !gate.open(best.house!)) return { ...best, verb: 'Knock', what: `at the hall of House ${HOUSES[best.house!].name} (barred for now)` };
  if (best.panel === 'lord' && best.house === seat.house) return { ...best, verb: 'Talk', what: 'to your steward' };
  return best;
}
