// Jobs on the street. In every town someone by the well has work going, with a gold "!" over their head and on the
// radar: walk up and press E. Four kinds, and each giver offers the next kind once you've done one:
//   deliver  their cart to another town before the bell (lent to you: no crime, nobody runs for the guards);
//   race     Rook, a rider for hire, from this town to the next by road, first one there;
//   message  a letter to the giver in another town, against the clock;
//   thief    a cutpurse runs off with their purse: catch him (on foot, or ride him down) and bring it back.
// Paid in practice $CROWN, more for the longer roads. Jobs run alongside the story: while one is on, it has the
// objective line, the radar and the beam, and the story's chapter waits underneath.
import { CAPITAL, HOUSES, ROADS, routeBetween } from './layout.ts';
import { marketLayout } from './Market.tsx';
import { free, moveBody, nearestFree } from './collide.ts';
import { emitPlay, me, play, type Prompt } from './play.ts';
import { note, pay } from './ledger.ts';
import { aside, say, story } from './missions.ts';
import { lend, ride } from './ride.ts';
import { bark, panOf, type Speaker } from './barks.ts';
import { voice } from './sound.ts';
import { knockDown } from './People.tsx';
import type * as THREE from 'three';

export type JobKind = 'deliver' | 'race' | 'message' | 'thief';
const KINDS: JobKind[] = ['deliver', 'race', 'message', 'thief'];
/** What the marker's nameplate says each giver has going. */
export const OFFER: Record<JobKind, string> = { deliver: 'A cart to deliver', race: 'A race to the next town', message: 'A letter to carry', thief: 'Keep an eye on my purse' };

export interface JobGiver {
  /** Town: -1 the capital, else the house. */
  town: number; name: string; role: string; body: 'peasant-m' | 'peasant-f';
  x: number; z: number; face: number;
  next: JobKind; rest: number;
}
/** Who has work, by town (the capital first, then the eight houses in order). */
const PEOPLE: { name: string; role: string; body: JobGiver['body'] }[] = [
  { name: 'Wynn', role: 'a carter', body: 'peasant-m' },
  { name: 'Alys', role: 'a fishwife', body: 'peasant-f' },
  { name: 'Hob', role: 'a farmer', body: 'peasant-m' },
  { name: 'Mabel', role: 'a vintner', body: 'peasant-f' },
  { name: 'Osric', role: 'a ferryman', body: 'peasant-m' },
  { name: 'Joan', role: 'a woodcutter', body: 'peasant-f' },
  { name: 'Geoff', role: 'a smith’s lad', body: 'peasant-m' },
  { name: 'Sabine', role: 'a shepherdess', body: 'peasant-f' },
  { name: 'Roger', role: 'a harbour hand', body: 'peasant-m' },
];
export const townName = (t: number) => (t < 0 ? CAPITAL.name : HOUSES[t].seat);
const key = (t: number) => (t < 0 ? 'capital' as const : t);
const who = (g: JobGiver) => `${g.name}, ${g.role}`;
const speaker = (g: JobGiver): Speaker => (g.body === 'peasant-f' ? 'woman' : 'man');

interface Thief { x: number; z: number; yaw: number; swerve: number; nextSwerve: number; at: number }
export interface Job {
  kind: JobKind; giver: JobGiver; to: number; title: string; pay: number;
  phase: 'board' | 'go' | 'ready' | 'count' | 'chase' | 'return';
  /** When the job and the phase began (seconds, performance clock), and the deadline if there is one. */
  t0: number; phaseAt: number; until?: number;
  cart?: number; racer?: number; finish?: [number, number]; said?: number;
  thief?: Thief;
}
export const jobs = { givers: [] as JobGiver[], run: undefined as Job | undefined, done: 0 };
/** The thief's figure (Jobs.tsx), for the chase and for knocking him down. */
export const thiefBody: { obj?: THREE.Object3D } = {};
if (import.meta.env.DEV) Object.assign(window, { __jobs: jobs, __lend: lend });

