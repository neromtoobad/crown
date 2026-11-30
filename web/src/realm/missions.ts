// Story mode. The old king of Vael is dead and the Ashen Throne stands empty; by the old law it goes to whoever beats
// the lord of every house at their own game. Learn the reins with Sten Harrow at the gate, then ride the road from house
// to house around the realm. Each chapter starts by itself when the last one ends; the objective shows at the bottom and
// the radar shows the way. The Hippodrome, the Library and the Mint are open any time, outside the story.
import './bridges.ts'; // sets the Lorimer Bridge's position before the Wardens are placed
import { BRIDGES } from './bridges.ts';
import { HIPPODROME, HOUSES, LANDMARKS, ROADS, roadCurve, yardOf } from './layout.ts';
import { flags, note, pay } from './ledger.ts';
import { onChain } from '../chain/evm.ts';
import { ROOM_PLACES, STABLES, gate } from './places.ts';
import { emitPlay, me, play, hush } from './play.ts';
import { fanfare, stamp } from './sound.ts';
import { THRONE_ROOM, doorOf, roomOf, throneDoor } from './rooms.ts';
import { flagsGame } from '../games/host.ts';

export interface Line { who: string; text: string }
export interface Step {
  /** The objective, with **keywords** drawn in the marker's colour. */
  text: () => string;
  /** Where the radar and the GPS line point. */
  target?: () => [number, number] | undefined;
  /** Reach the target (within r) to complete this step, or… */
  r?: number;
  /** …make this true. */
  check?: (s: Run) => boolean;
  /** Drive through these in order, against the clock. */
  gates?: () => [number, number][];
  limit?: (s: Run) => number;
  /** Return a reason to fail the mission. */
  fail?: (s: Run) => string | undefined;
  /** Said when the step begins. */
  lines?: () => Line[];
}
export interface Mission {
  id: string; title: string; giver: Giver;
  /** Can it be started yet? (Default: always.) */
  needs?: () => boolean;
  /** The seal it earns, if it is a Warden's trial. */
  seal?: string;
  /** One line for the Seal Book: what the trial asks. */
  brief: () => string;
  intro: () => Line[]; steps: Step[]; outro: () => Line[];
  reward: { near: number; renown: number; title?: string };
  /** The house whose lord you beat in this chapter. */
  house?: number;
  /** Starts by itself when it's next on the road (no marker to walk into). */
  auto?: boolean;
}
export interface Giver {
  id: string; name: string; letter: string; body: string; at: [number, number]; face: number;
  /** Their office in Vael ("Warden of the Gate"). */
  title?: string;
  /** Who they are in our world: shown in the Seal Book. */
  real?: string;
  /** A tint over the body's clothes, so two Wardens who share a figure don't look alike. */
  tint?: string;
}
/** The mission in progress. */
export interface Run { id: string; step: number; t0: number; stepT0: number; gate: number; limit?: number }

const seat = () => play.seat!;
const mine = () => HOUSES[seat().house];
const [mx, mz] = LANDMARKS[4].pos;
const MINT_RY = 0.2;
const doorAt = (h: number) => { const d = doorOf(HOUSES[h]); return [d.x + Math.sin(d.face) * 3, d.z + Math.cos(d.face) * 3] as [number, number]; };
const sinceStep = (f: { t: number } | undefined, s: Run) => !!f && f.t >= s.stepT0;
const nth = (n: number) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th');

// Where the Lorimer Bridge meets the capital's bank: the keeper stands just off the deck on the dry end.
const bridgeFoot = (): [number, number] => {
  const b = BRIDGES.find((x) => Math.hypot(x.a.x - x.b.x, x.a.y - x.b.y) > 0 && Math.abs((x.a.x + x.b.x) / 2 - LANDMARKS[1].pos[0]) < 1 && Math.abs((x.a.y + x.b.y) / 2 - LANDMARKS[1].pos[1]) < 1);
  if (!b) return [LANDMARKS[1].pos[0] + 30, LANDMARKS[1].pos[1]];
  const e = Math.hypot(b.a.x, b.a.y) < Math.hypot(b.b.x, b.b.y) ? b.a : b.b, o = e === b.a ? b.b : b.a;
  const dx = e.x - o.x, dz = e.y - o.y, l = Math.hypot(dx, dz) || 1;
  return [e.x + (dx / l) * 9 - (dz / l) * 9, e.y + (dz / l) * 9 + (dx / l) * 9];
};
const BRIDGE = bridgeFoot();
const [lhx, lhz] = LANDMARKS[3].pos;
const [libx, libz] = LANDMARKS[5].pos;
/** Hobb waits at the foot of the Library steps, off to one side of the door. */
const QA = Math.PI / 2 + 0.6;

