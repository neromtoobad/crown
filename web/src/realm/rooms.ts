// The halls inside the eight keeps. Each is built off the edge of the map (x ≥ ROOM_X), on a flat floor at y = 0,
// so the same walking, camera, collision and lighting code works indoors: walk into a keep's door outside and you
// are moved to its hall; walk back out of the hall door and you stand on the green before the keep again.
// While you are inside, the realm outside is hidden and the sun only reaches the floor through the windows.
import { CAPITAL, HOUSES, LANDMARKS, type House } from './layout.ts';
import { ground } from './heights.ts';
import { emitPlay, me, play } from './play.ts';

export const ROOM_X = 2400, ROOM_GAP = 300;
/** Anything past this x is indoors (the map ends at ±900). */
export const INDOOR_X = 1500;
export const indoors = (x: number) => x > INDOOR_X;

export type GameId = 'signals' | 'axes' | 'cups' | 'asp' | 'archery' | 'forge' | 'stones' | 'falcon' | 'dice';
export type Hall = 'harbour' | 'feast' | 'cellar' | 'marsh' | 'lodge' | 'forge' | 'ice' | 'aerie' | 'library' | 'throne' | 'tavern' | 'smithy' | 'shop';

export interface Room {
  house: number;
  /** Centre of the floor, in world units. */
  x: number; z: number;
  /** Width (x), depth (z) and height of the hall. */
  w: number; d: number; h: number;
  hall: Hall;
  game: GameId;
  gameName: string;
  /** One line on the game, for the Seal Book and the prompt. */
  pitch: string;
  /** Walls, floor, beams and the hearth's light. */
  wall: string; floor: 'planks' | 'flags' | 'ice' | 'earth'; beam: string; fire: string;
  /** Where the game is played and where you stand to start it, in the hall's own frame (x right, z toward the door). */
  station: [number, number];
  /** How the hall's people are dressed. */
  folk: string[];
}

const T: Record<number, Omit<Room, 'house' | 'x' | 'z'>> = {
  0: { w: 46, d: 64, h: 18, hall: 'harbour', game: 'signals', gameName: 'Lantern Signals', pitch: 'Repeat the ships’ lantern signals to bring them into Greywater.', wall: '#8f8f8c', floor: 'planks', beam: '#3b3631', fire: '#ffb066', station: [0, -12], folk: ['peasant-m', 'soldier', 'peasant-f'] },
  1: { w: 44, d: 70, h: 17, hall: 'feast', game: 'axes', gameName: 'Axe Throw', pitch: 'Five axes at the boar target. Bullseyes buy the next round.', wall: '#9c8a74', floor: 'flags', beam: '#4a2f22', fire: '#ff9a4a', station: [0, -6], folk: ['peasant-m', 'peasant-f', 'soldier', 'peasant-m'] },
  2: { w: 40, d: 60, h: 13, hall: 'cellar', game: 'cups', gameName: 'The Vintner’s Cups', pitch: 'A gold ram under one of three goblets. Watch the shuffle.', wall: '#7d6650', floor: 'flags', beam: '#3a2418', fire: '#ffb35c', station: [0, -10], folk: ['peasant-f', 'peasant-m'] },
  3: { w: 42, d: 62, h: 15, hall: 'marsh', game: 'asp', gameName: 'The Asp’s Basket', pitch: 'Steal gold from the asp’s basket. Freeze when it rises.', wall: '#6f7a62', floor: 'planks', beam: '#2c3324', fire: '#e6e69a', station: [0, -10], folk: ['peasant-f', 'soldier'] },
  4: { w: 40, d: 92, h: 17, hall: 'lodge', game: 'archery', gameName: 'Pinewatch Archery', pitch: 'Five arrows down the long range. Mind the wind.', wall: '#8a7356', floor: 'planks', beam: '#3d2c1c', fire: '#ffa65a', station: [0, 24], folk: ['peasant-m', 'soldier'] },
  5: { w: 48, d: 62, h: 20, hall: 'forge', game: 'forge', gameName: 'The Forge', pitch: 'Strike while the steel glows. Shape a blade worth a lord.', wall: '#6c625a', floor: 'earth', beam: '#2a221d', fire: '#ff7a2a', station: [0, -10], folk: ['soldier', 'peasant-m'] },
  6: { w: 44, d: 76, h: 18, hall: 'ice', game: 'stones', gameName: 'Ice Stones', pitch: 'Slide your stones to the lynx mark. Sweep to carry them.', wall: '#9aa3ab', floor: 'ice', beam: '#3e464f', fire: '#ffc48a', station: [0, 18], folk: ['soldier', 'peasant-f'] },
  7: { w: 46, d: 62, h: 19, hall: 'aerie', game: 'falcon', gameName: 'Falconry', pitch: 'Fly the house hawk along the cliffs and snatch the gulls.', wall: '#a8957a', floor: 'flags', beam: '#4b3324', fire: '#ffaa5e', station: [0, -14], folk: ['soldier', 'peasant-m'] },
};

