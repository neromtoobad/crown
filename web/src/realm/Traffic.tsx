// Traffic on the roads between the towns: carters leading a horse and a loaded cart, house chariots with a
// charioteer standing at the reins, house patrols of four on foot, and a farmer driving a few sheep to market.
// Each keeps to its own side of the road, queues behind slower traffic, stops for anyone in its way, and the
// driver shouts at you if you stand in the road. At a town it waits a while, then turns for home.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { walkY } from './bridges.ts';
import { CAPITAL, HOUSES, ROADS, roadCurve } from './layout.ts';
import { beastLists, crowd, driven, dry, moveBody, radiusOf, setBeasts } from './collide.ts';
import { me, play } from './play.ts';
import { LOW } from './quality.ts';
import { M } from './race.ts';
import { HORSE_SCALE, WHEEL_X, chariotMats, horseBob, horseDepth, horseGait, horseMaterial, rigHorse, useChariotGeo } from './Race.tsx';
import { surfaced } from './materials.ts';
import { kitUrl } from './kit.ts';
import { DOWN_FOR, fallen, useCrowd, useSolid } from './People.tsx';
import { speakAs } from './barks.ts';
import { remember } from './react.ts';
import { lend, ride, takeable, type Ride } from './ride.ts';

type Kind = 'cart' | 'chariot' | 'patrol' | 'flock';
const COUNT: Record<Kind, number> = LOW ? { cart: 5, chariot: 2, patrol: 1, flock: 1 } : { cart: 12, chariot: 4, patrol: 3, flock: 3 };
/** How long each is, front to back (for queueing), and its cruising speed (units a second). */
const LENGTH: Record<Kind, number> = { cart: 12, chariot: 9.5, patrol: 6, flock: 11 };
const CRUISE: Record<Kind, [number, number]> = { cart: [3.4, 4.4], chariot: [8.5, 12], patrol: [3.6, 4], flock: [2.4, 2.9] };
/** Where on the road it drives: this far right of the middle (folk on foot keep to the verges). */
const LANE = 1.75;
/** Half its width, for deciding whether someone is in its way. */
const HALF: Record<Kind, number> = { cart: 1.6, chariot: 1.7, patrol: 1.5, flock: 2.2 };
/** A job's racer starts and stops this far short of the ends of its route. */
const END = 44;
/** How far out from a town's middle its streets run: road traffic turns round beyond this, never in the streets. */
const TOWN_R = 80, CAPITAL_R = 122;
/** How far to the side it pulls over, onto the verge, to let you by or while it waits. */
const ASIDE = 3.4;
const FAR = LOW ? 260 : 420;
const SHEEP = 6;
/** Sheep are modelled a metre-ish long; this brings them to the people's scale. */
const SHEEP_S = 1.45;

interface Veh {
  kind: Kind; i: number; house: number;
  road: number; curve: THREE.CatmullRomCurve3; len: number; t: number; dir: 1 | -1;
  cruise: number; v: number; cycle: number;
  held: number; waited: number; shouted: number; resting: number;
  /** How far it has pulled over onto the verge (0 in its lane), and how long it has stayed on for you at a road end. */
  aside: number; stay: number;
  x: number; z: number; yaw: number; far: boolean; spin: number;
  /** Taken off the road by you: where its front is now (it follows `ride.now`, not the road). */
  free?: { x: number; z: number; yaw: number };
  /** Its owner, on foot since you took it: shouting, running for the town, then standing there fuming. */
  taken?: { x: number; z: number; yaw: number; mode: 'shout' | 'run' | 'stand'; at: number; tx: number; tz: number };
  /** Lent to you for a street job: its carter stays in town (hidden), nobody shouts. */
  hired?: boolean;
  /** Racing you to the next town on a job's route (its own curve, not one of the roads). */
  racing?: { cruise: number; road: number };
  sheep?: { ox: number; oz: number; x: number; z: number; yaw: number; cycle: number; graze: number; seed: number }[];
}

const CURVES = ROADS.map(roadCurve);
const LENS = CURVES.map((c) => c.getLength());
/** Where on each road traffic turns round: just outside the town at each end, [from its start, from its end]. */
const ENDS = ROADS.map((r, ri) => {
  const out = (k: number | 'capital', fromStart: boolean) => {
    const [cx, cz, R] = k === 'capital' ? [CAPITAL.pos[0] + 20, CAPITAL.pos[1], CAPITAL_R] : [HOUSES[k].pos[0], HOUSES[k].pos[1] + 8, TOWN_R];
    for (let d = 0; d < LENS[ri] / 2; d += 2) {
      const q = CURVES[ri].getPointAt((fromStart ? d : LENS[ri] - d) / LENS[ri]);
      if (Math.hypot(q.x - cx, q.z - cz) > R) return d + 8;
    }
    return LENS[ri] / 3;
  };
  return [out(r.from, true), out(r.to, false)] as const;
});
/** The stretch of its road a vehicle drives: from just outside one town to just outside the other. */
const lo = (v: Veh) => (v.road >= 0 ? ENDS[v.road][0] : END);
const hi = (v: Veh) => v.len - (v.road >= 0 ? ENDS[v.road][1] : END);
const pa = new THREE.Vector3(), ta = new THREE.Vector3();
/** A point `back` units behind the front of a vehicle, `lat` to its right; writes `spot`. */
const spot = { x: 0, z: 0, yaw: 0 };
function along(v: Veh, back: number, lat: number) {
  if (v.free) {
    // Off the road: a straight line back from its front, the same lanes across it.
    const f = v.free, sx = Math.sin(f.yaw), sz = Math.cos(f.yaw), l = lat - LANE;
    spot.x = f.x - sx * back - sz * l; spot.z = f.z - sz * back + sx * l; spot.yaw = f.yaw;
    return spot;
  }
  const d = THREE.MathUtils.clamp(v.t - back * v.dir, 0, v.len), u = d / v.len;
  v.curve.getPointAt(u, pa); v.curve.getTangentAt(u, ta).multiplyScalar(v.dir);
  lat += v.aside;
  spot.x = pa.x - ta.z * lat; spot.z = pa.z + ta.x * lat; spot.yaw = Math.atan2(ta.x, ta.z);
  return spot;
}