/** The Seven Wardens, and the two who help along the way. */
export const GIVERS: Giver[] = [
  { id: 'harrow', name: 'Sten Harrow', title: 'Warden of the Gate', real: '', letter: 'S', body: 'soldier', tint: '#6f7f99', at: [47, 80], face: 0.52 + Math.PI },
  { id: 'aldous', name: 'Corwin Aldous', title: 'Master of the Mint', real: '', letter: 'C', body: 'peasant-m', tint: '#c9a24a', at: [mx + Math.sin(MINT_RY) * 27 + Math.cos(MINT_RY) * 7, mz + Math.cos(MINT_RY) * 27 - Math.sin(MINT_RY) * 7], face: MINT_RY + Math.PI },
  { id: 'lorimer', name: 'Edric Lorimer', title: 'Keeper of the Bridge', real: '', letter: 'E', body: 'peasant-m', tint: '#5d7a6a', at: BRIDGE, face: Math.atan2(-BRIDGE[0], -BRIDGE[1]) },
  { id: 'garrow', name: 'Alaric Garrow', title: 'Keeper of the Lighthouse', real: '', letter: 'A', body: 'peasant-m', tint: '#3f6f8f', at: [lhx - 14, lhz - 10], face: Math.atan2(-14, -10) + Math.PI },
  { id: 'quillon', name: 'Hobb Quillon', title: 'Keeper of the Library', real: '', letter: 'H', body: 'peasant-m', tint: '#6a4a7a', at: [libx + Math.cos(QA) * 18, libz + Math.sin(QA) * 18], face: Math.atan2(Math.cos(QA), Math.sin(QA)) },
  { id: 'marlowe', name: 'Merrik Marlowe', title: 'Master of the Hippodrome', real: '', letter: 'M', body: 'soldier', tint: '#c06a2a', at: [STABLES[0] - 8, STABLES[1] - 4], face: 2.6 },
  { id: 'palomir', name: 'Idris Palomir', title: 'Warden of the Reach', real: '', letter: 'I', body: 'peasant-m', tint: '#2f9e75', at: [38, -12], face: Math.PI * 0.95 },
  { id: 'ysolde', name: 'Ysolde of the Rookery', letter: 'Y', body: 'peasant-f', at: [72, -31], face: 0 },
  { id: 'brannoc', name: 'Captain Brannoc', letter: 'B', body: 'soldier', at: [60, 86], face: 0.52 + Math.PI },
];
export const WARDENS = GIVERS.slice(0, 7);
const G = (id: string) => GIVERS.find((g) => g.id === id)!;
export const SEALS = ['Gate', 'Mint', 'Bridge', 'Lighthouse', 'Library', 'Hippodrome', 'Throne'];

// The Greywater road out of the south gate: the markers for learning the reins.
const greywater = () => {
  const c = roadCurve(ROADS.find((r) => r.from === 'capital' && r.to === 0)!);
  return [0.12, 0.2, 0.28, 0.36, 0.44].map((u) => { const p = c.getPointAt(u); return [p.x, p.z] as [number, number]; });
};

/** The lords of the eight houses: who waits in each hall, what they say when you walk in, and what they say when
 *  you beat them. */
