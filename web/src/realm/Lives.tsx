// Townsfolk with lives. Everyone has a home (a real cottage or townhouse in their town), a job and a round they keep:
// out of the door, to their stall or their post, to the well, to the square to gossip, and home again, where they
// go in and stay a while. They find their own way between the buildings.
//
// Only the people near you have full bodies (a pool, handed from one person to the next as you move about). Further
// off they are drawn as one simple standing figure each, all in a single draw per kind; further still, not at all.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { walkY } from './bridges.ts';
import { HOMES } from './Buildings.tsx';
import { marketLayout } from './Market.tsx';
import { CAPITAL, HOUSES, LANDMARKS, yardOf } from './layout.ts';
import { dry, free, moveBody, radiusOf } from './collide.ts';
import { DOWN_FOR, cullable, fallen, gather, notice, rest, unturn, useSolid } from './People.tsx';
import { feel, held } from './react.ts';
import { sky } from './sky.ts';
import { me } from './play.ts';
import { LOW } from './quality.ts';
import { Mover, useMoves, type Move } from './moves.ts';

type Kind = 'peasant-m' | 'peasant-f' | 'soldier';
const KINDS: Kind[] = ['peasant-m', 'peasant-f', 'soldier'];
const SCALE = 2.2;
/** Full bodies within this of the camera (and a little past it, so nobody flickers at the edge). */
const NEAR = LOW ? 65 : 80, KEEP = NEAR + 10;
/** Closer than this a body casts a shadow and moves every frame; further, every other frame and no shadow. */
const CLOSE = 42;
/** Simple figures out to here; nobody beyond. */
const FAR = LOW ? 260 : 420;
const POOL: Record<Kind, number> = LOW ? { 'peasant-m': 7, 'peasant-f': 6, soldier: 2 } : { 'peasant-m': 13, 'peasant-f': 12, soldier: 4 };
/** How many live in the capital, and in each house's town. */
const IN_CAPITAL = LOW ? 28 : 70, IN_TOWN = LOW ? 4 : 10;

/** A place in someone's round: where they stand, which way they face, what they do there and for how long. */
interface Stop { x: number; z: number; face: number; moves: Move[]; stay: [number, number]; inside?: boolean }
interface Path { xs: number[]; zs: number[]; cum: number[]; len: number }
interface Body { kind: Kind; obj: THREE.Object3D; meshes: THREE.Mesh[]; mixer: THREE.AnimationMixer; mover: Mover; mats: THREE.MeshStandardMaterial[]; base: THREE.Color[]; life?: Life; owed: number; shadow: boolean }
interface Life {
  id: number; kind: Kind; tint: THREE.Color; town: number; name: string;
  route: Stop[]; k: number;
  x: number; z: number; yaw: number; speed: number;
  mode: 'at' | 'going' | 'inside'; until: number;
  path?: Path; t: number; lat: number; wait: number; rough?: boolean;
  body?: Body; next: number; d: number;
}

