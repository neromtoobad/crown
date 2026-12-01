// How the people of Vael carry on reacting after the moment has passed. They remember what you did to them, and
// people standing nearby remember seeing it. Meet them again within a few minutes and they say so and shake a fist.
// When your house leads the season or took the last cup, folk you pass may cheer you instead.
// A memory belongs to the person, not the body drawing them: townsfolk bodies are handed between lives as you move
// (Lives.tsx sets `userData.self` to the life), so the grudge goes with the life.
import type * as THREE from 'three';
import { crowd } from './collide.ts';
import type { Mover } from './moves.ts';

export type Why = 'knocked' | 'dived' | 'robbed' | 'bumped' | 'saw';
/** How long each is remembered, in seconds, and which outweighs which. */
const HOLD: Record<Why, number> = { knocked: 300, robbed: 360, dived: 200, saw: 150, bumped: 90 };
const RANK: Record<Why, number> = { robbed: 4, knocked: 3, dived: 2, saw: 1, bumped: 0 };

type Who = { position: { x: number; z: number }; userData: { self?: object; watch?: boolean; kind?: string } };
const memory = new Map<object, { why: Why; at: number; of?: Why }>();
const clock = () => performance.now() / 1000;
const selfOf = (p: Who) => p.userData.self ?? p;

/** Someone remembers what you did to them. Those standing near remember seeing it, unless they have worse on you. */
export function remember(p: Who, why: Why) {
  const now = clock();
  put(selfOf(p), why, now);
  // A near miss or a shove isn't much to see; running someone down or taking their cart is.
  if (why !== 'knocked' && why !== 'robbed') return;
  for (const o of crowd as Set<Who>) {
    if (o === p || o.userData.watch) continue;
    if (Math.hypot(o.position.x - p.position.x, o.position.z - p.position.z) < 22) put(selfOf(o), 'saw', now, why);
  }
}
function put(k: object, why: Why, now: number, of?: Why) {
  const old = memory.get(k);
  if (!old || now - old.at > HOLD[old.why] || RANK[why] >= RANK[old.why]) memory.set(k, { why, at: now, of });
}

/** What this person still holds against you, if anything, and how long ago (seconds). */
export function grudge(p: Who): { why: Why; age: number; of?: Why } | undefined {
  const k = selfOf(p), g = memory.get(k);
  if (!g) return undefined;
  const age = clock() - g.at;
  if (age > HOLD[g.why]) { memory.delete(k); return undefined; }
  return { why: g.why, age, of: g.of };
}

/** A short turn of feeling, played instead of walking: a cheer as you pass, or a fist when they see you again. */
export interface Feel { move: 'cheer' | 'angry'; at: number; for: number }
type Feeling = { dive?: number; feel?: Feel };

/** Diving clear of a chariot: thrown flat, quickly back up, and a fist after you. */
export const DIVE_FOR = 4.8;
export function dived(m: Mover, t: number) {
  // Straight from the run to the ground (the knock-down clip past its throw through the air), then up quick.
  if (t < 1.2) m.play('knockDown', 0.3, true, 0.45, 1.2);
  else if (t < 3.6) m.play('getUp', 0.2, true, 0.25, 2.6);
  else m.play('angry', 0.3, false, 0.1, 1.2);
}

/** Busy with a dive (past the leap itself) or a feeling: not walking on just now. */
export function held(u: Feeling, now: number) {
  if (u.dive !== undefined && now - u.dive >= 0.45 && now - u.dive < DIVE_FOR) return true;
  return !!u.feel && now - u.feel.at < u.feel.for;
}

/** Play the dive or feeling this figure is in, if any. True when it did (the caller skips its own pose). */
export function feel(o: THREE.Object3D, m: Mover | undefined, now: number) {
  const u = o.userData as Feeling;
  if (!m) return false;
  if (u.dive !== undefined) {
    const t = now - u.dive;
    if (t >= 0 && t < DIVE_FOR) { dived(m, t); return true; }
    u.dive = undefined;
  }
  if (u.feel) {
    if (now - u.feel.at < u.feel.for) { m.play(u.feel.move, 0.3, false, 0, u.feel.move === 'angry' ? 1.2 : 1); return true; }
    u.feel = undefined;
  }
  return false;
}

if (import.meta.env.DEV) Object.assign(window, { __memory: memory });