const clock = () => performance.now() / 1000;
const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

// ---- where the givers stand: a few strides from each town's well, on clear ground, facing it
const TOWNS = [{ id: -1, cx: CAPITAL.pos[0] + 20, cz: CAPITAL.pos[1] + 10, size: 240 }, ...HOUSES.map((h) => ({ id: h.id, cx: h.pos[0], cz: h.pos[1] + 4, size: 180 }))];
export function placeGivers() {
  if (jobs.givers.length) return true;
  const mk = marketLayout();
  if (!mk) return false;
  const wells = mk.P.well ?? [];
  TOWNS.forEach((t, i) => {
    const inTown = wells.filter((w) => Math.abs(w.x - t.cx) < t.size / 2 && Math.abs(w.z - t.cz) < t.size / 2);
    const w = inTown.sort((a, b) => dist(a.x, a.z, t.cx, t.cz) - dist(b.x, b.z, t.cx, t.cz))[0] ?? { x: t.cx, z: t.cz };
    // West of the well first: the capital's gossip ring stands to its east.
    let at: [number, number] | undefined;
    for (const r of [8, 10, 12]) for (let k = 0; k < 12 && !at; k++) {
      const a = -Math.PI / 2 + k * (Math.PI / 6), x = w.x + Math.sin(a) * r, z = w.z + Math.cos(a) * r;
      if (free(x, z, 1.8)) at = [x, z];
    }
    if (!at) { const [nx, nz] = nearestFree(w.x + 8, w.z, 1.2); at = [nx, nz]; }
    const p = PEOPLE[i], [ax, az] = at;
    jobs.givers.push({ town: t.id, ...p, x: ax, z: az, face: Math.atan2(w.x - ax, w.z - az), next: KINDS[i % 4], rest: 0 });
  });
  return true;
}
/** Has work going right now. */
export const offering = (g: JobGiver) => !jobs.run && clock() >= g.rest;

// ---- talking to them
function nearGiver(x: number, z: number) {
  return jobs.givers.find((g) => offering(g) && dist(x, z, g.x, g.z) < 3.4);
}
export function jobPrompt(x: number, z: number): Prompt | undefined {
  if (jobs.run || play.driving || play.inside >= 0 || play.racing || story.talk) return undefined;
  const g = nearGiver(x, z);
  return g && { id: 'job', verb: 'Ask', what: `${g.name} about work` };
}
/** A line from someone in the street (a quiet subtitle, not a cutscene). */
function shout(name: string, kind: Speaker, text: string, x: number, z: number) {
  bark.text = text; bark.who = name; bark.at = clock();
  voice(kind, text.length, panOf(x, z), true);
}

/** Road length between two towns (cached). */
const lens = new Map<string, number>();
function roadLen(a: number, b: number) {
  const k = `${a}>${b}`;
  if (!lens.has(k)) lens.set(k, routeBetween(key(a), key(b))?.getLength() ?? dist(...townXZ(a), ...townXZ(b)));
  return lens.get(k)!;
}
const townXZ = (t: number): [number, number] => (t < 0 ? CAPITAL.pos : HOUSES[t].pos);
const giverOf = (t: number) => jobs.givers.find((g) => g.town === t)!;
/** Somewhere to send you: one of the three nearest towns by road. */
function elsewhere(from: number) {
  const towns = jobs.givers.map((g) => g.town).filter((t) => t !== from).sort((a, b) => roadLen(from, a) - roadLen(from, b));
  return towns[Math.floor(Math.random() * Math.min(3, towns.length))];
}
/** A town straight down a road from this one, for a race. */
function nextTown(from: number) {
  const k = key(from);
  const ends = ROADS.flatMap((r) => (r.from === k ? [r.to] : r.to === k ? [r.from] : [])).map((e) => (e === 'capital' ? -1 : e));
  return ends.length ? ends[Math.floor(Math.random() * ends.length)] : elsewhere(from);
}
const round5 = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n / 5) * 5));