export const ROOMS: Room[] = HOUSES.map((h) => ({ house: h.id, x: ROOM_X + h.id * ROOM_GAP, z: 0, ...T[h.id] }));

/** Quillon's Library is the ninth room: a round reading room under the dome, where Hobb Quillon plays Liar's Dice. */
export const LIBRARY = 8;
export const LIB_ROOM: Room = {
  house: LIBRARY, x: ROOM_X + LIBRARY * ROOM_GAP, z: 0, w: 32, d: 32, h: 24, hall: 'library', game: 'dice', gameName: 'Liar’s Dice',
  pitch: 'Five dice each under the cup. Bid on what’s under both, or call the bluff.', wall: '#8a7a66', floor: 'flags', beam: '#3a2618', fire: '#ffc07a',
  station: [0, 0], folk: [],
};
/** The tenth: the hall of the Ashen Throne in Emberfall, a long stone nave with the empty throne at its far end.
 * No game is played here (game is unused); you come to look at what every house is fighting for. */
export const THRONE_ROOM = 9;
export const THRONE_HALL: Room = {
  house: THRONE_ROOM, x: ROOM_X + THRONE_ROOM * ROOM_GAP, z: 0, w: 52, d: 100, h: 36, hall: 'throne', game: 'dice', gameName: '',
  pitch: 'The empty seat every house in Vael is fighting for.', wall: '#8a8378', floor: 'flags', beam: '#2e2622', fire: '#ffb066',
  station: [0, 0], folk: [],
};
/** The eleventh to thirteenth: the tavern, the smithy and the shop. Every town has one of each (shops.ts); they share
 * these three rooms, and the keeper and the sign change with the town you walked in from. */
export const TAVERN = 10, SMITHY = 11, SHOP = 12;
const small = (i: number, w: number, d: number, h: number, hall: Hall, wall: string, floor: Room['floor'], beam: string, fire: string): Room =>
  ({ house: i, x: ROOM_X + i * ROOM_GAP, z: 0, w, d, h, hall, game: 'dice', gameName: '', pitch: '', wall, floor, beam, fire, station: [0, 0], folk: [] });
export const TAVERN_ROOM = small(TAVERN, 24, 26, 7.2, 'tavern', '#cdbb9a', 'planks', '#3a2618', '#ffa24e');
export const SMITHY_ROOM = small(SMITHY, 20, 22, 9, 'smithy', '#7a6e62', 'earth', '#2e241c', '#ff7a2a');
export const SHOP_ROOM = small(SHOP, 18, 20, 7, 'shop', '#d4c4a4', 'planks', '#4a3220', '#ffc07a');
export const isShopRoom = (i: number) => i >= TAVERN && i <= SHOP;
/** The light and air of a hall, so no two feel alike: cold and blue under the ice, green and close in the marsh,
 * red and black at the forge. Read by the sky fill, the haze and the sun (Realm.tsx, Sun.tsx) and by the hall's fires,
 * windows and shafts (Hall.tsx). */
