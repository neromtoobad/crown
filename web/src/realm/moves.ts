// The shared move set. All eleven characters were rigged on the same 24-bone skeleton (same bone names, same rest
// pose), so one file of clips, public/models/moves.glb, moves every one of them. Each GLB keeps its own walk.
// The clips come from Higgsfield's 3D rigging library and are merged by tools/merge_moves.py.
import { useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

export const MOVES_URL = '/models/moves.glb';
export type Move = 'idle' | 'idle2' | 'run' | 'talk' | 'chat' | 'sit' | 'sitDrink' | 'drink' | 'cheer' | 'knockDown' | 'getUp' | 'angry' | 'guard' | 'bow' | 'warm' | 'walk';

/** Where the clips' hips stand at rest (cm, under the armature's 0.01 scale). */
const SOURCE_HIPS = 96.787;

/** Only rotations, and the hips' own height and sway, carry over between bodies; scale keys and the other bones'
 * offsets belong to the body the clip was made on. */
function clean(clip: THREE.AnimationClip) {
  const tracks = clip.tracks.filter((t) => t.name.endsWith('.quaternion') || t.name === 'Hips.position');
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

/** The same clip with the hips' movement scaled to a body whose hips sit at `hips` rather than the source's. */
const fitted = new Map<string, THREE.AnimationClip>();
export function fitHips(clip: THREE.AnimationClip, hips: number) { return fit(clip, hips); }
function fit(clip: THREE.AnimationClip, hips: number) {
  const k = Math.round((hips / SOURCE_HIPS) * 100) / 100;
  if (Math.abs(k - 1) < 0.015) return clip;
  const key = `${clip.uuid}:${k}`;
  let c = fitted.get(key);
  if (!c) {
    c = clip.clone();
    for (const t of c.tracks) if (t.name === 'Hips.position') for (let i = 0; i < t.values.length; i++) t.values[i] *= k;
    fitted.set(key, c);
  }
  return c;
}

const prepared = new WeakMap<THREE.AnimationClip[], Map<string, THREE.AnimationClip>>();
/** The move clips, by name. Suspends until moves.glb has loaded. */
export function useMoves() {
  const g = useGLTF(MOVES_URL);
  return useMemo(() => {
    let m = prepared.get(g.animations);
    if (!m) { m = new Map(g.animations.map((a) => [a.name, clean(a)])); prepared.set(g.animations, m); }
    return m;
  }, [g]);
}
useGLTF.preload(MOVES_URL);

/** A figure's moves on its own mixer, fitted to its height, with smooth changes between them. Actions are made the
 * first time a move is played, so a crowd of forty doesn't build sixteen bindings each. `walk` is the figure's own. */
export class Mover {
  readonly actions = new Map<string, THREE.AnimationAction>();
  current?: THREE.AnimationAction;
  currentMove?: Move;
  private hips: number;
  constructor(readonly mixer: THREE.AnimationMixer, obj: THREE.Object3D, private clips: Map<string, THREE.AnimationClip>, walk?: THREE.AnimationAction) {
    const hips = obj.getObjectByName('Hips');
    this.hips = hips ? hips.position.y : SOURCE_HIPS;
    if (walk) { this.actions.set('walk', walk); this.walkScale = walk.timeScale || 1; if (walk.isRunning()) { this.current = walk; this.currentMove = 'walk'; } }
  }
  private walkScale = 1;
  action(m: Move) {
    let a = this.actions.get(m);
    if (!a) {
      const clip = this.clips.get(m);
      if (!clip) return undefined;
      a = this.mixer.clipAction(fit(clip, this.hips));
      this.actions.set(m, a);
    }
    return a;
  }
  /** Change to a move over `fade` seconds. `once` plays it through and holds its last frame; `at` starts it part way
   * (0..1), so a crowd doing the same thing isn't in step. */
  play(m: Move, fade = 0.4, once = false, at?: number, speed = 1) {
    const a = this.action(m);
    if (!a) return undefined;
    a.timeScale = m === 'walk' ? this.walkScale * speed : speed;
    if (a === this.current && (a.isRunning() || once)) return a;
    const from = this.current;
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = once;
    if (at !== undefined) a.time = at * a.getClip().duration;
    a.play();
    if (from && from !== a && fade > 0) { from.crossFadeTo(a, fade, false); } else if (from && from !== a) from.stop();
    this.current = a; this.currentMove = m;
    return a;
  }
  /** How far through the current move it is, 0..1. */
  progress() { const a = this.current; return a ? a.time / a.getClip().duration : 0; }
  /** True once a `once` move has reached its end. */
  done() { const a = this.current; return !!a && a.loop === THREE.LoopOnce && a.time >= a.getClip().duration - 1e-3; }
}