export const LORDS: { name: string; hello: [string, string]; beaten: string }[] = [
  { name: 'Lady Ashveil', hello: ['So you’re the one riding for the throne. Greywater has buried better.', 'My ships come in by lantern. Repeat the signals and bring them home. Miss one and they hit the rocks.'], beaten: 'Every ship home, and not a hull scraped. Greywater will not stand in your way.' },
  { name: 'Lord Corrin', hello: ['Redfield feeds this realm, and we don’t bow to hungry strangers.', 'Five axes at the boar. Throw like you mean it.'], beaten: 'Ha! An arm like that could clear a field. Redfield yields.' },
  { name: 'Lord Velmont', hello: ['Welcome to the cellar. Everyone thinks they can follow the cups.', 'A gold ram under one goblet. Watch my hands. Nobody ever does.'], beaten: 'You watched. Hardly anyone watches. Vinehold drinks to you.' },
  { name: 'Lady Thorne', hello: ['Quiet. The asp hears everything in Mirefort.', 'Take gold from its basket. When it rises, freeze, or it strikes.'], beaten: 'You kept your nerve. The marsh lets you pass.' },
  { name: 'Lord Halloway', hello: ['Pinewatch saw you coming a day off. You ride loud.', 'Five arrows down the long range. Mind the wind; it never minds you.'], beaten: 'Patient hands. The owl bows to you, a little.' },
  { name: 'Lord Draven', hello: ['Stonedeep makes the swords every other house swings.', 'Strike while the steel glows. Make me a blade worth a lord.'], beaten: 'That will hold an edge. So will you. Stonedeep yields.' },
  { name: 'Queen Marrow', hello: ['High Marrow is cold, and so is its queen.', 'Slide your stones to the lynx mark, and sweep them home.'], beaten: 'Warm hands on cold ice. The mountain lets you down again.' },
  { name: 'Lord Sorrel', hello: ['From Gullcrest I can see every sail. I saw you coming.', 'Fly my hawk along the cliffs and snatch the gulls.'], beaten: 'The hawk came back to you. It doesn’t do that for many. Gullcrest yields.' },
];

/** The road: a loop around the realm from the Greywater road, skipping the house whose banner you ride under. */
const ORDER = [0, 3, 2, 1, 4, 6, 5, 7];
export const road = () => ORDER.filter((h) => h !== play.seat?.house);
export const beatenHouse = (h: number) => saved.done.includes(`house-${h}`);
/** The next house on your road, once you've learned the reins (undefined when every house has yielded). */
export const nextHouse = () => road().find((h) => !beatenHouse(h));
const learned = () => saved.done.includes('reins');

/** Whether a hall's doors are open to you: your own, every hall you've beaten, and the next one on the road. */
export function hallOpen(h: number) {
  if (h >= HOUSES.length || h === play.seat?.house || beatenHouse(h)) return true;
  return learned() && nextHouse() === h;
}
gate.open = hallOpen;
/** What the guard says at a barred door. */
export function barred(h: number): Line[] {
  const n = nextHouse();
  const why = !learned()
    ? 'Learn the reins with Sten Harrow at the gate of Emberfall first.'
    : n !== undefined ? `${LORDS[h].name} will see you when your road brings you here. For now it runs to ${HOUSES[n].seat}.` : '';
  return [{ who: `A guard of House ${HOUSES[h].name}`, text: `The hall is barred to you, stranger. ${why}` }];
}

const THRONE_AT = () => { const p = ROOM_PLACES.find((x) => x.id === 'throne-council')!; return [p.x, p.z] as [number, number]; };

/** One chapter for each house: ride there, go into the hall, hear its lord, beat them at the hall's game. */
function chapter(h: number): Mission {
  const x = HOUSES[h], lord = LORDS[h], room = roomOf(h);
  const giver: Giver = { id: `lord-${h}`, name: lord.name, letter: x.name[0], body: x.lord, at: yardOf(x), face: 0 };
  return {
    id: `house-${h}`, title: `${room.gameName} at ${x.seat}`, giver, house: h, auto: true,
    needs: () => learned() && nextHouse() === h,
    brief: () => `Beat ${lord.name} at ${room.gameName} in the hall of House ${x.name}.`,
    intro: () => {
      const done = road().filter(beatenHouse).length;
      return [{ who: 'The Chronicle', text: done === 0
        ? `The first road runs to ${x.seat}, in the ${x.land}. ${lord.name} of House ${x.name} waits in the hall.`
        : `${done} ${done === 1 ? 'house has' : 'houses have'} yielded. The road runs on to ${x.seat}, in the ${x.land}, where ${lord.name} of House ${x.name} waits.` }];
    },
    steps: [
      { text: () => `Ride to **${x.seat}** and go into the **hall of House ${x.name}**`, target: () => doorAt(h), check: () => play.inside === h },
      { text: () => `Beat **${lord.name}** at **${room.gameName}**`, target: () => (play.inside === h ? undefined : doorAt(h)),
        check: (s) => { const g = flagsGame.last; return !!g && g.t >= s.stepT0 && g.won && g.house === h; },
        lines: () => lord.hello.map((text) => ({ who: lord.name, text })) },
    ],
    outro: () => [{ who: lord.name, text: lord.beaten }],
    reward: { near: 5, renown: 1 },
  };
}