export interface Mood {
  /** The air: its colour, and how near it starts and how far it ends (world units). */
  fog: string; near: number; far: number;
  /** What fills the shadows: light from above, light off the floor, and how much of it. */
  sky: string; ground: string; fill: number;
  /** The fires and candles, against their usual strength. */
  fires: number;
  /** The sun that comes through the windows: its colour and strength (3.3 is the sun outdoors). */
  sun: string; sunPower: number;
  /** The daylight seen in the windows, and the shafts that fall from them. */
  day: string; shaft: string;
}
export const MOODS: Record<Hall, Mood> = {
  // Greywater: sea light. Grey-blue air, cool windows, and the lamps the only warm thing in it.
  harbour: { fog: '#18222a', near: 40, far: 230, sky: '#8fb0c8', ground: '#1e2a32', fill: 0.46, fires: 0.45, sun: '#dbe8f2', sunPower: 2.7, day: '#d4e6f2', shaft: '#d6e6f0' },
  // The feast hall: gold. The one hall that keeps the old warm look, a little richer.
  feast: { fog: '#1d140c', near: 45, far: 240, sky: '#8f7656', ground: '#2c1d10', fill: 0.16, fires: 1.1, sun: '#ffd29a', sunPower: 3.3, day: '#fff5e0', shaft: '#ffd9a0' },
  // The cellar: wine-dark, lit in small pools of candle.
  cellar: { fog: '#150c12', near: 26, far: 170, sky: '#5c4452', ground: '#1a0d12', fill: 0.1, fires: 0.85, sun: '#f0b878', sunPower: 2.0, day: '#e8c8a0', shaft: '#f2c890' },
  // The marsh hall: green and close, the air thick.
  marsh: { fog: '#121c10', near: 24, far: 165, sky: '#7a9a62', ground: '#18240f', fill: 0.26, fires: 0.75, sun: '#d2e6a2', sunPower: 2.3, day: '#cfe2ac', shaft: '#d4e8a8' },
  // Pinewatch: a long timber range, amber on the boards and the green of the wood in the shadows.
  lodge: { fog: '#16160c', near: 60, far: 300, sky: '#8c9064', ground: '#2a2412', fill: 0.22, fires: 1, sun: '#ffdca0', sunPower: 3.3, day: '#eee6bc', shaft: '#ffe2a8' },
  // The forge: red on black. The fires do nearly all the work.
  forge: { fog: '#1a0a05', near: 34, far: 190, sky: '#6e3a20', ground: '#2c0e05', fill: 0.1, fires: 1.25, sun: '#ffac6a', sunPower: 1.8, day: '#e8b48c', shaft: '#ffaa68' },
  // High Marrow: cold. Blue light off the ice and the snow outside, the fires small against it.
  ice: { fog: '#16222e', near: 60, far: 300, sky: '#a9c9ea', ground: '#3d5068', fill: 0.44, fires: 0.4, sun: '#d8eaff', sunPower: 3.0, day: '#d6ebff', shaft: '#dcefff' },
  // The aerie: high, bright and windy, open to the sky.
  aerie: { fog: '#1a2028', near: 70, far: 320, sky: '#a9c6e6', ground: '#3a3830', fill: 0.52, fires: 0.5, sun: '#ffe8c4', sunPower: 3.6, day: '#e2effc', shaft: '#fff0d2' },
  // The Library: dusk under the dome, violet in the corners, gold on the pages.
  library: { fog: '#150f18', near: 45, far: 240, sky: '#7c6c8e', ground: '#20161e', fill: 0.14, fires: 1, sun: '#ffd8a8', sunPower: 3.0, day: '#fff5e0', shaft: '#ffd9a0' },
  // The throne hall: ash. Cold grey stone and one warm light on the empty seat.
  throne: { fog: '#121214', near: 50, far: 260, sky: '#888a94', ground: '#1c1a1a', fill: 0.15, fires: 0.9, sun: '#ffe2c0', sunPower: 3.1, day: '#eef0f4', shaft: '#f4e2c4' },
  // The tavern: low and amber, smoke under the beams, the hearth and the lamps doing the work.
  tavern: { fog: '#1c120a', near: 22, far: 120, sky: '#8a6a48', ground: '#2a1a0e', fill: 0.2, fires: 1, sun: '#ffd09a', sunPower: 2.2, day: '#f3e2c0', shaft: '#ffd9a0' },
  // The smithy: dark, with the forge glowing red at the back.
  smithy: { fog: '#160a05', near: 20, far: 110, sky: '#5e3a26', ground: '#26100a', fill: 0.12, fires: 1.2, sun: '#ffb47a', sunPower: 1.6, day: '#e8c09a', shaft: '#ffb070' },
  // The shop: the brightest of the three, daylight on the shelves.
  shop: { fog: '#1e1810', near: 26, far: 130, sky: '#a89474', ground: '#2e2416', fill: 0.32, fires: 0.8, sun: '#ffe2b8', sunPower: 2.6, day: '#f6ecd6', shaft: '#ffe6c0' },
};

/** Who a room belongs to, for its name and colours: a house, the Library or the throne hall. */
export const LIB_HOUSE = { id: LIBRARY, name: 'the Library', colors: ['#5b3f6e', '#d6b26e'] as [string, string], coin: 'gold', seat: 'Emberfall' };
/** Where the throne stands in its hall (room frame): its scale, its dais centre, the front of its stair (the model's
 * stair reaches 9.8 m in front of the dais centre; Throne.tsx THRONE_SIZE). */