const WHITE = new THREE.Color(1, 1, 1);
function rng(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

// ---------------------------------------------------------------- finding the way between buildings
/** A walkable grid over one town, built a few rows a frame so it never stalls the game. */
class Nav {
  readonly cell = 2; readonly n: number; readonly ok: Uint8Array; row = 0;
  constructor(readonly x0: number, readonly z0: number, size: number) { this.n = Math.ceil(size / this.cell); this.ok = new Uint8Array(this.n * this.n); }
  get ready() { return this.row >= this.n; }
  build(rows: number) {
    for (let r = 0; r < rows && this.row < this.n; r++, this.row++) for (let i = 0; i < this.n; i++) {
      this.ok[this.row * this.n + i] = free(this.x0 + (i + 0.5) * this.cell, this.z0 + (this.row + 0.5) * this.cell, 0.95) ? 1 : 0;
    }
  }
  idx(x: number, z: number) {
    const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell);
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? -1 : j * this.n + i;
  }
  walk(x: number, z: number) { const k = this.idx(x, z); return k >= 0 && this.ok[k] === 1; }
  /** The nearest walkable cell to (x, z). */
  snap(x: number, z: number) {
    const k = this.idx(x, z);
    if (k >= 0 && this.ok[k]) return k;
    const i0 = Math.floor((x - this.x0) / this.cell), j0 = Math.floor((z - this.z0) / this.cell);
    for (let r = 1; r < 8; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const i = i0 + di, j = j0 + dj;
      if (i >= 0 && j >= 0 && i < this.n && j < this.n && this.ok[j * this.n + i]) return j * this.n + i;
    }
    return -1;
  }
  cx(k: number) { return this.x0 + ((k % this.n) + 0.5) * this.cell; }
  cz(k: number) { return this.z0 + (Math.floor(k / this.n) + 0.5) * this.cell; }
  /** Can one walk straight from a to b? */
  clear(ax: number, az: number, bx: number, bz: number) {
    const d = Math.hypot(bx - ax, bz - az), steps = Math.ceil(d / 0.8);
    for (let s = 1; s < steps; s++) if (!this.walk(ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps)) return false;
    return true;
  }
  /** A* over the grid, then pulled tight so the walk is a few straight legs, not a staircase. */
  find(ax: number, az: number, bx: number, bz: number): Path | undefined {
    const s = this.snap(ax, az), g = this.snap(bx, bz);
    if (s < 0 || g < 0) return undefined;
    const N = this.n, cost = new Float32Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1);
    const gx = g % N, gz = Math.floor(g / N);
    const h = (k: number) => { const dx = Math.abs((k % N) - gx), dz = Math.abs(Math.floor(k / N) - gz); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    const heap: number[] = [], f: number[] = [];
    const push = (k: number, v: number) => { heap.push(k); f.push(v); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (f[p] <= f[i]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; [f[p], f[i]] = [f[i], f[p]]; i = p; } };
    const pop = () => {
      const top = heap[0], lk = heap.pop()!, lf = f.pop()!;
      if (heap.length) { heap[0] = lk; f[0] = lf; let i = 0; for (;;) { const a = 2 * i + 1, b = a + 1; let m = i; if (a < heap.length && f[a] < f[m]) m = a; if (b < heap.length && f[b] < f[m]) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; [f[m], f[i]] = [f[i], f[m]]; i = m; } }
      return top;
    };
    cost[s] = 0; push(s, h(s));
    let found = false, guard = 0;
    while (heap.length && guard++ < 40000) {
      const k = pop();
      if (k === g) { found = true; break; }
      const i = k % N, j = Math.floor(k / N);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const nk = nj * N + ni;
        if (!this.ok[nk]) continue;
        if (di && dj && (!this.ok[j * N + ni] || !this.ok[nj * N + i])) continue; // no cutting corners of a house
        const c = cost[k] + (di && dj ? 1.414 : 1);
        if (c < cost[nk]) { cost[nk] = c; from[nk] = k; push(nk, c + h(nk)); }
      }
    }
    if (!found) return undefined;
    const cells: number[] = [];
    for (let k = g; k !== -1; k = from[k]) cells.push(k);
    cells.reverse();
    const xs = [ax], zs = [az];
    let i = 0;
    while (i < cells.length - 1) {
      let j = cells.length - 1;
      while (j > i + 1 && !this.clear(xs[xs.length - 1], zs[zs.length - 1], this.cx(cells[j]), this.cz(cells[j]))) j--;
      xs.push(this.cx(cells[j])); zs.push(this.cz(cells[j])); i = j;
    }
    xs.push(bx); zs.push(bz);
    return toPath(xs, zs);
  }
}
function toPath(xs: number[], zs: number[]): Path {
  const cum = [0];
  for (let i = 1; i < xs.length; i++) cum.push(cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
  return { xs, zs, cum, len: cum[cum.length - 1] };
}
const at = { x: 0, z: 0, tx: 0, tz: 1 };
function pointOn(p: Path, t: number) {
  let i = 1;
  while (i < p.cum.length - 1 && p.cum[i] < t) i++;
  const a = p.cum[i - 1], seg = p.cum[i] - a || 1, u = THREE.MathUtils.clamp((t - a) / seg, 0, 1);
  at.x = p.xs[i - 1] + (p.xs[i] - p.xs[i - 1]) * u; at.z = p.zs[i - 1] + (p.zs[i] - p.zs[i - 1]) * u;
  at.tx = (p.xs[i] - p.xs[i - 1]) / seg; at.tz = (p.zs[i] - p.zs[i - 1]) / seg;
  return at;
}

// ---------------------------------------------------------------- towns, and the people in them
interface Town { id: number; cx: number; cz: number; size: number; nav?: Nav }
const TOWNS: Town[] = [
  { id: -1, cx: CAPITAL.pos[0] + 20, cz: CAPITAL.pos[1] + 10, size: 240 },
  ...HOUSES.map((h) => ({ id: h.id, cx: h.pos[0], cz: h.pos[1] + 4, size: 180 })),
];
const townOf = (id: number) => TOWNS[id + 1];

const TINTS = ['#7a5a3a', '#5d6b45', '#6b4a5a', '#3f5a6e', '#8a7a55', '#6e3f35', '#4b5e5a', '#9a8a70', '#55473a', '#704f2f'];
const FIRST_F = ['Agnes', 'Maud', 'Edith', 'Joan', 'Alys', 'Mabel', 'Isolde', 'Cecily', 'Rohese', 'Emma', 'Avice', 'Sabine'];
const FIRST_M = ['Wat', 'Hob', 'Piers', 'Ralf', 'Gib', 'Hugh', 'Tom', 'Osric', 'Roger', 'Geoff', 'Odo', 'Simkin'];
const JOB_NAME: Record<string, string> = { keeper: 'a stallholder', shopper: 'a townsman', idler: 'a townsman', guard: 'a guard of the town' };

/** Everyone's round, made once the town, the market and the forest are all in place. */
function makeLives(): Life[] {
  const mk = marketLayout();
  if (!mk) return [];
  const rnd = rng(9173);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const stalls = [...mk.P['stall-red'], ...mk.P['stall-blue'], ...mk.P['stall-green']];
  const wells = mk.P.well;
  const near = (t: Town, x: number, z: number) => Math.abs(x - t.cx) < t.size / 2 - 6 && Math.abs(z - t.cz) < t.size / 2 - 6;
  const lives: Life[] = [];
  let id = 0;
  for (const town of TOWNS) {
    const capital = town.id < 0;
    // Front doors that open onto clear ground.
    const homes = HOMES.filter((h) => near(town, h.x, h.z)).map((h) => {
      const fx = Math.sin(h.ry), fz = Math.cos(h.ry), x = h.x + fx * (h.sz / 2 + 1.5), z = h.z + fz * (h.sz / 2 + 1.5);
      return { x, z, face: h.ry + Math.PI };
    }).filter((d) => free(d.x, d.z, 0.9));
    const myStalls = stalls.filter((s) => near(town, s.x, s.z));
    const myWells = wells.filter((w) => near(town, w.x, w.z));
    if (!homes.length || (!myStalls.length && !myWells.length)) continue;
    // Behind the counter, facing out; and in front of it, facing in. A stall faces its square (ry points at it).
    const keeperAt = (s: (typeof stalls)[number]): Stop => ({ x: s.x - Math.sin(s.ry) * (s.sz / 2 + 1.1), z: s.z - Math.cos(s.ry) * (s.sz / 2 + 1.1), face: s.ry, moves: ['talk', 'idle', 'chat', 'idle2', 'talk'], stay: [70, 130] });
    const buyerAt = (s: (typeof stalls)[number], side: number): Stop => {
      const ox = Math.cos(s.ry) * side * 1.2, oz = -Math.sin(s.ry) * side * 1.2;
      return { x: s.x + Math.sin(s.ry) * (s.sz / 2 + 1.3) + ox, z: s.z + Math.cos(s.ry) * (s.sz / 2 + 1.3) + oz, face: s.ry + Math.PI, moves: ['chat', 'idle', 'talk', 'idle2'], stay: [12, 26] };
    };
    const wellAt = (w: (typeof wells)[number], slot: number): Stop => {
      const a = slot * 2.1, x = w.x + Math.sin(a) * 3.1, z = w.z + Math.cos(a) * 3.1;
      return { x, z, face: a + Math.PI, moves: ['drink', 'idle', 'idle2'], stay: [10, 20] };
    };
    // Gossip rings: a few people stand round a spot facing in, each in their own place.
    const centre = capital ? LANDMARKS[4].pos : (myWells[0] ? [myWells[0].x, myWells[0].z] : [myStalls[0].x, myStalls[0].z]);
    const rings: [number, number][] = [];
    for (let i = 0; i < 40 && rings.length < (capital ? 7 : 2); i++) {
      const a = rnd() * Math.PI * 2, r = capital ? 19 + rnd() * 5 : 12 + rnd() * 6, x = centre[0] + Math.sin(a) * r, z = centre[1] + Math.cos(a) * r;
      if (free(x, z, 2.4) && !rings.some(([px, pz]) => Math.hypot(px - x, pz - z) < 7)) rings.push([x, z]);
    }
    if (capital) for (const w of myWells) rings.push([w.x + 6, w.z]);
    const ringAt = (n: number, slot: number): Stop => {
      const [x, z] = rings[n % rings.length], a = (slot % 4) * (Math.PI / 2) + n;
      return { x: x + Math.sin(a) * 1.5, z: z + Math.cos(a) * 1.5, face: a + Math.PI, moves: ['chat', 'talk', 'idle2', 'chat', 'idle'], stay: [28, 60] };
    };
    const count = capital ? IN_CAPITAL : IN_TOWN;
    let keepers = 0;
    for (let i = 0; i < count; i++) {
      const soldier = i % 10 === 9;
      const kind: Kind = soldier ? 'soldier' : i % 2 ? 'peasant-f' : 'peasant-m';
      const home = { ...pick(homes), moves: [] as Move[], stay: [18, 45] as [number, number], inside: true };
      let job: string, route: Stop[];
      const w1 = myWells.length ? wellAt(pick(myWells), i) : undefined;
      const ring = rings.length ? ringAt(i % rings.length, Math.floor(i / rings.length)) : undefined;
      if (soldier) {
        // A guard keeps a beat: the keep's yard (or the Mint) and the well, a word at a stall now and then.
        job = 'guard';
        const [yx, yz] = capital ? [LANDMARKS[4].pos[0] + 14, LANDMARKS[4].pos[1] + 22] : yardOf(HOUSES[town.id]);
        const post: Stop = { x: yx, z: yz, face: Math.atan2(town.cx - yx, town.cz - yz), moves: ['guard', 'idle', 'guard', 'idle2'], stay: [35, 70] };
        const post2: Stop = w1 ? { ...w1, moves: ['guard', 'idle2'], stay: [25, 45] } : post;
        route = [post, post2, ...(myStalls.length ? [buyerAt(pick(myStalls), -1)] : []), post2];
      } else if (keepers < myStalls.length && i % 3 === 0) {
        job = 'keeper';
        const s = myStalls[keepers++];
        route = [home, keeperAt(s), ...(w1 ? [w1] : []), keeperAt(s), ...(ring ? [ring] : [])];
      } else if (myStalls.length && i % 3 === 1) {
        job = 'shopper';
        route = [home, buyerAt(pick(myStalls), i % 2 ? 1 : -1), buyerAt(pick(myStalls), i % 2 ? -1 : 1), ...(w1 ? [w1] : []), ...(ring ? [ring] : [])];
      } else {
        job = 'idler';
        route = [home, ...(ring ? [ring] : []), ...(w1 ? [w1] : []), ...(rings.length > 1 ? [ringAt((i + 3) % rings.length, i)] : [])];
      }
      route = route.filter((s) => dry(s.x, s.z));
      if (route.length < 2) continue;
      const k = Math.floor(rnd() * route.length), s = route[k];
      lives.push({
        id: id++, kind, tint: new THREE.Color(pick(TINTS)), town: town.id,
        name: soldier ? JOB_NAME.guard : `${pick(kind === 'peasant-f' ? FIRST_F : FIRST_M)}, ${kind === 'peasant-f' && job !== 'keeper' ? 'a townswoman' : JOB_NAME[job]}`,
        route, k, x: s.x, z: s.z, yaw: s.face, speed: 3.3 + rnd() * 1.1,
        mode: s.inside ? 'inside' : 'at', until: 0, t: 0, lat: 0, wait: 0, next: 0, d: Infinity,
      });
    }
  }
  return lives;
}

// ---------------------------------------------------------------- the far figures
/** One kind's figure frozen mid-stride, as plain meshes: drawn instanced for everyone too far off for a full body. */
function bake(src: THREE.Object3D, clip: THREE.AnimationClip | undefined) {
  const o = cloneSkinned(src);
  const mixer = new THREE.AnimationMixer(o);
  if (clip) { const a = mixer.clipAction(clip); a.play(); a.time = clip.duration * 0.2; mixer.update(0); }
  o.updateMatrixWorld(true);
  const parts: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
  const v = new THREE.Vector3();
  o.traverse((x) => {
    const m = x as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    const src = m.geometry, pos = src.attributes.position, n = pos.count, out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld); out.set([v.x, v.y, v.z], i * 3); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
    if (src.attributes.uv) geo.setAttribute('uv', src.attributes.uv);
    if (src.index) geo.setIndex(src.index);
    geo.computeVertexNormals();
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material).clone() as THREE.MeshStandardMaterial;
    parts.push({ geo, mat });
  });
  return parts;
}