export const MISSIONS: Mission[] = [
  {
    id: 'reins', title: 'The Reins', giver: G('harrow'),
    brief: () => 'Learn the reins: drive the markers down the Greywater road against the clock.',
    intro: () => [
      { who: 'Sten Harrow', text: 'Another hopeful at my gate. Good. The realm needs one.' },
      { who: 'Sten Harrow', text: 'The king is dead and the Ashen Throne is empty. By the old law, whoever beats every lord of Vael at their own game sits it.' },
      { who: 'Sten Harrow', text: 'But the houses are far apart, and a lord who can’t drive never reaches them. Whistle for your chariot with C, climb up with E, and take the Greywater markers in under a minute and a half.' },
    ],
    steps: [
      { text: () => 'Get in your **chariot** (C calls it, E climbs up)', target: () => [me.car.x, me.car.z], check: () => play.driving },
      { text: () => 'Drive through the **markers** on the Greywater road', gates: greywater, limit: () => 90, target: () => greywater()[0] },
    ],
    outro: () => {
      const first = road()[0];
      return [
        { who: 'Sten Harrow', text: 'You drive like someone who means to arrive.' },
        { who: 'Sten Harrow', text: `Your road starts at ${HOUSES[first].seat}. ${LORDS[first].name} keeps the first hall. Press J any time to see the whole road.` },
      ];
    },
    reward: { near: 3, renown: 1 },
  },
  ...ORDER.map(chapter),
  {
    id: 'crown', title: 'The Ashen Throne', giver: G('palomir'), auto: true,
    needs: () => learned() && nextHouse() === undefined,
    brief: () => 'Every house has yielded. Finish in the top three at the Hippodrome, then take the Ashen Throne in Emberfall.',
    intro: () => [
      { who: 'The Chronicle', text: 'Every house of Vael has yielded. One road is left.' },
      { who: 'Idris Palomir', text: 'The lords have spoken for you. Now the crowd must. Take a podium at the Hippodrome, then come and sit the throne.' },
    ],
    steps: [
      { text: () => 'Finish in the **top three** of a race at the **Hippodrome** (drive from the stables)', target: () => STABLES,
        check: (s) => sinceStep(flags.race, s) && flags.race!.place <= 3 },
      { text: () => (play.inside === THRONE_ROOM ? 'Walk up to the **Ashen Throne**' : 'Ride to **Emberfall** and enter the **hall of the Ashen Throne**'),
        target: () => (play.inside === THRONE_ROOM ? THRONE_AT() : throneDoor().out),
        check: () => play.inside === THRONE_ROOM && Math.hypot(me.x - THRONE_AT()[0], me.z - THRONE_AT()[1]) < 5,
        lines: () => [{ who: 'Merrik Marlowe', text: `${nth(flags.race?.place ?? 3)}! They were chanting a name up there. Go on, the hall of the throne is open.` }] },
    ],
    outro: () => [
      { who: 'Idris Palomir', text: `By the old law of Vael, the Ashen Throne is yours, ${play.seat?.name ?? 'stranger'}.` },
      { who: 'The Chronicle', text: `A stranger under the banner of House ${mine().name} rode in through the Harrow Gate with nothing, beat every lord of the realm at their own game, and left with the crown.` },
    ],
    reward: { near: 25, renown: 5, title: 'Keeper of the Ashen Throne' },
  },
];

/** The opening, the first time you take a seat. */
export const PROLOGUE: Line[] = [
  { who: 'The Chronicle', text: 'The old king of Vael is dead, and the Ashen Throne stands empty.' },
  { who: 'The Chronicle', text: 'Eight great houses hold the land around it. Each lord keeps a hall, and each hall has its own game.' },
  { who: 'The Chronicle', text: 'By the old law, whoever beats every lord at their own game takes the throne.' },
  { who: 'The Chronicle', text: 'You are new here: a name, a banner and a borrowed chariot. Sten Harrow is waiting at the gate. Follow the light.' },
];