export const THRONE_SEAT = { scale: 1.2, z: -100 / 2 + 17, stair: -100 / 2 + 17 + 9.8 * 1.2 };
export const THRONE_HOUSE = { id: THRONE_ROOM, name: 'the Ashen Throne', colors: ['#6a0f17', '#d4a849'] as [string, string], coin: 'gold', seat: 'Emberfall' };
export const hallHouse = (i: number) => (i === LIBRARY ? LIB_HOUSE : i === THRONE_ROOM ? THRONE_HOUSE : HOUSES[i] ?? THRONE_HOUSE);
const SMALL = [TAVERN_ROOM, SMITHY_ROOM, SHOP_ROOM];
export const roomOf = (i: number) => (i === LIBRARY ? LIB_ROOM : i === THRONE_ROOM ? THRONE_HALL : isShopRoom(i) ? SMALL[i - TAVERN] : ROOMS[i]);
export const ALL_ROOMS = [...ROOMS, LIB_ROOM, THRONE_HALL, ...SMALL];
export const moodOf = (i: number) => MOODS[roomOf(i).hall];

/** The throne hall's great door in Emberfall, in the middle of its south front (the hall stands at the capital's
 * x + 35, z - 40 and is 23 deep). */
export function throneDoor() {
  const x = CAPITAL.pos[0] + 35, z = CAPITAL.pos[1] - 40 + 11.5;
  return { x, z, face: 0, out: [x, z + 4] as [number, number] };
}

/** The Library's door, on the drum between two of the sixteen columns, facing south toward the Mint. */
export function libDoor() {
  const [lx, lz] = LANDMARKS[5].pos, a = Math.PI / 2 + Math.PI / 16;
  const dx = Math.cos(a), dz = Math.sin(a);
  return { x: lx + dx * 9.1, z: lz + dz * 9.1, face: Math.atan2(dx, dz), y: ground(lx, lz) - 0.4 + 1.4, out: [lx + dx * 13, lz + dz * 13] as [number, number] };
}

/** The hall you're in, if any. */
export const roomAt = (x: number) => (indoors(x) ? roomOf(Math.round((x - ROOM_X) / ROOM_GAP)) : undefined);
/** A point in a room's own frame, in world units. */
export const inRoom = (r: Room, lx: number, lz: number): [number, number] => [r.x + lx, r.z + lz];

/** The keep's front door outside: on the face that looks toward the capital. */
export function doorOf(h: House): { x: number; z: number; face: number } {
  const [cx, cz] = h.pos, d = Math.hypot(cx, cz) || 1;
  return { x: cx - (cx / d) * 16.5, z: cz - (cz / d) * 16.5, face: Math.atan2(-cx, -cz) };
}

/** The black fade between outside and in. The HUD draws it; `at` is when it started. */
export const fade = { at: -1e9, dur: 900 };

/** Which town's tavern, smithy or shop you went into (shops.ts sets it, so this file needn't import that one). */
export const smallDoor: { at?: { face: number; out: [number, number] } } = {};

/** Walk through a keep's door. */
export function enterRoom(h: number) {
  const r = roomOf(h);
  fade.at = performance.now();
  setTimeout(() => {
    play.inside = h;
    play.driving = false;
    me.x = r.x; me.z = r.z + r.d / 2 - (h === LIBRARY ? 4.5 : isShopRoom(h) ? 4.2 : 11); me.yaw = Math.PI; me.speed = 0;
    me.camYaw = 0; me.camPitch = 0.18; me.cut = true;
    emitPlay();
  }, fade.dur / 2);
}
/** Walk out of the hall door: on the green before the keep, facing the capital. */
export function leaveRoom() {
  const h = play.inside;
  if (h < 0) return;
  const sd = isShopRoom(h) ? smallDoor.at : undefined;
  if (isShopRoom(h) && !sd) return;
  const d = sd ? { x: sd.out[0], z: sd.out[1], face: sd.face } : h === LIBRARY ? libDoor() : h === THRONE_ROOM ? throneDoor() : doorOf(HOUSES[h]);
  fade.at = performance.now();
  setTimeout(() => {
    play.inside = -1;
    const out = sd ? 0.5 : h === LIBRARY ? 6 : h === THRONE_ROOM ? 7 : 5;
    me.x = d.x + Math.sin(d.face) * out; me.z = d.z + Math.cos(d.face) * out; me.yaw = d.face; me.speed = 0;
    me.camYaw = d.face + Math.PI; me.camPitch = 0.22; me.cut = true;
    emitPlay();
  }, fade.dur / 2);
}

if (import.meta.env.DEV) Object.assign(window, { __rooms: { enterRoom, leaveRoom, ROOMS, LIB_ROOM, THRONE_HALL } });