export function askJob() {
  const g = nearGiver(me.x, me.z);
  if (!g || jobs.run) return;
  const now = clock();
  let kind = g.next;
  // No cart or rider free on the roads just now: a letter instead.
  if (kind === 'deliver' || kind === 'race') {
    const probe = kind === 'deliver' ? 'cart' : 'race';
    if (probe === 'race' && !ROADS.length) kind = 'message';
  }
  const begin = (j: Job) => { jobs.run = j; aside.target = jobTarget; emitPlay(); };
  if (kind === 'thief') {
    // No talk: he's away before she's done shouting.
    const away = Math.atan2(me.x - g.x, me.z - g.z) + Math.PI + (Math.random() - 0.5);
    let [x, z] = nearestFree(me.x + Math.sin(away) * 11, me.z + Math.cos(away) * 11, 0.9);
    if (dist(x, z, me.x, me.z) < 6) [x, z] = nearestFree(g.x - Math.sin(away) * 11, g.z - Math.cos(away) * 11, 0.9);
    begin({ kind, giver: g, to: g.town, title: `Catch the thief for ${g.name}`, pay: 45, phase: 'chase', t0: now, phaseAt: now, until: now + 60, thief: { x, z, yaw: away, swerve: 0, nextSwerve: now + 1.5, at: now } });
    shout(who(g), speaker(g), 'Thief! Stop him, my lord! He’s got my purse!', g.x, g.z);
    return;
  }
  const to = kind === 'race' ? nextTown(g.town) : elsewhere(g.town);
  const len = roadLen(g.town, to), there = giverOf(to), town = townName(to);
  if (kind === 'deliver') {
    const r = lend.cart(g.x, g.z);
    if (!r) { kind = 'message'; } else {
      ride.now = r;
      say([
        { who: who(g), text: `My cart’s due in ${town} and my back’s gone. Take it for me? ${there.name} by the well will have it off you.` },
        { who: who(g), text: 'Mind, they want it before the bell. And it’s a cart, not one of your chariots: she won’t gallop.' },
      ], () => begin({ kind: 'deliver', giver: g, to, title: `Deliver ${g.name}’s cart to ${town}`, pay: round5(len / 9, 40, 160), phase: 'board', t0: clock(), phaseAt: clock(), until: clock() + len / 10 + 45, cart: r.veh }));
      return;
    }
  }
  if (kind === 'race') {
    const curve = routeBetween(key(g.town), key(to));
    const pts = curve?.points.map((p) => ({ x: p.x, z: p.z }));
    const idx = pts && lend.racer(pts);
    if (idx === undefined || !curve) { kind = 'message'; } else {
      const L = curve.getLength(), fp = curve.getPointAt((L - 44) / L);
      say([
        { who: who(g), text: `Rook there reckons nobody in ${townName(g.town)} can beat him to ${town}. I’ve a purse that says you can.` },
        { who: 'Rook, a rider', text: `Bring your chariot up beside me on the ${town} road, my lord. First to ${town} takes the purse.` },
      ], () => begin({ kind: 'race', giver: g, to, title: `Race Rook to ${town}`, pay: round5(len / 7, 50, 180), phase: 'ready', t0: clock(), phaseAt: clock(), racer: idx, finish: [fp.x, fp.z] }));
      return;
    }
  }
  // A letter.
  say([
    { who: who(g), text: `Would you carry a letter to ${there.name} in ${town}? It can’t wait for the carrier.` },
    { who: who(g), text: 'Ride hard. It’s no use to anyone if it gets there late.' },
  ], () => begin({ kind: 'message', giver: g, to, title: `Carry ${g.name}’s letter to ${town}`, pay: round5(len / 14, 25, 110), phase: 'go', t0: clock(), phaseAt: clock(), until: clock() + len / 17 + 35 }));
}