/** The two scribes in the Library, Claude and Codex, who keep the Road Book and will tell you what to do next. */
export function scribes(): Line[] {
  const plain = (t: string) => t.replace(/\*\*/g, '');
  const n = road().filter(beatenHouse).length, h = nextHint();
  const tips = [
    'Every lord plays their own game. Lose a round and you can try again as often as you like.',
    'The Hippodrome is open whatever the story: drive a chariot, or bet on a race from the stands.',
    'The bright beam over the land is where the story wants you. The radar points the same way.',
    'At the Hippodrome the inside lane is shortest. Crack the whip on the straights, not in the turns.',
  ];
  return [
    { who: 'Claude, a scribe', text: n ? `${n} of ${road().length} houses have yielded to you. ${plain(h.text)}.` : `No house has yielded yet. ${plain(h.text)}.` },
    { who: 'Codex, a scribe', text: tips[(n + Math.floor(Date.now() / 60000)) % tips.length] },
    { who: 'Claude, a scribe', text: 'Press J whenever you like. The Road Book has every house on it.' },
  ];
}

/** What to do next, in a sentence: for the objective line when no chapter is running, and for the Scribes. */
export function nextHint(): { text: string; target?: [number, number] } {
  if (!learned()) return { text: 'Meet **Sten Harrow** at the gate of Emberfall to learn the reins', target: G('harrow').at };
  const h = nextHouse();
  if (h !== undefined) return { text: `Ride to **${HOUSES[h].seat}** and beat **${LORDS[h].name}** at **${roomOf(h).gameName}**`, target: doorAt(h) };
  if (!saved.done.includes('crown')) return { text: 'Take a podium at the **Hippodrome**, then the **Ashen Throne** in Emberfall', target: STABLES };
  return { text: 'The throne is yours. Replay any hall, or race and bet at the **Hippodrome**' };
}

// ---- The story's state, saved in this browser ----
const KEY = 'crown.story';
interface Saved { done: string[]; renown: number; titles: string[]; seals: string[]; prologue?: boolean }
const saved: Saved = (() => { try { return { done: [], renown: 0, titles: [], seals: [], ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { done: [], renown: 0, titles: [], seals: [] }; } })();
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private window */ } };

export const story = {
  saved,
  run: undefined as Run | undefined,
  /** Lines being spoken now (the letterbox is down while they are). */
  talk: undefined as { lines: Line[]; i: number; t: number; then?: () => void } | undefined,
  /** The big card: MISSION PASSED / MISSION FAILED. */
  card: undefined as { kind: 'passed' | 'failed'; title: string; sub: string; t: number } | undefined,
};
if (import.meta.env.DEV) Object.assign(window, { __story: story });

export const missionOf = (id: string) => MISSIONS.find((m) => m.id === id)!;
/** Missions you can start now, by giver. */
export function available() {
  return MISSIONS.filter((m) => !saved.done.includes(m.id) && (!m.needs || m.needs()));
}
/** The ones you start by walking into a giver's marker (the house chapters start by themselves). */
export const walkIns = () => available().filter((m) => !m.auto);
export function current() { return story.run ? { mission: missionOf(story.run.id), step: missionOf(story.run.id).steps[story.run.step] } : undefined; }

export function say(lines: Line[], then?: () => void) {
  // A hall game owns the screen and the keys: what's said waits until you leave the table, or the key you press to
  // read it would go to the game's card instead (and start a paid round).
  if (play.game) { const id = setInterval(() => { if (!play.game) { clearInterval(id); say(lines, then); } }, 250); return; }
  story.talk = { lines, i: 0, t: performance.now(), then };
  play.panel = undefined; // a cutscene takes the screen: close the counter or table you were at
  document.exitPointerLock?.();
  emitPlay();
}
/** Skip to the end of what's being said (its last step still runs). */
export function skipTalk() {
  const t = story.talk;
  if (!t) return;
  t.i = t.lines.length - 1;
  nextLine();
}
/** Next line (E, Space or a click); the last one closes the talk. */
export function nextLine() {
  const t = story.talk;
  if (!t) return;
  if (t.i < t.lines.length - 1) { t.i++; t.t = performance.now(); emitPlay(); return; }
  story.talk = undefined;
  // Lines also move on by themselves, so a press meant for the last one can come just after it closed.
  hush(900);
  emitPlay();
  t.then?.();
}