/** How far behind its front a taken vehicle's car is (the point you drive it by): a cart's bed, a chariot's car. */
const CAR_BACK = { cart: 7.6, chariot: 1.4 + 4.1 * M };
/** Every road sampled every few units, for putting a taken vehicle back on the nearest one. */
const SAMPLES = CURVES.map((c, ri) => Array.from({ length: Math.ceil(LENS[ri] / 4) + 1 }, (_, k) => { const u = Math.min(1, (k * 4) / LENS[ri]); const p = c.getPointAt(u); return { u, x: p.x, z: p.z }; }));

function rng(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

/** Roads a house's traffic uses: those that touch its seat. */
const roadsOf = (h: number) => ROADS.map((r, i) => (r.from === h || r.to === h ? i : -1)).filter((i) => i >= 0);

function makeTraffic(): Veh[] {
  const rnd = rng(5501), out: Veh[] = [];
  (Object.keys(COUNT) as Kind[]).forEach((kind) => {
    for (let i = 0; i < COUNT[kind]; i++) {
      const house = Math.floor(rnd() * HOUSES.length);
      const own = roadsOf(house), road = kind === 'patrol' || kind === 'chariot' ? own[Math.floor(rnd() * own.length)] : Math.floor(rnd() * ROADS.length);
      const len = LENS[road], dir = rnd() < 0.5 ? 1 : -1;
      const v: Veh = {
        kind, i, house, road, curve: CURVES[road], len, dir, t: ENDS[road][0] + rnd() * (len - ENDS[road][0] - ENDS[road][1]),
        cruise: CRUISE[kind][0] + rnd() * (CRUISE[kind][1] - CRUISE[kind][0]), v: 0, cycle: rnd() * 10,
        held: 0, waited: 0, shouted: -99, resting: 0, aside: 0, stay: 0, x: 0, z: 0, yaw: 0, far: true, spin: 0,
      };
      if (kind === 'flock') v.sheep = Array.from({ length: SHEEP }, (_, k) => ({ ox: (rnd() - 0.5) * 3, oz: 2 + k * 1.3 + rnd(), x: 0, z: 0, yaw: 0, cycle: rnd(), graze: 0, seed: rnd() * 100 }));
      out.push(v);
    }
  });
  // Spread out: nobody starts on top of anyone else on the same road and side.
  for (const a of out) for (const b of out) if (a !== b && a.road === b.road && a.dir === b.dir && Math.abs(a.t - b.t) < 30) b.t = THREE.MathUtils.clamp(b.t + 40, lo(b), hi(b));
  return out;
}

// ---------------------------------------------------------------- sheep, made in code
const SHEEP_GLSL = /* glsl */ `
attribute float aPart; attribute float aCycle; attribute float aGraze;
mat3 rx(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
void sheep(inout vec3 p, inout vec3 n) {
  if (aPart > 4.5) { // the head: down to graze when standing
    vec3 pv = vec3(0., 0.95, 0.42); mat3 m = rx(0.9 * aGraze); p = pv + m * (p - pv); n = m * n; return;
  }
  if (aPart < 0.5) return;
  float off = aPart < 1.5 ? 0. : aPart < 2.5 ? 0.5 : aPart < 3.5 ? 0.5 : 0.;
  vec3 hip = vec3(0., 0.55, p.z > 0. ? 0.32 : -0.32);
  mat3 m = rx(0.45 * sin(6.2831853 * (aCycle + off)) * (1. - aGraze));
  p = hip + m * (p - hip); n = m * n;
}
`;
function sheepGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, color: string, part: number) => {
    const n = g.attributes.position.count, c = new THREE.Color(color), cols = new Float32Array(n * 3), tag = new Float32Array(n).fill(part);
    for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3)); g.setAttribute('aPart', new THREE.BufferAttribute(tag, 1));
    g.deleteAttribute('uv');
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  // The fleece: a lumpy ball.
  const body = new THREE.SphereGeometry(0.5, 20, 14);
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.09 * Math.sin(x * 17 + y * 11) * Math.cos(z * 13); p.setXYZ(i, x * 0.62 * k, y * 0.5 * k + 0.82, z * 0.85 * k); }
  body.computeVertexNormals();
  add(body, '#e6dfcd', 0);
  const head = new THREE.SphereGeometry(0.17, 10, 8).scale(0.8, 0.95, 1.3).translate(0, 0.98, 0.62);
  add(head, '#2a2320', 5);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.14, 0.04, 0.07).translate(s * 0.15, 1.07, 0.57), '#2a2320', 5);
  const legs: [number, number, number][] = [[1, -1, -1], [2, 1, -1], [3, -1, 1], [4, 1, 1]];
  for (const [part, sx, sz] of legs) add(new THREE.CylinderGeometry(0.045, 0.035, 0.56, 6).translate(sx * 0.2, 0.28, sz * 0.32), '#2a2320', part);
  const m = new THREE.BufferGeometry();
  const merged = parts.reduce((acc, g) => { for (const k of ['position', 'normal', 'color', 'aPart']) (acc[k] ??= []).push(g.attributes[k].array as Float32Array); return acc; }, {} as Record<string, Float32Array[]>);
  for (const [k, list] of Object.entries(merged)) {
    const size = k === 'aPart' ? 1 : 3, all = new Float32Array(list.reduce((a, b) => a + b.length, 0));
    let o = 0; for (const a of list) { all.set(a, o); o += a.length; }
    m.setAttribute(k, new THREE.BufferAttribute(all, size));
  }
  return m.scale(SHEEP_S, SHEEP_S, SHEEP_S);
}
function sheepMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = SHEEP_GLSL + s.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n vec3 sp = position / ${SHEEP_S.toFixed(2)}; sheep(sp, objectNormal); sp *= ${SHEEP_S.toFixed(2)};`)
      .replace('#include <begin_vertex>', 'vec3 transformed = sp;');
  };
  return m;
}

/** A loaded prop (cart, hay, crate) as one geometry, base on the ground, centred, in world units. */
function propGeo(g: { scene: THREE.Object3D }, grain: boolean, fit?: number) {
  let mesh: THREE.Mesh | undefined;
  g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
  const geo = mesh!.geometry.clone().applyMatrix4(mesh!.matrixWorld);
  geo.computeBoundingBox();
  const b = geo.boundingBox!, c = b.getCenter(new THREE.Vector3());
  const k = fit ? fit / Math.max(b.max.x - b.min.x, b.max.z - b.min.z) : M;
  geo.translate(-c.x, -b.min.y, -c.z).scale(k, k, k);
  const mat = (mesh!.material as THREE.MeshStandardMaterial).clone();
  mat.roughness = Math.max(mat.roughness, 0.85); mat.metalness = 0;
  if (grain) surfaced(mat, geo);
  return { geo, mat };
}

// ---------------------------------------------------------------- the traffic
export function Traffic() {
  const vehs = useMemo(makeTraffic, []);
  const carts = vehs.filter((v) => v.kind === 'cart'), chariots = vehs.filter((v) => v.kind === 'chariot');
  const patrols = vehs.filter((v) => v.kind === 'patrol'), flocks = vehs.filter((v) => v.kind === 'flock');

  // Who walks or stands with them.
  const carters = useCrowd('/models/peasant-m.glb', carts.length, 2.2, 1, 'man', 'a carter');
  const drivers = useCrowd('/models/soldier.glb', chariots.length, 2.1, 1, 'soldier', 'a house charioteer');
  const guards = useCrowd('/models/soldier.glb', patrols.length * 4, 2.2, 1, 'soldier', 'a house patrol');
  const farmers = useCrowd('/models/peasant-f.glb', flocks.length, 2.2, 1, 'woman', 'a shepherdess');
  const people = useMemo(() => [...carters, ...drivers, ...guards, ...farmers], [carters, drivers, guards, farmers]);
  const own = useMemo(() => new Set(people.map((p) => p.obj)), [people]);
  useSolid(useMemo(() => people.map((c) => c.obj), [people]));
  useEffect(() => {
    // House colours on the patrols and charioteers.
    const tint = (o: THREE.Object3D, house: number) => {
      const c = new THREE.Color(HOUSES[house].colors[0]);
      o.traverse((x) => {
        const m = x as THREE.Mesh;
        if (!m.isMesh) return;
        const mt = (m.material as THREE.MeshStandardMaterial).clone(); mt.color.lerp(c, 0.35); m.material = mt;
      });
      o.userData.theirs = HOUSES[house].name;
    };
    patrols.forEach((v, k) => { for (let j = 0; j < 4; j++) { tint(guards[k * 4 + j].obj, v.house); guards[k * 4 + j].obj.userData.name = `a patrol of House ${HOUSES[v.house].name}`; } });
    chariots.forEach((v, k) => { tint(drivers[k].obj, v.house); drivers[k].obj.userData.name = `House ${HOUSES[v.house].name}’s charioteer`; });
    for (const p of people) p.obj.userData.canFall = p.obj.userData.kind !== 'soldier' || !drivers.some((d) => d.obj === p.obj);
  }, [patrols, chariots, guards, drivers, people]);

  // Horses: one per cart, two per chariot.
  const horseGltf = useGLTF('/env/horse.glb');
  const nHorses = carts.length + chariots.length * 2;
  const horse = useMemo(() => {
    let mesh: THREE.Mesh | undefined;
    horseGltf.scene.updateMatrixWorld(true);
    horseGltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && !mesh) mesh = o as THREE.Mesh; });
    const geo = rigHorse(mesh!.geometry.clone().applyMatrix4(mesh!.matrixWorld));
    const att = () => new THREE.InstancedBufferAttribute(new Float32Array(nHorses), 1);
    const cycle = att(), stride = att(), gait = att();
    geo.setAttribute('aCycle', cycle); geo.setAttribute('aStride', stride); geo.setAttribute('aGait', gait);
    const im = new THREE.InstancedMesh(geo, horseMaterial(mesh!.material as THREE.MeshStandardMaterial), nHorses);
    im.customDepthMaterial = horseDepth(); im.castShadow = true; im.frustumCulled = false;
    const coats = ['#ffffff', '#6e5a50', '#c8c0b8', '#5a4a44', '#8a7464', '#ffffff'];
    for (let i = 0; i < nHorses; i++) im.setColorAt(i, new THREE.Color(coats[i % coats.length]));
    return { im, cycle, stride, gait };
  }, [horseGltf, nHorses]);

  // Carts and their loads.
  const cartG = useGLTF(kitUrl('props/cart')), hayG = useGLTF(kitUrl('props/hay')), crateG = useGLTF(kitUrl('props/crate'));
  const cartIm = useMemo(() => {
    const mk = (g: { scene: THREE.Object3D }, grain: boolean, n: number, fit?: number) => { const { geo, mat } = propGeo(g, grain, fit); const im = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; return im; };
    return { cart: mk(cartG, true, carts.length), hay: mk(hayG, false, carts.length, 2.4), crate: mk(crateG, false, carts.length * 2, 1.3) };
  }, [cartG, hayG, crateG, carts.length]);

  // Chariots, painted in their house's colour.
  const { car, wheel } = useChariotGeo();
  const chariotIm = useMemo(() => {
    const mats = chariotMats({ car, wheel });
    const n = Math.max(1, chariots.length);
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, k: number) => { const im = new THREE.InstancedMesh(g, m, k); im.castShadow = true; im.frustumCulled = false; return im; };
    const out = { wood: mk(car.wood, mats.wood, n), paint: mk(car.paint, mats.paint, n), wheel: mk(wheel, mats.wheel, n * 2) };
    chariots.forEach((v, k) => out.paint.setColorAt(k, new THREE.Color(HOUSES[v.house].colors[0])));
    return out;
  }, [car, wheel, chariots]);

  // Sheep.
  const sheepIm = useMemo(() => {
    const geo = sheepGeometry(), n = Math.max(1, flocks.length * SHEEP);
    const att = () => new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    const cycle = att(), graze = att();
    geo.setAttribute('aCycle', cycle); geo.setAttribute('aGraze', graze);
    const im = new THREE.InstancedMesh(geo, sheepMaterial(), n);
    im.castShadow = true; im.frustumCulled = false;
    return { im, cycle, graze };
  }, [flocks.length]);

  const crewOf = (v: Veh) => (v.kind === 'cart' ? [carters[v.i]] : v.kind === 'chariot' ? [drivers[v.i]] : v.kind === 'patrol' ? guards.slice(v.i * 4, v.i * 4 + 4) : [farmers[v.i]]);
  const ownerOf = (v: Veh) => (v.kind === 'cart' ? carters[v.i] : drivers[v.i]);
  /** Back onto the nearest road, facing the way it was left, with its owner aboard again (only done out of sight). */
  const release = (idx: number) => {
    const v = vehs[idx], f = v.free;
    if (f) {
      let best = Infinity, ri = v.road, u = 0;
      SAMPLES.forEach((list, k) => { for (const p of list) { const d = (p.x - f.x) ** 2 + (p.z - f.z) ** 2; if (d < best) { best = d; ri = k; u = p.u; } } });
      const tan = CURVES[ri].getTangentAt(u);
      v.road = ri; v.curve = CURVES[ri]; v.len = LENS[ri];
      v.dir = tan.x * Math.sin(f.yaw) + tan.z * Math.cos(f.yaw) >= 0 ? 1 : -1;
      v.t = THREE.MathUtils.clamp(u * v.len, lo(v), hi(v));
    }
    if (v.racing) { v.cruise = v.racing.cruise; v.racing = undefined; }
    v.free = undefined; v.taken = undefined; v.hired = undefined; v.v = 0; v.resting = 3;
    const ow = ownerOf(v);
    ow.obj.userData.canFall = v.kind === 'cart'; ow.obj.userData.down = undefined;
    if (ride.now?.veh === idx) ride.now = undefined;
  };
  useEffect(() => {
    takeable.find = (x, z) => {
      let best: { veh: number; what: string; hired?: boolean } | undefined, bd = 5.2;
      vehs.forEach((v, idx) => {
        if ((v.kind !== 'cart' && v.kind !== 'chariot') || v.far || v.racing || (ride.now?.on && ride.now.veh === idx)) return;
        // Nearest point on the line from its front to its tail.
        const sx = Math.sin(v.yaw), sz = Math.cos(v.yaw), len = CAR_BACK[v.kind] + 2.5;
        const a = THREE.MathUtils.clamp((v.x - x) * sx + (v.z - z) * sz, 0, len);
        const d = Math.hypot(v.x - sx * a - x, v.z - sz * a - z);
        const lent = ride.now?.veh === idx && ride.now.hired;
        if (d < bd) { bd = d; best = { veh: idx, what: lent ? 'the cart you were lent' : v.kind === 'cart' ? 'the carter’s cart' : `House ${HOUSES[v.house].name}’s chariot`, hired: lent }; }
      });
      return best;
    };
    takeable.take = (idx, now) => {
      const v = vehs[idx];
      if (v.kind !== 'cart' && v.kind !== 'chariot') return undefined;
      if (ride.now?.veh === idx) return ride.now;
      if (ride.now) release(ride.now.veh);
      const c = { ...along(v, CAR_BACK[v.kind], LANE) };
      const head = along(v, 0, LANE);
      v.free = { x: head.x, z: head.z, yaw: head.yaw };
      // The owner is left in the road: off the box (a charioteer jumps down beside his car), shouting.
      const ow = ownerOf(v), sx = Math.sin(c.yaw), sz = Math.cos(c.yaw);
      const [ox, oz] = v.kind === 'chariot' ? [c.x - sz * 3.2, c.z + sx * 3.2] : [ow.obj.position.x, ow.obj.position.z];
      // Then off to the nearer town along the road, for the guards.
      const nearStart = v.t < v.len / 2, tp = v.curve.getPointAt(nearStart ? END / v.len : 1 - END / v.len);
      v.taken = { x: ox, z: oz, yaw: Math.atan2(c.x - ox, c.z - oz), mode: 'shout', at: now, tx: tp.x, tz: tp.z };
      // They can be knocked down, but Traffic poses them, so they don't dive (react.ts).
      Object.assign(ow.obj.userData, { canFall: true, noDive: true });
      ow.obj.position.set(ox, walkY(ox, oz), oz);
      speakAs('robbed', ow.obj as never);
      remember(ow.obj as never, 'robbed');
      const r: Ride = { veh: idx, kind: v.kind, house: v.house, name: v.kind === 'cart' ? 'the carter’s cart' : `House ${HOUSES[v.house].name}’s chariot`, x: c.x, z: c.z, yaw: c.yaw, v: 0, boost: 0, cool: 0, gait: v.cycle, on: true };
      return r;
    };
    // ---- street jobs (jobs.ts)
    /** A vehicle of this kind nobody is using, preferring one out of sight (so nobody sees it vanish from its road). */
    const spare = (kind: Kind) => {
      const ok = vehs.map((v, idx) => ({ v, idx })).filter(({ v, idx }) => v.kind === kind && !v.free && !v.taken && !v.racing && ride.now?.veh !== idx);
      return (ok.find(({ v }) => v.far) ?? ok[0])?.idx;
    };
    lend.cart = (x, z) => {
      const idx = spare('cart');
      if (idx === undefined) return undefined;
      if (ride.now) release(ride.now.veh);
      // Standing on the road nearest you, facing along it.
      let best = Infinity, ri = 0, u = 0;
      SAMPLES.forEach((list, k) => { for (const p of list) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; ri = k; u = p.u; } } });
      const c = CURVES[ri], p = c.getPointAt(u), tan = c.getTangentAt(u);
      const v = vehs[idx], yaw = Math.atan2(tan.x, tan.z), sx = Math.sin(yaw), sz = Math.cos(yaw);
      // Its front a cart's length on from that point, in the right-hand lane.
      const fx = p.x + sx * CAR_BACK.cart - sz * LANE, fz = p.z + sz * CAR_BACK.cart + sx * LANE;
      v.free = { x: fx, z: fz, yaw }; v.hired = true; v.v = 0;
      const car = { x: fx - sx * CAR_BACK.cart, z: fz - sz * CAR_BACK.cart };
      return { veh: idx, kind: 'cart', house: v.house, name: 'the cart you were lent', x: car.x, z: car.z, yaw, v: 0, boost: 0, cool: 0, gait: v.cycle, on: false, hired: true, keep: true };
    };
    lend.racer = (route) => {
      const idx = spare('chariot');
      if (idx === undefined || route.length < 2) return undefined;
      const v = vehs[idx], curve = new THREE.CatmullRomCurve3(route.map((p) => new THREE.Vector3(p.x, 0, p.z)), false, 'centripetal');
      v.racing = { cruise: v.cruise, road: v.road };
      v.road = -1; v.curve = curve; v.len = curve.getLength(); v.t = END; v.dir = 1; v.v = 0; v.cruise = 0; v.resting = 0; v.held = 0; v.waited = 0;
      return idx;
    };
    lend.go = (idx, speed) => { const v = vehs[idx]; if (v?.racing) v.cruise = speed; };
    lend.where = (idx) => { const v = vehs[idx]; return v?.racing ? { k: THREE.MathUtils.clamp((v.t - END) / (v.len - 2 * END), 0, 1), x: v.x, z: v.z } : undefined; };
    lend.done = (idx) => {
      const v = vehs[idx];
      if (!v?.racing) return;
      // Onto the nearest real road where it stands (it is on one already: the route is made of roads).
      v.free = { x: v.x, z: v.z, yaw: v.yaw };
      release(idx);
    };
    return () => { takeable.find = () => undefined; takeable.take = () => undefined; lend.cart = () => undefined; lend.racer = () => undefined; lend.where = () => undefined; lend.done = () => {}; lend.go = () => {}; };
  });
  const o = useMemo(() => new THREE.Object3D(), []);
  const solid = useRef<{ x: number; z: number; r: number; veh: boolean }[]>([]);
  if (import.meta.env.DEV) Object.assign(window, { __traffic: vehs });

  useFrame(({ camera, clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1), now = clock.elapsedTime;
    const cx = camera.position.x, cz = camera.position.z;
    cam.x = cx; cam.z = cz; frameNo++;
    const beasts: { x: number; z: number; r: number }[] = [];
    for (const list of beastLists()) if (list !== solid.current) for (const b of list) beasts.push(b);
    for (const b of driven) beasts.push(b);
    const youOnFoot = play.mode === 'play' && !play.driving && !play.racing && !play.game;
    const out = solid.current; out.length = 0;
    let nh = 0;

    vehs.forEach((v, idx) => {
      // ---- taken by you: it goes where you drive it, and back to the road once you're well away from it
      const r = ride.now?.veh === idx ? ride.now : undefined;
      if (v.free && !r) release(idx);
      if (r) {
        const ahead = CAR_BACK[v.kind as 'cart' | 'chariot'];
        v.free = { x: r.x + Math.sin(r.yaw) * ahead, z: r.z + Math.cos(r.yaw) * ahead, yaw: r.yaw };
        if (!r.on && !r.keep && Math.hypot(r.x - cx, r.z - cz) > 110 && Math.hypot(r.x - me.x, r.z - me.z) > 110) { release(idx); return; }
      }
      // ---- moving on
      const head = along(v, 0, LANE);
      v.x = head.x; v.z = head.z; v.yaw = head.yaw;
      v.far = Math.abs(v.x - cx) > FAR || Math.abs(v.z - cz) > FAR;
      const tx = Math.sin(v.yaw), tz = Math.cos(v.yaw);
      let go = 1, blockedByYou = false;
      if (r) {
        go = 0; v.v = Math.abs(r.v);
      } else if (v.resting > 0) {
        // Waiting at the end of its road, pulled over on the verge; turns for home once nobody near is watching
        // (or, if you hang about, after half a minute anyway).
        v.resting -= dt; go = 0;
        if (v.resting <= 0 && Math.hypot(me.x - v.x, me.z - v.z) < 70 && v.stay < 30) { v.resting = 2; v.stay += 2; }
        else if (v.resting <= 0) { v.dir = (v.dir * -1) as 1 | -1; v.t = THREE.MathUtils.clamp(v.t, lo(v), hi(v)); v.stay = 0; }
      } else {
        // Queue behind slower traffic on the same side.
        for (const w of vehs) {
          if (w === v || w.free || w.road !== v.road || w.dir !== v.dir) continue;
          const gap = (w.t - v.t) * v.dir - LENGTH[w.kind];
          if (gap > -2 && gap < 14) go = Math.min(go, THREE.MathUtils.clamp((gap - 3) / 9, 0, 1));
        }
        // Stop for anyone (you included), any horse or chariot, standing in its lane just ahead.
        const blocks = (x: number, z: number, r: number) => {
          const dx = x - v.x, dz = z - v.z, a = dx * tx + dz * tz, across = Math.abs(dz * tx - dx * tz);
          return a > -1 && a < 6.5 + r + v.v * 0.8 && across < HALF[v.kind] + r;
        };
        let folk = false;
        for (const p of crowd) {
          if (Math.abs(p.position.x - v.x) > 14 || Math.abs(p.position.z - v.z) > 14) continue;
          if (own.has(p as unknown as THREE.Object3D)) continue;
          if (!blocks(p.position.x, p.position.z, radiusOf(p))) continue;
          go = 0; folk = true;
          // Kept waiting by someone on foot: the driver calls and they step off the road, away from its lane.
          if (v.waited > 1.5 && now - (p.userData.bump ?? -9) > 3 && p.userData.down === undefined) {
            // Away from the lane, in the world (the side of it they're on), then as their own left or right.
            const across = (p.position.z - v.z) * tx - (p.position.x - v.x) * tz, s = across < 0 ? -1 : 1;
            const ry = (p as unknown as THREE.Object3D).rotation.y, right = -tz * s * -Math.cos(ry) + tx * s * Math.sin(ry);
            p.userData.bump = now; p.userData.dodge = (right < 0 ? -1 : 1) * 2.6;
          }
        }
        v.waited = folk ? v.waited + dt : 0;
        for (const b of beasts) if (Math.abs(b.x - v.x) < 14 && Math.abs(b.z - v.z) < 14 && blocks(b.x, b.z, b.r)) go = 0;
        if (youOnFoot && blocks(me.x, me.z, 0.9)) { go = 0; blockedByYou = true; }
        if ((play.driving || play.racing) && driven.some((b) => blocks(b.x, b.z, b.r))) { go = 0; blockedByYou = true; }
      }
      // Held up by you, or waiting at a road end: it pulls over onto the verge (if there's dry ground there), so you
      // can get by; back into its lane once you're past. Not with a flock: the sheep go where they please.
      if (!r && !v.sheep) {
        const want = (v.resting > 0 || v.held > 1.2) && v.racing === undefined ? ASIDE : 0;
        if (want > v.aside) {
          const p = along(v, 0, LANE + 1.2);
          if (dry(p.x, p.z)) v.aside = Math.min(want, v.aside + dt * 1.6);
        } else v.aside = Math.max(want, v.aside - dt * (v.held > 0 ? 0 : 0.8));
      }
      // Its carter, shepherdess or a patrolman knocked flat: it waits for them.
      if (!r && crewOf(v).some((c) => c.obj.userData.down !== undefined)) go = 0;
      // Held up by you: after a moment, they let you know.
      v.held = blockedByYou ? v.held + dt : Math.max(0, v.held - dt * 0.5);
      if (v.held > 1.8 && now - v.shouted > 9) {
        v.shouted = now;
        const who = v.kind === 'cart' ? carters[v.i] : v.kind === 'chariot' ? drivers[v.i] : v.kind === 'patrol' ? guards[v.i * 4] : farmers[v.i];
        speakAs(v.kind === 'flock' ? 'flock' : 'blocked', who.obj as never);
      }
      if (!r) {
        v.v += THREE.MathUtils.clamp(v.cruise * go - v.v, -dt * 6, dt * (v.kind === 'chariot' ? 3 : 1.5));
        v.t += v.v * v.dir * dt;
        if (v.racing) v.t = Math.min(v.t, v.len - END);
        else if (v.resting <= 0 && (v.t > hi(v) || v.t < lo(v))) { v.resting = 8 + Math.random() * 14; v.v = 0; }
      }
      v.spin += (r ? r.v : v.v) * dt;
      // While you drive it, you are what's solid (Player's `driven`), not it.
      const solidFrom = out.length;

      // ---- drawing (and what's solid)
      const hg = horseGait(v.v);
      v.cycle += dt * (v.kind === 'cart' || v.kind === 'chariot' ? hg.rate : v.v / 3.2);
      if (v.kind === 'cart') {
        const k = v.i;
        // The horse in the shafts, the cart behind, the carter walking at the horse's head on the verge side.
        const hs = along(v, 1.8, LANE);
        o.position.set(hs.x, walkY(hs.x, hs.z) + 0.836 * HORSE_SCALE + horseBob(hg.g, v.cycle), hs.z); o.rotation.set(0, hs.yaw, 0); o.scale.setScalar(v.far ? 0 : HORSE_SCALE); o.updateMatrix();
        horse.im.setMatrixAt(nh, o.matrix); horse.cycle.setX(nh, v.cycle); horse.stride.setX(nh, hg.stride); horse.gait.setX(nh, hg.g); nh++;
        out.push({ x: hs.x, z: hs.z, r: 0.55 * M, veh: true });
        const cs = along(v, 7.6, LANE);
        o.position.set(cs.x, walkY(cs.x, cs.z), cs.z); o.rotation.set(0, cs.yaw + Math.PI, 0); o.scale.setScalar(v.far ? 0 : 1); o.updateMatrix();
        cartIm.cart.setMatrixAt(k, o.matrix);
        out.push({ x: cs.x, z: cs.z, r: 1.0 * M, veh: true });
        const back = along(v, 9.6, LANE); out.push({ x: back.x, z: back.z, r: 0.9 * M, veh: true });
        // The load.
        const ly = walkY(cs.x, cs.z) + 0.72 * M;
        const sx = cs.x - Math.sin(cs.yaw) * 1.4, sz = cs.z - Math.cos(cs.yaw) * 1.4;
        o.position.set(sx, ly, sz); o.rotation.set(0, cs.yaw + 0.2, 0); o.scale.setScalar(v.far || k % 2 ? 0 : 1); o.updateMatrix(); cartIm.hay.setMatrixAt(k, o.matrix);
        for (const j of [0, 1]) {
          o.position.set(sx + Math.cos(cs.yaw) * (j ? 0.5 : -0.5) * M, ly, sz - Math.sin(cs.yaw) * (j ? 0.5 : -0.5) * M); o.rotation.set(0, cs.yaw + j * 0.4, 0);
          o.scale.setScalar(v.far || k % 2 === 0 ? 0 : 1); o.updateMatrix(); cartIm.crate.setMatrixAt(k * 2 + j, o.matrix);
        }
        if (v.taken) ownerFigure(v, carters[k], dt, now);
        else if (v.hired) { carters[k].obj.visible = false; carters[k].obj.position.set(1e5, -500, 1e5); }
        else { const cp = along(v, 1.2, LANE + 2.3); walkFigure(carters[k], cp.x, cp.z, cp.yaw, v.v, dt, v.far, now); }
      } else if (v.kind === 'chariot') {
        const k = v.i;
        for (const j of [0, 1]) {
          const hs = along(v, 1.4, LANE + (j ? 0.5 : -0.5) * M);
          o.position.set(hs.x, walkY(hs.x, hs.z) + 0.836 * HORSE_SCALE + horseBob(hg.g, v.cycle), hs.z); o.rotation.set(0, hs.yaw, 0); o.scale.setScalar(v.far ? 0 : HORSE_SCALE); o.updateMatrix();
          horse.im.setMatrixAt(nh, o.matrix); horse.cycle.setX(nh, v.cycle + j * 0.06); horse.stride.setX(nh, hg.stride); horse.gait.setX(nh, hg.g); nh++;
          out.push({ x: hs.x, z: hs.z, r: 0.55 * M, veh: true });
        }
        const cs = along(v, 1.4 + 4.1 * M, LANE), gy = walkY(cs.x, cs.z);
        o.position.set(cs.x, gy, cs.z); o.rotation.set(0, cs.yaw, 0); o.scale.setScalar(v.far ? 0 : 1); o.updateMatrix();
        chariotIm.wood.setMatrixAt(k, o.matrix); chariotIm.paint.setMatrixAt(k, o.matrix);
        out.push({ x: cs.x, z: cs.z, r: 1.0 * M, veh: true });
        const mid = along(v, 1.4 + 2.2 * M, LANE); out.push({ x: mid.x, z: mid.z, r: 0.7 * M, veh: true });
        for (const j of [0, 1]) {
          const side = (j ? WHEEL_X : -WHEEL_X) * M;
          o.position.set(cs.x + Math.cos(cs.yaw) * side, gy + 0.75 * M, cs.z - Math.sin(cs.yaw) * side);
          o.rotation.set(v.spin / (0.75 * M), cs.yaw, 0, 'YXZ'); o.scale.setScalar(v.far ? 0 : 1); o.updateMatrix();
          chariotIm.wheel.setMatrixAt(k * 2 + j, o.matrix);
        }
        const d = drivers[k];
        if (v.taken) ownerFigure(v, d, dt, now);
        else d.obj.visible = !v.far;
        if (!v.far && !v.taken) {
          d.obj.position.set(cs.x, gy + 0.85 * M, cs.z); d.obj.rotation.y = cs.yaw;
          d.mover.play('idle', 0.5); d.mixer.update(dt);
        }
      } else if (v.kind === 'patrol') {
        // Two by two.
        for (let j = 0; j < 4; j++) {
          const ps = along(v, 0.6 + Math.floor(j / 2) * 2.6, LANE + (j % 2 ? 0.85 : -0.85));
          walkFigure(guards[v.i * 4 + j], ps.x, ps.z, ps.yaw, v.v, dt, v.far, now);
        }
      } else if (v.sheep) {
        // The flock ambles ahead of the shepherdess; standing, they graze.
        const fs = along(v, 10, LANE + 0.6);
        walkFigure(farmers[v.i], fs.x, fs.z, fs.yaw, v.v, dt, v.far, now);
        v.sheep.forEach((s, j) => {
          const wob = Math.sin(now * 0.4 + s.seed) * 0.8;
          const p = along(v, s.oz - 2, LANE + s.ox + wob * 0.5);
          const k2 = 1 - Math.exp(-dt * 3);
          s.x += (p.x - s.x) * (s.x === 0 ? 1 : k2); s.z += (p.z - s.z) * (s.z === 0 ? 1 : k2);
          s.yaw = p.yaw + wob * 0.25 + (v.v < 0.3 ? Math.sin(now * 0.2 + s.seed) * 0.9 : 0);
          s.cycle += dt * v.v / 1.6;
          s.graze += ((v.v < 0.3 && Math.sin(now * 0.3 + s.seed) > -0.4 ? 1 : 0) - s.graze) * Math.min(1, dt * 2);
          const n = v.i * SHEEP + j;
          o.position.set(s.x, walkY(s.x, s.z) + Math.abs(Math.sin(s.cycle * Math.PI * 2)) * 0.08 * Math.min(1, v.v), s.z); o.rotation.set(0, s.yaw, 0); o.scale.setScalar(v.far ? 0 : 1); o.updateMatrix();
          sheepIm.im.setMatrixAt(n, o.matrix); sheepIm.cycle.setX(n, s.cycle); sheepIm.graze.setX(n, s.graze);
          out.push({ x: s.x, z: s.z, r: 0.7, veh: true });
        });
      }
      if (r?.on) out.length = solidFrom;
    });
    setBeasts('traffic', out);
    horse.im.instanceMatrix.needsUpdate = true; horse.cycle.needsUpdate = true; horse.stride.needsUpdate = true; horse.gait.needsUpdate = true;
    for (const im of [cartIm.cart, cartIm.hay, cartIm.crate, chariotIm.wood, chariotIm.paint, chariotIm.wheel, sheepIm.im]) im.instanceMatrix.needsUpdate = true;
    sheepIm.cycle.needsUpdate = true; sheepIm.graze.needsUpdate = true;
  });
  useEffect(() => () => setBeasts('traffic', []), []);

  return (
    <group>
      <primitive object={horse.im} />
      <primitive object={cartIm.cart} /><primitive object={cartIm.hay} /><primitive object={cartIm.crate} />
      <primitive object={chariotIm.wood} /><primitive object={chariotIm.paint} /><primitive object={chariotIm.wheel} />
      <primitive object={sheepIm.im} />
      {people.map((p, i) => <primitive key={i} object={p.obj} />)}
    </group>
  );
}

/** The owner of a cart or chariot you took: a moment shaking a fist at you, then off at a run for the town and its
 * guards, then standing about where they got to. */
function ownerFigure(v: Veh, c: { obj: THREE.Object3D; mixer: THREE.AnimationMixer; mover: import('./moves.ts').Mover }, dt: number, now: number) {
  const t = v.taken!, u = c.obj.userData as { down?: number };
  c.obj.visible = Math.hypot(t.x - cam.x, t.z - cam.z) < FIG_FAR;
  if (u.down !== undefined) {
    const k = now - u.down;
    if (k >= 0 && k < DOWN_FOR) { fallen(c, c.mover, k); c.mixer.update(dt); return; }
    u.down = undefined;
  }
  if (t.mode === 'shout') {
    c.mover.play('angry', 0.2);
    if (now - t.at > 2.4) { t.mode = 'run'; t.at = now; }
  } else if (t.mode === 'run') {
    const dx = t.tx - t.x, dz = t.tz - t.z, d = Math.hypot(dx, dz);
    if (d < 5 || now - t.at > 45) t.mode = 'stand';
    else {
      const step = Math.min(d, 8.5 * dt), m = moveBody(t.x, t.z, (dx / d) * step, (dz / d) * step, 0.7);
      t.x = m.x; t.z = m.z;
      let dy = Math.atan2(dx, dz) - t.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); t.yaw += dy * Math.min(1, dt * 8);
      c.mover.play('run', 0.25);
      // Calls out again on the way.
      if (now - t.at > 4 && now - t.at - dt <= 4) speakAs('robbed', c.obj as never);
    }
  } else c.mover.play('idle', 0.4);
  c.obj.position.set(t.x, walkY(t.x, t.z), t.z);
  c.obj.rotation.y = t.yaw;
  c.mixer.update(dt);
}

/** Someone walking with the traffic: placed, facing the way, walking at its pace or standing about. */
const cam = { x: 0, z: 0 }, FIG_FAR = LOW ? 150 : 230, FIG_HALF = 60;
let frameNo = 0;
function walkFigure(c: { obj: THREE.Object3D; mixer: THREE.AnimationMixer; mover: import('./moves.ts').Mover }, x: number, z: number, yaw: number, v: number, dt: number, far: boolean, now: number) {
  const d = Math.hypot(x - cam.x, z - cam.z);
  c.obj.visible = !far && d < FIG_FAR;
  const u = c.obj.userData as { down?: number; owed?: number };
  // Knocked flat by a chariot: down, up, and a piece of their mind, where they fell.
  if (u.down !== undefined) {
    const t = now - u.down;
    if (t >= 0 && t < DOWN_FOR) { fallen(c, c.mover, t); c.mixer.update(dt); return; }
    u.down = undefined; c.mover.play('walk', 0.5);
  }
  c.obj.position.set(x, walkY(x, z), z);
  if (!c.obj.visible) return;
  let dy = yaw - c.obj.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.obj.rotation.y += dy * Math.min(1, dt * 6);
  // Out past the near ground, the walk is stepped every other frame (nobody can tell at that size).
  if (d > FIG_HALF) { u.owed = (u.owed ?? 0) + dt; if ((frameNo & 1) === 0) return; dt = u.owed; }
  u.owed = 0;
  c.mover.play(v > 0.4 ? 'walk' : 'idle', 0.35);
  c.mixer.update(dt * (v > 0.4 ? v / 4.2 : 1));
}