// ---- what the HUD shows and where the radar points
function jobTarget(): [number, number] | undefined {
  const j = jobs.run;
  if (!j) return undefined;
  const there = giverOf(j.to);
  switch (j.kind) {
    case 'deliver': return j.phase === 'board' && ride.now ? [ride.now.x, ride.now.z] : [there.x, there.z];
    case 'message': return [there.x, there.z];
    case 'race': { if (j.phase === 'go') return j.finish; const w = lend.where(j.racer!); return w && [w.x, w.z]; }
    case 'thief': return j.phase === 'chase' ? [j.thief!.x, j.thief!.z] : [j.giver.x, j.giver.z];
  }
}
export function jobLine(): { text: string; left?: number; meta?: string } | undefined {
  const j = jobs.run;
  if (!j) return undefined;
  const there = giverOf(j.to), town = townName(j.to), left = j.until !== undefined ? j.until - clock() : undefined;
  switch (j.kind) {
    case 'deliver': return { text: j.phase === 'board' ? `Climb up onto **${j.giver.name}’s cart** (E)` : `Get the cart to **${there.name}** in **${town}** before the bell`, left };
    case 'message': return { text: `Take the letter to **${there.name}** by the well in **${town}**`, left };
    case 'race': {
      if (j.phase === 'ready') return { text: `Whistle your chariot (**C**), climb up and pull up beside **Rook**` };
      if (j.phase === 'count') return { text: `Get ready… first to **${town}**` };
      const w = lend.where(j.racer!), mine = dist(me.x, me.z, ...j.finish!), his = w ? dist(w.x, w.z, ...j.finish!) : Infinity;
      return { text: `Beat **Rook** to **${town}**`, meta: mine <= his ? 'You lead' : `Rook leads by ${Math.round(mine - his)} m` };
    }
    case 'thief': return { text: j.phase === 'chase' ? 'Catch the **thief**' : `Bring the purse back to **${j.giver.name}**`, left };
  }
}

// ---- ending
function finish(ok: boolean, why: string) {
  const j = jobs.run!;
  jobs.run = undefined; aside.target = () => undefined;
  if (j.racer !== undefined) lend.done(j.racer);
  if (j.cart !== undefined && ride.now?.veh === j.cart) ride.now.keep = false;
  const g = j.giver, i = KINDS.indexOf(g.next);
  g.next = KINDS[(i + 1) % KINDS.length]; g.rest = clock() + 30;
  if (ok) {
    jobs.done++;
    pay(j.pay, `Job: ${j.title}`);
    story.card = { kind: 'passed', title: 'Job done', sub: `${j.title} · +${j.pay} practice $CROWN`, t: performance.now() };
  } else {
    note(`Job failed: ${j.title}. ${why}`);
    story.card = { kind: 'failed', title: 'Job failed', sub: why, t: performance.now() };
  }
  emitPlay();
}
export function quitJob() { if (jobs.run) finish(false, 'You gave it up.'); }

const COUNT = ['Three…', 'Two…', 'One…', 'Go!'];

