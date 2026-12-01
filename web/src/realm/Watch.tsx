// The men of the Watch. They come when watch.level says you're wanted: watchmen on foot (one for each step of it),
// and from three steps up, Watch chariots on your tail. They appear out of sight behind you, run you down, and if
// they reach you, you pay (watch.ts). Lose them and they give up and walk off.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { walkY } from './bridges.ts';
import { free, moveBody, setBeasts } from './collide.ts';
import { me, play } from './play.ts';
import { LOW } from './quality.ts';
import { M } from './race.ts';
import { HORSE_SCALE, WHEEL_X, chariotMats, horseBob, horseDepth, horseGait, horseMaterial, rigHorse, useChariotGeo } from './Race.tsx';
import { DOWN_FOR, fallen, useCrowd, useSolid } from './People.tsx';
import { speak, speakAs } from './barks.ts';
import { story } from './missions.ts';
import { LOSE_AFTER, caught, watch } from './watch.ts';
import { sky } from './sky.ts';
import { has } from './shops.ts';

const FOOT = LOW ? 4 : 6, CARS = LOW ? 1 : 2;
/** How many come at each level. At night the Watch is thinner on the ground: one fewer man, one fewer chariot. */
const footAt = (l: number) => { const n = Math.min(FOOT, l === 5 ? FOOT : l); return sky.night > 0.5 && n > 1 ? n - 1 : n; };
const carsAt = (l: number) => { const n = Math.min(CARS, Math.max(0, l - 2)); return sky.night > 0.5 && n > 1 ? n - 1 : n; };
/** Within this far, they can see you (less far in the dark, the rain or the fog). */
const seeing = () => (1 - 0.35 * Math.max(sky.night, sky.rain * 0.6, sky.fog)) * (has('cloak') ? 0.67 : 1);
const SIGHT_DAY = 60, CAR_SIGHT_DAY = 85;
const RUN = 10.5, CAR_TOP = 26;
const CAR_BODY: [number, number][] = [[0, 2.3], [4, 2.1], [8, 1.7]];
const COLOUR = '#26344a';

interface Man { on: boolean; leaving: boolean; x: number; z: number; yaw: number; moved: number; stuck: number }
interface Car { on: boolean; leaving: boolean; x: number; z: number; yaw: number; v: number; gait: number; spin: number; stuck: number }

const fwd = new THREE.Vector3();
/** A clear spot `near`..`near + 18` from you, behind the camera, for one of them to come from. */
function spawnSpot(camera: THREE.Camera, r: number, near: number) {
  camera.getWorldDirection(fwd);
  const back = Math.atan2(-fwd.x, -fwd.z);
  for (let i = 0; i < 24; i++) {
    const a = back + (Math.random() - 0.5) * (i < 16 ? 2.2 : 6.28), d = near + Math.random() * 18;
    const x = me.x + Math.sin(a) * d, z = me.z + Math.cos(a) * d;
    if (free(x, z, r, true)) return [x, z] as const;
  }
  return undefined;
}