// ---------------------------------------------------------------- the townsfolk
export function Lives() {
  const gltfs = { 'peasant-m': useGLTF('/models/peasant-m.glb'), 'peasant-f': useGLTF('/models/peasant-f.glb'), soldier: useGLTF('/models/soldier.glb') };
  const clips = useMoves();
  const lives = useRef<Life[]>([]);
  const ready = useRef(false);

  // The pool of full bodies, per kind.
  const bodies = useMemo(() => KINDS.flatMap((kind) => {
    const g = gltfs[kind];
    return Array.from({ length: POOL[kind] }, (): Body => {
      const obj = cloneSkinned(g.scene);
      obj.scale.setScalar(SCALE);
      const mats: THREE.MeshStandardMaterial[] = [], meshes: THREE.Mesh[] = [];
      obj.traverse((x) => {
        const m = x as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = true; cullable(m, obj); meshes.push(m);
        m.material = (Array.isArray(m.material) ? m.material : [m.material]).map((mt) => { const c = (mt as THREE.MeshStandardMaterial).clone(); mats.push(c); return c; }) as unknown as THREE.Material;
        if ((m.material as unknown as THREE.Material[]).length === 1) m.material = (m.material as unknown as THREE.Material[])[0];
      });
      Object.assign(obj.userData, { kind: kind === 'soldier' ? 'soldier' : kind === 'peasant-f' ? 'woman' : 'man', head: obj.getObjectByName('Head'), canFall: true });
      obj.visible = false; obj.position.set(1e5, -1e3, 1e5);
      const mixer = new THREE.AnimationMixer(obj);
      let walk: THREE.AnimationAction | undefined;
      if (g.animations[0]) { walk = mixer.clipAction(g.animations[0]); walk.play(); }
      const mover = new Mover(mixer, obj, clips, walk);
      return { kind, obj, meshes, mixer, mover, mats, base: mats.map((m) => m.color.clone()), owed: 0, shadow: true };
    });
  }), [gltfs['peasant-m'], gltfs['peasant-f'], gltfs.soldier, clips]); // eslint-disable-line react-hooks/exhaustive-deps

  // The far figures: one instanced mesh per part per kind.
  const far = useMemo(() => KINDS.map((kind) => bake(gltfs[kind].scene, gltfs[kind].animations[0]).map(({ geo, mat }) => {
    const im = new THREE.InstancedMesh(geo, mat, LOW ? 70 : 160);
    im.count = 0; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.setColorAt(0, new THREE.Color());
    return im;
  })), [gltfs['peasant-m'], gltfs['peasant-f'], gltfs.soldier]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { for (const list of far) for (const im of list) { im.geometry.dispose(); im.dispose(); } }, [far]);

  useSolid(useMemo(() => bodies.map((b) => b.obj), [bodies]));
  useEffect(() => () => { for (const l of lives.current) l.body = undefined; }, [bodies]);

  const m4 = useMemo(() => new THREE.Matrix4(), []), q = useMemo(() => new THREE.Quaternion(), []), sc = useMemo(() => new THREE.Vector3(SCALE, SCALE, SCALE), []);
  const pv = useMemo(() => new THREE.Vector3(), []), up = useMemo(() => new THREE.Vector3(0, 1, 0), []), white = useMemo(() => new THREE.Color(), []);
  const tick = useRef(0);

  useFrame(({ camera, clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1), now = clock.elapsedTime;
    // Wait for the town and the market to be laid out, then make everyone.
    if (!ready.current) {
      if (!HOMES.length || !marketLayout()) return;
      lives.current = makeLives(); ready.current = true;
      for (const l of lives.current) l.until = now + Math.random() * l.route[l.k].stay[1];
      if (import.meta.env.DEV) Object.assign(window, { __lives: lives.current });
    }
    const cx = camera.position.x, cz = camera.position.z;
    // Lay out the ways through the towns near you, a few rows a frame.
    for (const t of TOWNS) {
      if (Math.hypot(t.cx - cx, t.cz - cz) > FAR + t.size) continue;
      t.nav ??= new Nav(t.cx - t.size / 2, t.cz - t.size / 2, t.size);
      if (!t.nav.ready) { t.nav.build(6); break; }
    }
    const hz = gather(now);

    // Everyone's round goes on, near or far.
    for (const l of lives.current) {
      l.d = Math.hypot(l.x - cx, l.z - cz);
      if (l.mode !== 'going') {
        if (now < l.until) continue;
        // After dark most folk go home and stay in (a few night owls and the guards stay out).
        if (sky.night > 0.5 && l.kind !== 'soldier' && l.id % 5 !== 0) {
          if (l.k === 0) { l.until = now + 6 + Math.random() * 6; continue; }
          l.k = l.route.length - 1;
        }
        // Time to move on: out of the door (if in), off to the next place.
        l.k = (l.k + 1) % l.route.length;
        const to = l.route[l.k], nav = townOf(l.town).nav;
        l.path = nav?.ready ? nav.find(l.x, l.z, to.x, to.z) : undefined;
        if (!l.path) { l.path = toPath([l.x, to.x], [l.z, to.z]); l.rough = true; } else l.rough = false;
        l.t = 0; l.wait = 0; l.mode = 'going';
        continue;
      }
      // Set off before the way through town was known: now it is, so find it.
      const nav = townOf(l.town).nav;
      if (l.rough && nav?.ready) { const to = l.route[l.k]; const f = nav.find(l.x, l.z, to.x, to.z); if (f) { l.path = f; l.t = 0; } l.rough = false; }
      const p = l.path!;
      const u = l.body?.obj.userData as { down?: number; bump?: number; dodge?: number } | undefined;
      if (u?.down !== undefined || (u && held(u as never, now))) continue; // lying in the road, or diving, cheering or glaring: the round waits
      // Folk near you mind what's in their way: they stop short of you, a horse or a chariot, and wait.
      let go = 1;
      if (l.body && l.d < 40) {
        pointOn(p, l.t);
        for (const h of hz) {
          const dx = h.x - l.x, dz = h.z - l.z, along = dx * at.tx + dz * at.tz, across = Math.abs(dz * at.tx - dx * at.tz);
          if (along > 0 && along < h.r + 2.4 && across < h.r + 0.9) go = 0;
        }
        l.wait = go ? 0 : l.wait + dt;
        if (l.wait > 6) { go = 1; l.lat = l.lat > 0 ? -1.4 : 1.4; } // given up waiting: round it
      }
      l.t = Math.min(p.len, l.t + l.speed * dt * go);
      pointOn(p, l.t);
      // Keep to the right of anyone coming the other way.
      let want = 0;
      if (l.body) for (const o of lives.current) {
        if (o === l || !o.body || o.mode === 'inside' || Math.abs(o.x - l.x) > 3 || Math.abs(o.z - l.z) > 3) continue;
        const dx = o.x - l.x, dz = o.z - l.z;
        if (dx * at.tx + dz * at.tz > 0 && Math.abs(dz * at.tx - dx * at.tz) < 1.3) want = 1.1;
      }
      if (Math.abs(l.lat) > 1.2 && l.wait > 0) want = l.lat;
      l.lat += THREE.MathUtils.clamp(want - l.lat, -dt * 2, dt * 2);
      let nx = at.x - at.tz * l.lat, nz = at.z + at.tx * l.lat;
      if (l.body) {
        // Never through a wall, and a leap aside from a chariot bearing down.
        if (u?.dodge && now - (u.bump ?? -9) < 0.9) { nx = l.x - at.tz * Math.sign(u.dodge) * 8 * dt; nz = l.z + at.tx * Math.sign(u.dodge) * 8 * dt; }
        const m = moveBody(l.x, l.z, nx - l.x, nz - l.z, radiusOf(l.body.obj) * 0.8);
        nx = m.x; nz = m.z;
      }
      const mx = nx - l.x, mz = nz - l.z;
      if (mx * mx + mz * mz > 1e-6) { const want2 = Math.atan2(mx, mz); let dy = want2 - l.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); l.yaw += dy * Math.min(1, dt * 8); }
      l.x = nx; l.z = nz;
      if (l.t >= p.len - 0.05) {
        // Arrived.
        const s = l.route[l.k];
        l.mode = s.inside ? 'inside' : 'at'; l.lat = 0;
        l.until = now + s.stay[0] + Math.random() * (s.stay[1] - s.stay[0]);
        l.next = 0;
      }
    }

    // Hand the full bodies to whoever is nearest (a few times a second).
    if (++tick.current % 6 === 0) {
      for (const b of bodies) {
        const l = b.life;
        if (l && (l.d > KEEP || l.mode === 'inside') && (b.obj.userData.down === undefined)) {
          l.body = undefined; b.life = undefined;
          b.obj.visible = false; b.obj.position.set(1e5, -1e3, 1e5);
        }
      }
      const want = lives.current.filter((l) => !l.body && l.mode !== 'inside' && l.d < NEAR).sort((a, b) => a.d - b.d);
      for (const l of want) {
        const b = bodies.find((x) => x.kind === l.kind && !x.life);
        if (!b) continue;
        b.life = l; l.body = b;
        b.mats.forEach((m, i) => m.color.copy(b.base[i]).lerp(l.tint, 0.3));
        // What they remember of you is theirs, not the body's (react.ts keys memory on `self`).
        Object.assign(b.obj.userData, { name: l.name, down: undefined, self: l, dive: undefined, feel: undefined, met: undefined, cheered: undefined });
        b.obj.visible = true;
        b.obj.position.set(l.x, walkY(l.x, l.z), l.z); b.obj.rotation.y = l.yaw;
        b.mover.play(l.mode === 'going' ? 'walk' : l.route[l.k].moves[0] ?? 'idle', 0, false, Math.random());
        l.next = now + 4 + Math.random() * 8;
        b.mixer.update(0);
      }
    }

    // The full bodies: where their life is, doing what it's doing.
    const odd = tick.current % 2 === 1;
    for (const b of bodies) {
      const l = b.life;
      if (!l) continue;
      // Near: a shadow, and posed every frame. Further off: neither (nobody can tell at that distance).
      const near = l.d < CLOSE;
      if (near !== b.shadow) { b.shadow = near; for (const m of b.meshes) m.castShadow = near; }
      const pose = (step: number) => { b.owed += step; if (near || odd) { b.mixer.update(b.owed); b.owed = 0; } };
      const u = b.obj.userData as { down?: number };
      if (u.down !== undefined) {
        const t = now - u.down;
        if (t < DOWN_FOR && t >= 0) { fallen(b, b.mover, t); pose(dt); continue; }
        u.down = undefined;
      }
      // Diving clear of a chariot, cheering you by or shaking a fist at you: that, not their round, facing you.
      if (feel(b.obj, b.mover, now)) {
        if ((b.obj.userData as { feel?: unknown }).feel) { let dy = Math.atan2(me.x - l.x, me.z - l.z) - l.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); l.yaw += dy * Math.min(1, dt * 5); }
        l.next = 0;
        pose(dt);
        b.obj.position.set(l.x, walkY(l.x, l.z), l.z); b.obj.rotation.y = l.yaw;
        continue;
      }
      const close = l.d < 16;
      if (close) unturn(b.obj);
      if (l.mode === 'going') {
        const moving = l.wait === 0;
        b.mover.play(moving ? 'walk' : 'idle', 0.3);
        pose(dt * (moving ? l.speed / 4.2 : 1));
      } else {
        // At a stop: turn to face the right way, then do the things one does there, one after another.
        const s = l.route[l.k];
        let dy = s.face - l.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); l.yaw += dy * Math.min(1, dt * 4);
        if (b.mover.currentMove === 'walk' || now > l.next) {
          b.mover.play(s.moves[Math.floor(Math.random() * s.moves.length)] ?? 'idle', 0.6, false, Math.random() * 0.5);
          l.next = now + 6 + Math.random() * 8;
        }
        pose(dt);
      }
      b.obj.position.set(l.x, walkY(l.x, l.z), l.z);
      b.obj.rotation.y = l.yaw;
      if (close) { rest(b.obj); notice(b.obj, now, dt); }
    }

    // The far figures.
    KINDS.forEach((kind, ki) => {
      const list = far[ki];
      if (!list.length) return;
      let n = 0;
      const cap = list[0].instanceMatrix.count;
      for (const l of lives.current) {
        if (l.kind !== kind || l.body || l.mode === 'inside' || l.d > FAR || n >= cap) continue;
        pv.set(l.x, walkY(l.x, l.z), l.z);
        m4.compose(pv, q.setFromAxisAngle(up, l.yaw), sc);
        white.copy(l.tint).lerp(WHITE, 0.7);
        for (const im of list) { im.setMatrixAt(n, m4); im.setColorAt(n, white); }
        n++;
      }
      for (const im of list) { im.count = n; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    });
  });

  return (
    <group>
      {bodies.map((b, i) => <primitive key={i} object={b.obj} />)}
      {far.flat().map((im, i) => <primitive key={`f${i}`} object={im} />)}
    </group>
  );
}