/** Every frame, from Jobs.tsx. `now` is the scene clock (for knocking the thief down). */
export function tickJobs(now: number, dt: number) {
  const j = jobs.run;
  if (!j || story.talk || play.mode !== 'play') return;
  const t = clock();
  if (play.racing) { finish(false, 'You went off to race at the Hippodrome.'); return; }
  if (j.until !== undefined && t > j.until) {
    finish(false, j.kind === 'deliver' ? 'The bell rang before the cart got there.' : j.kind === 'thief' ? 'The thief got away.' : 'Too late: the letter’s no use now.');
    return;
  }
  const there = giverOf(j.to);
  switch (j.kind) {
    case 'deliver': {
      const r = ride.now;
      if (!r || r.veh !== j.cart) { finish(false, 'The cart’s gone.'); return; }
      if (!r.on && dist(me.x, me.z, r.x, r.z) > 90) { finish(false, 'You left the cart behind.'); return; }
      if (j.phase === 'board' && r.on) { j.phase = 'go'; j.phaseAt = t; emitPlay(); }
      if (j.phase === 'go' && dist(r.x, r.z, there.x, there.z) < 15) {
        shout(who(there), speaker(there), j.until! - t > 20 ? 'Early, even! I’ll take her from here, my lord.' : 'Just before the bell! I’ll take her from here.', there.x, there.z);
        finish(true, '');
      }
      return;
    }
    case 'message':
      if (dist(me.x, me.z, there.x, there.z) < (play.driving ? 9 : 4.5)) {
        shout(who(there), speaker(there), `From ${j.giver.name}? At last. Thank you, my lord.`, there.x, there.z);
        finish(true, '');
      }
      return;
    case 'race': {
      const w = lend.where(j.racer!);
      if (!w) { finish(false, 'Rook pulled out.'); return; }
      if (j.phase === 'ready' && play.driving && dist(me.x, me.z, w.x, w.z) < 26) { j.phase = 'count'; j.phaseAt = t; j.said = -1; emitPlay(); }
      if (j.phase === 'count') {
        const k = Math.floor(t - j.phaseAt);
        if (k !== j.said && k < COUNT.length) { j.said = k; shout('Rook, a rider', 'man', COUNT[k], w.x, w.z); }
        if (k >= 3) { j.phase = 'go'; j.phaseAt = t; lend.go(j.racer!, 23); emitPlay(); }
      }
      if (j.phase === 'go') {
        if (dist(me.x, me.z, ...j.finish!) < 18) { shout('Rook, a rider', 'man', 'Ha! Fair and square, my lord. The purse is yours.', w.x, w.z); finish(true, ''); return; }
        if (w.k >= 0.999) { finish(false, `Rook got to ${townName(j.to)} first.`); return; }
      }
      return;
    }
    case 'thief': {
      const th = j.thief!, o = thiefBody.obj;
      const down = o && (o.userData as { down?: number }).down !== undefined;
      if (j.phase === 'chase') {
        const d = dist(me.x, me.z, th.x, th.z);
        // Tackled on foot (or ridden down: People's knockDown from the chariot).
        if (!down && o && d < 2.3 && !play.driving) knockDown(o as never, now);
        if (o && (o.userData as { down?: number }).down !== undefined) {
          j.phase = 'return'; j.phaseAt = t; j.until = undefined;
          shout('The thief', 'man', 'All right, all right! Take the cursed purse!', th.x, th.z);
          emitPlay(); return;
        }
        if (d > 75) { finish(false, 'The thief got away.'); return; }
        flee(th, t, dt);
      } else if (dist(me.x, me.z, j.giver.x, j.giver.z) < (play.driving ? 8 : 4)) {
        shout(who(j.giver), speaker(j.giver), 'My purse! Every coin still in it. Bless you, my lord.', j.giver.x, j.giver.z);
        finish(true, '');
      }
      return;
    }
  }
}

/** The thief runs from you: away, with a swerve now and then, round whatever is in his way. A shade slower than you
 *  at a sprint once his first burst is spent, so a lord who keeps after him catches him. */
function flee(th: Thief, t: number, dt: number) {
  if (t > th.nextSwerve) { th.swerve = (Math.random() - 0.5) * 1.4; th.nextSwerve = t + 1.2 + Math.random(); }
  const close = dist(me.x, me.z, th.x, th.z) < 6;
  const away = Math.atan2(th.x - me.x, th.z - me.z) + th.swerve * (close ? 1.6 : 1);
  let goal = away;
  for (const o of [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.8, -1.8]) {
    const a = away + o;
    if (free(th.x + Math.sin(a) * 2, th.z + Math.cos(a) * 2, 0.8) && free(th.x + Math.sin(a) * 4.5, th.z + Math.cos(a) * 4.5, 0.8)) { goal = a; break; }
  }
  let dy = goal - th.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); th.yaw += dy * Math.min(1, dt * 7);
  const speed = t - th.at < 5 ? 12.4 : 11.2;
  const r = moveBody(th.x, th.z, Math.sin(th.yaw) * speed * dt, Math.cos(th.yaw) * speed * dt, 0.75);
  th.x = r.x; th.z = r.z;
}