export function Watch() {
  const men = useCrowd('/models/soldier.glb', FOOT, 2.2, 1, 'soldier', 'a watchman');
  const drivers = useCrowd('/models/soldier.glb', CARS, 2.1, 1, 'soldier', 'a Watch charioteer');
  useSolid(useMemo(() => men.map((m) => m.obj), [men]));
  const st = useMemo(() => ({
    men: men.map((): Man => ({ on: false, leaving: false, x: 0, z: 0, yaw: 0, moved: 0, stuck: 0 })),
    cars: drivers.map((): Car => ({ on: false, leaving: false, x: 0, z: 0, yaw: 0, v: 0, gait: 0, spin: 0, stuck: 0 })),
    nextSpawn: 0, caught: 0, halted: -99, near: 0,
  }), [men, drivers]);
  useEffect(() => {
    // The Watch's dark blue over their mail.
    const c = new THREE.Color(COLOUR);
    for (const m of [...men, ...drivers]) {
      m.obj.visible = false;
      m.obj.traverse((x) => { const ms = x as THREE.Mesh; if (!ms.isMesh) return; const mt = (ms.material as THREE.MeshStandardMaterial).clone(); mt.color.lerp(c, 0.5); ms.material = mt; });
      Object.assign(m.obj.userData, { canFall: true, watch: true, theirs: 'the Watch' });
    }
    // Out of the way until they're sent for.
    for (const m of men) m.obj.position.set(1e5, -500, 1e5);
  }, [men, drivers]);
  if (import.meta.env.DEV) Object.assign(window, { __watchmen: st });

  // Their chariots: two horses each, the car and wheels in the Watch's colour.
  const horseGltf = useGLTF('/env/horse.glb');
  const chariot = useChariotGeo();
  const kit = useMemo(() => {
    let mesh: THREE.Mesh | undefined;
    horseGltf.scene.updateMatrixWorld(true);
    horseGltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && !mesh) mesh = o as THREE.Mesh; });
    const geo = rigHorse(mesh!.geometry.clone().applyMatrix4(mesh!.matrixWorld));
    const n = CARS * 2, att = () => new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    const cycle = att(), stride = att(), gait = att();
    geo.setAttribute('aCycle', cycle); geo.setAttribute('aStride', stride); geo.setAttribute('aGait', gait);
    const horses = new THREE.InstancedMesh(geo, horseMaterial(mesh!.material as THREE.MeshStandardMaterial), n);
    horses.customDepthMaterial = horseDepth(); horses.castShadow = true; horses.frustumCulled = false;
    for (let i = 0; i < n; i++) horses.setColorAt(i, new THREE.Color(i % 2 ? '#3a302c' : '#4a3c34'));
    const mats = chariotMats(chariot, COLOUR);
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, k: number) => { const im = new THREE.InstancedMesh(g, m, k); im.castShadow = true; im.frustumCulled = false; return im; };
    return { horses, cycle, stride, gait, wood: mk(chariot.car.wood, mats.wood, CARS), paint: mk(chariot.car.paint, mats.paint, CARS), wheel: mk(chariot.wheel, mats.wheel, CARS * 2) };
  }, [horseGltf, chariot]);
  const o = useMemo(() => new THREE.Object3D(), []);
  const solid = useRef<{ x: number; z: number; r: number }[]>([]);
  useEffect(() => () => setBeasts('watch', []), []);

  useFrame(({ camera, clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1), now = clock.elapsedTime;
    const away = play.mode !== 'play' || play.racing || !!play.game;
    const indoors = play.inside >= 0;
    const frozen = play.paused || !!story.talk;
    const lvl = away ? 0 : watch.level;
    // Caught: everyone stands down.
    if (st.caught !== watch.caught) { st.caught = watch.caught; for (const m of st.men) if (m.on) m.leaving = true; for (const c of st.cars) if (c.on) c.leaving = true; }

    // ---- who's out
    const wantMen = footAt(lvl), wantCars = carsAt(lvl);
    let menOut = 0, carsOut = 0;
    st.men.forEach((m) => { if (m.on && !m.leaving) menOut++; });
    st.cars.forEach((c) => { if (c.on && !c.leaving) carsOut++; });
    // Too many for the level now: the spare ones give up.
    for (let i = st.men.length - 1; i >= 0 && menOut > wantMen; i--) if (st.men[i].on && !st.men[i].leaving) { st.men[i].leaving = true; menOut--; }
    for (let i = st.cars.length - 1; i >= 0 && carsOut > wantCars; i--) if (st.cars[i].on && !st.cars[i].leaving) { st.cars[i].leaving = true; carsOut--; }
    // Send for more, one at a time, from behind you (not while you're indoors or busy).
    // Only while they know where you are: once you've slipped out of sight, nobody new finds you by magic.
    const onTrail = watch.unseen < 2.5 || menOut + carsOut === 0 && watch.unseen < 0.5;
    if (!indoors && !frozen && onTrail && now > st.nextSpawn && (menOut < wantMen || carsOut < wantCars)) {
      st.nextSpawn = now + 1.4;
      if (menOut < wantMen) {
        const m = st.men.find((x) => !x.on), p = m && spawnSpot(camera, 1, 46);
        if (m && p) { Object.assign(m, { on: true, leaving: false, x: p[0], z: p[1], yaw: Math.atan2(me.x - p[0], me.z - p[1]), stuck: 0 }); }
      } else {
        const c = st.cars.find((x) => !x.on), p = c && spawnSpot(camera, 4, 70);
        if (c && p) { Object.assign(c, { on: true, leaving: false, x: p[0], z: p[1], yaw: Math.atan2(me.x - p[0], me.z - p[1]), v: 0, stuck: 0 }); }
      }
    }

    // ---- the men on foot
    let seen = false;
    const youSlow = !play.driving || Math.abs(me.speed) < 3;
    st.men.forEach((m, i) => {
      const body = men[i], u = body.obj.userData as { down?: number };
      if (!m.on) { body.obj.visible = false; body.obj.position.set(1e5, -500, 1e5); return; }
      const dx = me.x - m.x, dz = me.z - m.z, d = Math.hypot(dx, dz);
      const cd = Math.hypot(m.x - camera.position.x, m.z - camera.position.z);
      if (m.leaving && cd > 75) { m.on = false; return; }
      if (u.down !== undefined) {
        const t = now - u.down;
        if (t >= 0 && t < DOWN_FOR) { fallen(body, body.mover, t); body.mixer.update(dt); place(body.obj, m); return; }
        u.down = undefined;
      }
      if (!m.leaving && d < SIGHT_DAY * seeing()) seen = true;
      let speed = 0, goal = m.yaw;
      if (frozen) speed = 0;
      else if (m.leaving) { speed = 4; goal = Math.atan2(-dx, -dz); }
      else if (indoors) speed = 0;
      else {
        goal = Math.atan2(dx, dz);
        speed = d > 2.1 ? (d > 8 ? RUN : 6) : 0;
        // Close enough to lay hands on you.
        if (d < (play.driving ? 4.5 : 2.8) && youSlow) caught();
      }
      if (speed > 0) {
        let dy = goal - m.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); m.yaw += dy * Math.min(1, dt * 8);
        const r = moveBody(m.x, m.z, Math.sin(m.yaw) * speed * dt, Math.cos(m.yaw) * speed * dt, 0.75);
        const got = Math.hypot(r.x - m.x, r.z - m.z);
        m.x = r.x; m.z = r.z;
        // Caught on a wall out of your sight a while: he finds another way round (comes back from behind you).
        m.stuck = got < speed * dt * 0.3 ? m.stuck + dt : 0;
        // Left far behind (you rode off), out of sight: he cuts across and comes at you again from behind.
        if (!m.leaving && d > 140 && cd > 80 && watch.unseen < 2.5) m.stuck = 99;
        if (m.stuck > 3 && cd > 45 && !m.leaving && watch.unseen < 2.5) { const p = spawnSpot(camera, 1, 40); if (p) { m.x = p[0]; m.z = p[1]; } m.stuck = 0; }
      }
      body.obj.visible = true;
      place(body.obj, m);
      body.mover.play(speed > 6 ? 'run' : speed > 0 ? 'walk' : 'idle', 0.25);
      body.mixer.update(dt);
    });

    // ---- the chariots
    const out = solid.current; out.length = 0;
    st.cars.forEach((c, i) => {
      const drv = drivers[i];
      const hx = Math.sin(c.yaw), hz = Math.cos(c.yaw);
      const cd = Math.hypot(c.x - camera.position.x, c.z - camera.position.z);
      if (c.on && c.leaving && cd > 110) c.on = false;
      if (!c.on) {
        drv.obj.visible = false;
        o.scale.setScalar(0); o.updateMatrix();
        for (const j of [0, 1]) { kit.horses.setMatrixAt(i * 2 + j, o.matrix); kit.wheel.setMatrixAt(i * 2 + j, o.matrix); }
        kit.wood.setMatrixAt(i, o.matrix); kit.paint.setMatrixAt(i, o.matrix);
        return;
      }
      // Steer for you (or away, giving up); slow into the turns.
      const tx = me.x - (c.x + hx * 8), tz = me.z - (c.z + hz * 8), d = Math.hypot(tx, tz);
      if (!c.leaving && d < CAR_SIGHT_DAY * seeing()) seen = true;
      let goal = Math.atan2(tx, tz);
      if (c.leaving) goal = Math.atan2(-tx, -tz);
      let err = goal - c.yaw; err = Math.atan2(Math.sin(err), Math.cos(err));
      const want = frozen || (indoors && !c.leaving) ? 0 : c.leaving ? 14 : (d > 45 ? CAR_TOP : d > 18 ? 18 : 9) * (Math.abs(err) > 1.1 ? 0.45 : 1);
      c.v += THREE.MathUtils.clamp(want - c.v, -16 * dt, 9 * dt);
      c.yaw += THREE.MathUtils.clamp(err, -1, 1) * 1.7 * Math.min(1, 0.3 + c.v / 8) * dt;
      const nx = Math.sin(c.yaw), nz = Math.cos(c.yaw);
      let fx = nx * c.v * dt, fz = nz * c.v * dt, hit = false;
      for (const [off, rad] of CAR_BODY) {
        const px = c.x + nx * off, pz = c.z + nz * off, r = moveBody(px, pz, fx, fz, rad, false, 'watch');
        if (r.hit) { hit = true; fx = r.x - px; fz = r.z - pz; }
      }
      const got = Math.hypot(fx, fz);
      if (hit && dt > 0) c.v = Math.min(c.v, got / dt);
      c.x += fx; c.z += fz;
      c.stuck = c.v < 2 && want > 5 ? c.stuck + dt : 0;
      if (!c.leaving && d > 220 && cd > 120 && watch.unseen < 2.5) c.stuck = 99;
      if (c.stuck > 3 && cd > 60 && !c.leaving && watch.unseen < 2.5) { const p = spawnSpot(camera, 4, 60); if (p) { c.x = p[0]; c.z = p[1]; c.yaw = Math.atan2(me.x - p[0], me.z - p[1]); } c.stuck = 0; }
      // Run down on foot, or boxed in at a crawl: they have you.
      if (!c.leaving && !frozen && !indoors && d < (play.driving ? 6 : 3.5) && youSlow) caught();

      // Draw it, and make it solid.
      const gy = walkY(c.x + nx * 3, c.z + nz * 3), hg = horseGait(c.v);
      c.gait += dt * hg.rate; c.spin += c.v * dt;
      for (const j of [0, 1]) {
        const side = (j ? 0.5 : -0.5) * M, ax = c.x + nx * 4.1 * M - nz * side, az = c.z + nz * 4.1 * M + nx * side;
        o.position.set(ax, walkY(ax, az) + 0.836 * HORSE_SCALE + horseBob(hg.g, c.gait), az); o.rotation.set(0, c.yaw, 0); o.scale.setScalar(HORSE_SCALE); o.updateMatrix();
        kit.horses.setMatrixAt(i * 2 + j, o.matrix); kit.cycle.setX(i * 2 + j, c.gait + j * 0.06); kit.stride.setX(i * 2 + j, hg.stride); kit.gait.setX(i * 2 + j, hg.g);
      }
      o.position.set(c.x, gy, c.z); o.rotation.set(0, c.yaw, 0); o.scale.setScalar(1); o.updateMatrix();
      kit.wood.setMatrixAt(i, o.matrix); kit.paint.setMatrixAt(i, o.matrix);
      for (const j of [0, 1]) {
        const s = (j ? WHEEL_X : -WHEEL_X) * M;
        o.position.set(c.x + nz * s, gy + 0.75 * M, c.z - nx * s); o.rotation.set(c.spin / (0.75 * M), c.yaw, 0, 'YXZ'); o.updateMatrix();
        kit.wheel.setMatrixAt(i * 2 + j, o.matrix);
      }
      drv.obj.visible = true;
      drv.obj.position.set(c.x, gy + 0.85 * M, c.z); drv.obj.rotation.y = c.yaw;
      drv.mover.play('idle', 0.4); drv.mixer.update(dt);
      for (const [off, rad] of CAR_BODY) out.push({ x: c.x + nx * off, z: c.z + nz * off, r: rad * 0.85 });
    });
    setBeasts('watch', out);
    kit.horses.instanceMatrix.needsUpdate = true; kit.cycle.needsUpdate = true; kit.stride.needsUpdate = true; kit.gait.needsUpdate = true;
    for (const im of [kit.wood, kit.paint, kit.wheel]) im.instanceMatrix.needsUpdate = true;

    // ---- the level falls once they've lost you (twice as fast with a roof over your head)
    if (lvl > 0 && !frozen) {
      if (seen && !indoors) watch.unseen = 0;
      else watch.unseen += dt * (indoors ? 2 : 1);
      if (watch.unseen > LOSE_AFTER(lvl)) { watch.level--; watch.unseen = 0; }
      // The first sight of you: a shout.
      if (seen && now - st.halted > 14) {
        st.halted = now;
        const near = st.men.findIndex((m) => m.on && !m.leaving && Math.hypot(m.x - me.x, m.z - me.z) < SIGHT_DAY * seeing());
        if (near >= 0) speakAs('halt', men[near].obj as never); else speak('halt', 'soldier', { name: 'A Watch charioteer' });
      }
    }
  });

  return (
    <group>
      <primitive object={kit.horses} /><primitive object={kit.wood} /><primitive object={kit.paint} /><primitive object={kit.wheel} />
      {[...men, ...drivers].map((m, i) => <primitive key={i} object={m.obj} />)}
    </group>
  );
}

function place(obj: THREE.Object3D, m: Man) {
  obj.position.set(m.x, walkY(m.x, m.z), m.z);
  obj.rotation.y = m.yaw;
}