export function start(m: Mission) {
  if (story.run || story.talk) return;
  say(m.intro(), () => {
    const now = Date.now();
    story.run = { id: m.id, step: 0, t0: now, stepT0: now, gate: 0 };
    beginStep();
  });
}
function beginStep() {
  const s = current()?.step;
  if (!s) return;
  story.run!.stepT0 = Date.now(); story.run!.gate = 0; story.run!.limit = s.limit?.(story.run!);
  const l = s.lines?.();
  if (l) say(l);
  emitPlay();
}
function advanceStep() {
  const r = story.run!;
  const m = missionOf(r.id);
  if (r.step + 1 < m.steps.length) { r.step++; beginStep(); return; }
  story.run = undefined;
  say(m.outro(), () => pass(m));
}
function pass(m: Mission) {
  saved.done.push(m.id);
  // Wax on parchment, then the horns.
  stamp(); setTimeout(() => fanfare(m.house !== undefined || m.id === 'crown'), 350);
  saved.renown += m.reward.renown;
  if (m.reward.title) saved.titles.push(m.reward.title);
  persist();
  // The story is kept in this browser. On the practice purse a chapter pays practice $CROWN; on chain the halls, races
  // and bets you played along the way were the real transactions.
  const live = onChain();
  if (!live) pay(m.reward.near * 10, `Chapter done: ${m.title}`);
  const n = road().filter(beatenHouse).length;
  story.card = {
    kind: 'passed',
    title: m.house !== undefined ? `House ${HOUSES[m.house].name} yields` : m.id === 'crown' ? 'The throne is yours' : 'Chapter done',
    sub: [m.title, m.house !== undefined ? `${n} of ${road().length} houses` : '', live ? '' : `+${m.reward.near * 10} practice $CROWN`, m.reward.title ?? ''].filter(Boolean).join(' · '),
    t: performance.now(),
  };
  emitPlay();
}
export function fail(reason: string) {
  const m = current()?.mission;
  story.run = undefined;
  story.card = { kind: 'failed', title: 'Mission failed', sub: reason, t: performance.now() };
  if (m) note(`Mission failed: ${m.title}. ${reason}`);
  emitPlay();
}
/** Give up the mission in progress (from the HUD). */
export function abandon() { if (story.run) fail('You walked away from it.'); }

/** Seconds left on the step's clock, if it has one. */
export function timeLeft() {
  const c = current();
  if (!c || story.run?.limit === undefined) return undefined;
  return story.run.limit - (Date.now() - story.run.stepT0) / 1000;
}

/** Where the radar points: the step's target, the next gate, or (with no mission) the nearest giver with work. */
export function target(): [number, number] | undefined {
  const c = current();
  if (!c || !story.run) return play.inside < 0 ? nextHint().target : undefined;
  if (c.step.gates) return c.step.gates()[story.run.gate];
  return c.step.target?.();
}

/** Called every frame by the scene. */
export function tickStory() {
  if (play.mode !== 'play' || !play.seat || story.talk) return;
  if (!saved.prologue) { saved.prologue = true; persist(); say(PROLOGUE); return; }
  const c = current();
  if (!c) {
    if (play.racing || play.panel || play.game) return;
    // The next chapter on the road starts by itself, once the last one's card has gone.
    const auto = available().find((m) => m.auto);
    if (auto) { if (!story.card) start(auto); return; }
    // Walk into a giver's marker to start their mission.
    for (const m of walkIns()) {
      const [gx, gz] = m.giver.at;
      if (Math.hypot(me.x - gx, me.z - gz) < 2.6 && !play.driving) { start(m); return; }
    }
    return;
  }
  const r = story.run!, s = c.step;
  const why = s.fail?.(r);
  if (why) { fail(why); return; }
  const left = timeLeft();
  if (left !== undefined && left <= 0) { fail('Out of time.'); return; }
  if (s.gates) {
    const g = s.gates();
    const [x, z] = g[r.gate];
    if (Math.hypot(me.x - x, me.z - z) < 11) { r.gate++; emitPlay(); if (r.gate >= g.length) advanceStep(); }
    return;
  }
  if (s.check?.(r)) { advanceStep(); return; }
  if (s.r !== undefined && s.target) { const t = s.target(); if (t && Math.hypot(me.x - t[0], me.z - t[1]) < s.r) advanceStep(); }
}

export const HIPPO = HIPPODROME.pos;
if (import.meta.env.DEV) Object.assign(window, { __missions: { saved, MISSIONS, available, start, nextHint } });
