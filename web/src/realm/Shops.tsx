// The tavern, the smithy and the shop: their signs and doors in every town, and the three rooms inside.
// Outside: a painted board on an iron bracket over the door (a tankard, an anvil, a sack of coin), a lamp beside it
// that's lit from dusk, and a warm ring on the step to walk into. Inside, built like the halls in the room's own
// frame (x across, z toward the door, y up) off the map:
//   tavern  low beams, a long bar with the keeper behind it and casks racked to the ceiling, a hearth, tables with
//           drinkers on their feet, a stair up to the beds;
//   smithy  stone walls, the forge glowing red under its hood at the back, the anvil on its stump, the quench trough,
//           tools and horseshoes on the walls;
//   shop    shelves of jars, cloth and boxes round the walls, the counter with the keeper behind it, a cloak on a stand
//           and sacks by the door.
// The windows show the day outside, or the night once it falls.
import { Suspense, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { tri } from './materials.ts';
import { useSurfaces } from './surfaces.ts';
import { addBox, addCircle } from './collide.ts';
import { Props, type Place } from './Props.tsx';
import { Embers, FireLight, Flames, type FlameSpot } from './fire.tsx';
import { MOODS, SHOP, SHOP_ROOM, SMITHY, SMITHY_ROOM, TAVERN, TAVERN_ROOM, type Room } from './rooms.ts';
import { Dust, Standing, T, block, masonry, merge, paint, rng, wall } from './Hall.tsx';
import { M } from './race.ts';
import { play, usePlay } from './play.ts';
import { placeShops, shops, tavernCheer, tickGoods, type Shop, type ShopKind } from './shops.ts';
import { sky } from './sky.ts';
import type { Move } from './moves.ts';

type G = THREE.BufferGeometry;
interface Win { wall: 'w' | 'e'; at: number; width: number; y0: number; y1: number }

// ======================================================================= outside

/** `?noshops` leaves them out (for checking what they cost). */
const NO_SHOPS = new URLSearchParams(location.search).has('noshops');

export function ShopSigns() {
  const [ready, setReady] = useState(false);
  useFrame((_, dt) => {
    if (!ready) { if (placeShops()) setReady(true); return; }
    tickGoods(Math.min(dt, 0.1));
  });
  if (!ready || NO_SHOPS) return null;
  return <Signs />;
}

/** The painted board: the place's mark on a dark ground, its name under it. */
function boardTexture(s: Shop) {
  const c = document.createElement('canvas'); c.width = 384; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2c1d12'; g.fillRect(0, 0, 384, 256);
  g.strokeStyle = '#c9a24a'; g.lineWidth = 8; g.strokeRect(10, 10, 364, 236);
  g.fillStyle = '#e9d6a8'; g.strokeStyle = '#e9d6a8'; g.lineWidth = 9; g.lineCap = 'round'; g.lineJoin = 'round';
  g.save(); g.translate(192, 104);
  if (s.kind === 'tavern') {
    // A tankard with a head of foam.
    g.fillRect(-34, -38, 62, 82);
    g.beginPath(); g.arc(30, 4, 22, -Math.PI / 2, Math.PI / 2); g.stroke();
    g.fillStyle = '#fff6e0';
    for (const [x, r] of [[-24, 15], [-4, 18], [18, 14]]) { g.beginPath(); g.arc(x, -40, r, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#2c1d12'; g.fillRect(-26, -20, 8, 56); g.fillRect(-6, -20, 8, 56); g.fillRect(14, -20, 8, 56);
  } else if (s.kind === 'smithy') {
    // An anvil.
    g.beginPath(); g.moveTo(-70, -30); g.lineTo(52, -30); g.quadraticCurveTo(80, -28, 92, -14); g.lineTo(40, -10); g.lineTo(28, 6);
    g.lineTo(28, 22); g.lineTo(52, 44); g.lineTo(-52, 44); g.lineTo(-28, 22); g.lineTo(-28, 6); g.lineTo(-44, -10); g.lineTo(-70, -12); g.closePath(); g.fill();
    // and a hammer over it.
    g.save(); g.rotate(-0.6); g.fillRect(-6, -96, 12, 58); g.fillRect(-26, -112, 52, 22); g.restore();
  } else {
    // A sack of coin.
    g.beginPath(); g.moveTo(-18, -40); g.quadraticCurveTo(-64, 0, -52, 32); g.quadraticCurveTo(-40, 50, 0, 50); g.quadraticCurveTo(40, 50, 52, 32);
    g.quadraticCurveTo(64, 0, 18, -40); g.closePath(); g.fill();
    g.fillRect(-24, -52, 48, 12);
    g.fillStyle = '#2c1d12'; g.font = '900 56px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('¢', 0, 12);
  }
  g.restore();
  g.fillStyle = '#f3e4bf'; g.font = '700 30px "Cinzel", Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 30;
  while (g.measureText(s.name).width > 340 && size > 18) { size -= 2; g.font = `700 ${size}px "Cinzel", Georgia, serif`; }
  g.fillText(s.name, 192, 218);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const SHOW = 160;
function Signs() {
  const p = usePlay();
  const iron = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1f1c1a', metalness: 0.6, roughness: 0.5 }), []);
  const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#5a4a34', emissive: new THREE.Color('#ffb25a'), emissiveIntensity: 0, roughness: 0.3 }), []);
  const ring = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.55, depthWrite: false }), []);
  const boards = useMemo(() => shops.list.map((s) => new THREE.MeshStandardMaterial({ map: boardTexture(s), roughness: 0.85, side: THREE.DoubleSide })), []);
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(({ camera }) => {
    glass.emissiveIntensity = sky.lamps * 3.2;
    const out = play.inside < 0;
    shops.list.forEach((s, i) => {
      const g = refs.current[i];
      if (g) g.visible = out && Math.hypot(camera.position.x - s.x, camera.position.z - s.z) < SHOW;
    });
  });
  return (
    <group>
      {shops.list.map((s, i) => (
        <group key={`${s.kind}${s.town}`} ref={(g) => { refs.current[i] = g; }} position={[s.x, s.y, s.z]} rotation-y={s.face}>
          {/* The bracket out from the wall, the board hanging from it on two rings. */}
          <mesh material={iron} position={[1.6, 4.6, 1.1]}><boxGeometry args={[0.12, 0.12, 2.2]} /></mesh>
          <mesh material={iron} position={[1.6, 4.1, 0.35]} rotation-x={0.75}><boxGeometry args={[0.08, 0.08, 1.4]} /></mesh>
          {[0.45, 1.75].map((z) => <mesh key={z} material={iron} position={[1.6, 4.4, z]}><boxGeometry args={[0.04, 0.4, 0.04]} /></mesh>)}
          <mesh material={boards[i]} position={[1.6, 3.55, 1.1]} rotation-y={Math.PI / 2}><planeGeometry args={[1.9, 1.27]} /></mesh>
          {/* The lamp on the other side of the door. */}
          <mesh material={iron} position={[-1.7, 2.9, 0.25]}><boxGeometry args={[0.08, 0.08, 0.5]} /></mesh>
          <mesh material={glass} position={[-1.7, 2.62, 0.5]}><boxGeometry args={[0.32, 0.46, 0.32]} /></mesh>
          <mesh material={iron} position={[-1.7, 2.92, 0.5]}><coneGeometry args={[0.26, 0.2, 4]} /></mesh>
          {p.mode === 'play' && <mesh material={ring} rotation-x={-Math.PI / 2} position={[0, 0.5, 3]}><ringGeometry args={[1.5, 1.8, 36]} /></mesh>}
        </group>
      ))}
    </group>
  );
}

// ======================================================================= inside

export function ShopWorld() {
  const p = usePlay();
  const s = shops.at;
  if (!s) return null;
  const room = p.inside === TAVERN ? TAVERN_ROOM : p.inside === SMITHY ? SMITHY_ROOM : SHOP_ROOM;
  return (
    <Suspense fallback={null}>
      <group position={[room.x, 0, room.z]}>
        <Shell room={room} />
      </group>
      <Folk key={`${s.kind}${s.town}`} room={room} shop={s} />
    </Suspense>
  );
}

const registered = new Set<number>();
function walls(r: Room, solids: [number, number, number, number, number][]) {
  if (registered.has(r.house)) return;
  registered.add(r.house);
  const X = r.x, Z = r.z;
  addBox(X - r.w / 2 - T / 2, Z, T * 2, r.d + 4, 0);
  addBox(X + r.w / 2 + T / 2, Z, T * 2, r.d + 4, 0);
  addBox(X, Z - r.d / 2 - T / 2, r.w + 4, T * 2, 0);
  const half = (r.w - 3.2) / 2;
  addBox(X - 1.6 - half / 2, Z + r.d / 2 + T / 2, half, T * 2, 0);
  addBox(X + 1.6 + half / 2, Z + r.d / 2 + T / 2, half, T * 2, 0);
  addBox(X, Z + r.d / 2 + 3, 5, 2, 0); // behind the doorway
  for (const [x, z, w, d, ry] of solids) {
    if (w < 0) addCircle(X + x, Z + z, -w);
    else addBox(X + x, Z + z, w, d, ry);
  }
}

/** What's built in each room: geometry by material, flames, lights, windows, solids, props. */
function build(r: Room) {
  const rnd = rng(500 + r.house * 71);
  const stone: G[] = [], wood: G[] = [], plaster: G[] = [], dark: G[] = [], floor: G[] = [], iron: G[] = [], cloth: G[] = [], gold: G[] = [], glow: G[] = [];
  const flames: FlameSpot[] = [], lights: [number, number, number, number][] = [];
  const solids: [number, number, number, number, number][] = [];
  const barrels: Place[] = [], crates: Place[] = [];
  const W = r.w, D = r.d, H = r.h;
  const smithy = r.hall === 'smithy';
  const beam = r.beam;

  // ---- the walls: plaster between timbers (tavern, shop) or rough stone (smithy), small windows down the west side.
  const wins: Win[] = smithy ? [{ wall: 'w', at: 2, width: 1.8, y0: 2.6, y1: 4.6 }]
    : [{ wall: 'w', at: -D / 4, width: 1.8, y0: 1.9, y1: 4.2 }, { wall: 'w', at: D / 4 - 1, width: 1.8, y0: 1.9, y1: 4.2 }];
  const wallList = smithy ? stone : plaster;
  wall(D, H, -W / 2 - T / 2, 0, false, wins.filter((o) => o.wall === 'w'), r.wall, rnd, wallList);
  wall(D, H, W / 2 + T / 2, 0, false, [], r.wall, rnd, wallList);
  wall(W, H, 0, -D / 2 - T / 2, true, [], r.wall, rnd, wallList);
  wall(W, H, 0, D / 2 + T / 2, true, [{ at: 0, width: 3.2, y0: 0, y1: 4.4 }], r.wall, rnd, wallList);
  // The door frame.
  for (const s of [-1, 1]) wood.push(block(0.35, 4.4, T + 0.3, s * 1.75, 0, D / 2 + T / 2, beam, 0.04, rnd));
  wood.push(block(3.9, 0.4, T + 0.3, 0, 4.4, D / 2 + T / 2, beam, 0.04, rnd));
  if (!smithy) {
    // Timber framing on the inside faces: posts, a sill and a top plate, a brace now and then.
    for (const s of [-1, 1]) {
      for (let z = -D / 2 + 0.2; z <= D / 2; z += 3.2) wood.push(block(0.3, H, 0.3, s * (W / 2 - 0.15), 0, z, beam, 0.06, rnd));
      wood.push(block(0.32, 0.35, D, s * (W / 2 - 0.16), 0, 0, beam, 0.05, rnd));
      wood.push(block(0.32, 0.35, D, s * (W / 2 - 0.16), H - 0.9, 0, beam, 0.05, rnd));
    }
    for (let x = -W / 2 + 0.2; x <= W / 2; x += 3.2) if (Math.abs(x) > 2.2) for (const z of [-D / 2 + 0.15, D / 2 - 0.15]) wood.push(block(0.3, H, 0.3, x, 0, z, beam, 0.06, rnd));
  } else {
    // A plinth of bigger stones.
    for (const s of [-1, 1]) stone.push(block(0.4, 0.8, D, s * (W / 2 - 0.2), 0, 0, '#5e554b', 0.04, rnd));
  }
  // Deep sills and a dark cross in each window.
  for (const o of wins) {
    stone.push(block(T + 0.6, 0.25, o.width + 0.4, -W / 2, o.y0 - 0.25, o.at, '#8d8476', 0.03, rnd));
    iron.push(block(0.1, o.y1 - o.y0, 0.1, -W / 2, o.y0, o.at, '#222', 0, rnd));
    iron.push(block(0.1, 0.1, o.width, -W / 2, (o.y0 + o.y1) / 2, o.at, '#222', 0, rnd));
  }

  // ---- the floor.
  if (r.floor === 'planks') {
    for (let x = -W / 2; x < W / 2; x += 0.95) for (let z = -D / 2, k = 0; z < D / 2; k++) {
      const l = Math.min(D / 2 - z, 3 + rnd() * 4 + (k === 0 ? rnd() * 3 : 0));
      floor.push(block(0.9, 0.2, l - 0.05, x + 0.475, -0.2, z + l / 2, '#5e4630', 0.14, rnd));
      z += l;
    }
  } else {
    for (let x = -W / 2; x < W / 2; x += 2.2) for (let z = -D / 2; z < D / 2; z += 2.2) if (rnd() > 0.4) floor.push(block(2.1, 0.22 + rnd() * 0.04, 2.1, x + 1.1, -0.22, z + 1.1, '#5e5044', 0.14, rnd));
    floor.push(block(W, 0.2, D, 0, -0.2, 0, '#3e3229', 0.02, rnd));
  }

  // ---- the ceiling: boards, and beams across.
  dark.push(block(W + 2 * T, 0.5, D + 2 * T, 0, H, 0, '#2a211b', 0.02, rnd));
  for (let z = -D / 2 + 1.6; z < D / 2; z += 3.2) wood.push(block(W, 0.5, 0.45, 0, H - 0.5, z, beam, 0.06, rnd));
  wood.push(block(0.4, 0.4, D, 0, H - 0.9, 0, beam, 0.05, rnd));

  const lantern = (x: number, z: number, y = H - 2.2, power = 46) => {
    iron.push(block(0.05, H - y - 0.6, 0.05, x, y + 0.6, z, '#1f1c1a', 0, rnd));
    iron.push(paint(new THREE.ConeGeometry(0.34, 0.3, 4).translate(x, y + 0.75, z), '#1f1c1a', 0, rnd));
    glow.push(block(0.46, 0.6, 0.46, x, y, z, '#ffcf8a', 0, rnd));
    flames.push([x, y + 0.08, z, 0.22]);
    lights.push([x, y - 0.2, z, power]);
  };
  const keg = (x: number, z: number, ry = 0, s = 0.8, y = 0) => barrels.push({ x, y, z, ry, sx: 0.8 * M * s, sy: 0.9 * M * s, sz: 0.8 * M * s });
  const box = (x: number, z: number, ry = 0, s = 0.75, y = 0) => crates.push({ x, y, z, ry, sx: 0.87 * M * s, sy: 0.84 * M * s, sz: 0.84 * M * s });
  const hearth = (x: number, z: number, wide: number) => {
    // A chimney breast on the east wall with a dark firebox, a mantle and a fire in it.
    stone.push(block(1.8, H, wide + 1.6, x, 0, z, '#7a6e62', 0.05, rnd));
    dark.push(block(1.0, 2.0, wide - 0.6, x - 0.5, 0, z, '#140f0c', 0, rnd));
    wood.push(block(2.4, 0.3, wide + 2, x - 0.4, 2.3, z, beam, 0.04, rnd));
    stone.push(block(2.6, 0.25, wide, x - 1.1, 0, z, '#5a5148', 0.03, rnd));
    for (let i = 0; i < 5; i++) flames.push([x - 0.5 + (rnd() - 0.5) * 0.4, 0.12, z + (rnd() - 0.5) * (wide - 1.4), 0.9 + rnd() * 0.6]);
    for (let i = 0; i < 3; i++) wood.push(paint(new THREE.CylinderGeometry(0.16, 0.16, wide - 1, 7).rotateX(Math.PI / 2).translate(x - 0.5, 0.18 + i * 0.08, z), '#2b1d12', 0.1, rnd));
    solids.push([x - 0.4, z, 2.6, wide + 1.6, 0]);
  };

  if (r.hall === 'tavern') {
    // The bar across the back, the keeper behind it, casks racked on the back wall two high.
    const bz = -D / 2 + 5.2;
    wood.push(block(13, 1.15, 1.1, -1.5, 0, bz, '#5a3a22', 0.05, rnd));
    wood.push(block(13.4, 0.12, 1.4, -1.5, 1.15, bz, '#6e4a2c', 0.04, rnd));
    wood.push(block(1.1, 1.15, 3, 5.6, 0, bz - 1.9, '#5a3a22', 0.05, rnd)); // the flap end
    solids.push([-1.5, bz, 13.2, 1.3, 0], [5.6, bz - 1.9, 1.3, 3, 0]);
    for (let i = 0; i < 7; i++) {
      const x = -7 + i * 1.8;
      gold.push(paint(new THREE.CylinderGeometry(0.14, 0.12, 0.34, 10).translate(x + rnd() * 0.4, 1.44, bz + (rnd() - 0.5) * 0.4), '#a8823e', 0.08, rnd));
    }
    for (let x = -W / 2 + 1; x < 6; x += 1.12) for (const lvl of [0, 1]) if (rnd() < 0.9) keg(x, -D / 2 + 0.9, rnd() * 6, 0.68, lvl * 1.32);
    wood.push(block(17, 0.12, 1.4, -3, 1.18, -D / 2 + 0.9, beam, 0.05, rnd)); // the rack's shelf
    wood.push(block(17, 0.12, 1.4, -3, 2.5, -D / 2 + 0.9, beam, 0.05, rnd));
    solids.push([-3, -D / 2 + 0.9, 16, 2, 0]);
    // The hearth, mid east wall.
    hearth(W / 2 - 0.9, -1.5, 4);
    // Tables with tankards and candles; the drinkers stand round them.
    for (const [tx, tz] of [[-6.5, 0], [-6.5, 6.5], [5.2, 4], [-1.2, 9.6]] as const) {
      wood.push(block(2.4, 0.12, 2.4, tx, 1.1, tz, '#6a4a30', 0.06, rnd));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) wood.push(block(0.18, 1.1, 0.18, tx + sx * 0.95, 0, tz + sz * 0.95, '#4a3322', 0.05, rnd));
      for (const s of [-1, 1]) wood.push(block(2.2, 0.12, 0.45, tx, 0.62, tz + s * 1.65, '#5c3f28', 0.06, rnd));
      for (let k = 0; k < 3; k++) gold.push(paint(new THREE.CylinderGeometry(0.13, 0.11, 0.3, 9).translate(tx + (rnd() - 0.5) * 1.6, 1.37, tz + (rnd() - 0.5) * 1.6), '#9a7a3e', 0.1, rnd));
      cloth.push(paint(new THREE.CylinderGeometry(0.07, 0.07, 0.36, 6).translate(tx, 1.4, tz), '#efe6cf', 0, rnd));
      flames.push([tx, 1.58, tz, 0.16]);
      solids.push([tx, tz, 2.6, 3.6, 0]);
    }
    // A stair up to the beds along the east wall by the door.
    for (let i = 0; i < 9; i++) wood.push(block(1.6, 0.35 + i * 0.6, 0.75, W / 2 - 1.1, 0, D / 2 - 1.8 - i * 0.75, '#5c3f28', 0.05, rnd));
    wood.push(block(1.8, 0.25, 3.5, W / 2 - 1.1, H - 1.6, D / 2 - 9.4, beam, 0.05, rnd)); // the landing
    solids.push([W / 2 - 1.1, D / 2 - 4.8, 1.9, 7.2, 0]);
    keg(-W / 2 + 1.2, D / 2 - 1.4, 0.4); keg(-W / 2 + 2.3, D / 2 - 1.2, 1.8); box(-W / 2 + 1.3, D / 2 - 2.6, 0.2);
    solids.push([-W / 2 + 1.8, D / 2 - 1.9, 2.6, 2.4, 0]);
    lantern(-4.5, -1.5); lantern(2.5, 5);
  } else if (r.hall === 'smithy') {
    // The forge at the back: a brick hearth, glowing coals, a hood and chimney over it, the bellows beside.
    const fz = -D / 2 + 2.2;
    stone.push(block(5, 1.1, 3.2, 0, 0, fz, '#6a4a3a', 0.06, rnd));
    glow.push(block(3.6, 0.12, 2.2, 0, 1.1, fz + 0.2, '#ff6a1e', 0.15, rnd));
    for (let i = 0; i < 8; i++) flames.push([(rnd() - 0.5) * 3, 1.15, fz + 0.2 + (rnd() - 0.5) * 1.6, 0.6 + rnd() * 0.5]);
    // The hood: a plastered funnel narrowing up into the chimney.
    stone.push(paint(new THREE.CylinderGeometry(1.15, 4.1, 3.0, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.68).translate(0, 4.7, fz - 0.3), '#5a4e44', 0.05, rnd));
    stone.push(block(6, 0.35, 4, 0, 3.05, fz - 0.1, '#4a4038', 0.05, rnd));
    stone.push(block(1.6, H - 6.2, 1.4, 0, 6.2, fz - 0.9, '#5a4e44', 0.05, rnd));
    solids.push([0, fz, 5.4, 3.6, 0]);
    // The bellows: two boards and a leather middle.
    wood.push(block(1.3, 0.12, 2.4, -3.6, 1.0, fz + 0.4, beam, 0.05, rnd, 0, 0.12));
    cloth.push(block(1.2, 0.36, 2.2, -3.6, 0.66, fz + 0.4, '#5a3a24', 0.05, rnd));
    wood.push(block(1.3, 0.12, 2.4, -3.6, 0.55, fz + 0.4, beam, 0.05, rnd));
    wood.push(block(0.3, 0.6, 0.3, -3.6, 0, fz + 0.4, beam, 0.05, rnd));
    solids.push([-3.6, fz + 0.4, 1.5, 2.6, 0]);
    // The anvil on its stump.
    const [ax, az] = [1.2, -3.2];
    wood.push(paint(new THREE.CylinderGeometry(0.55, 0.62, 0.75, 10).translate(ax, 0.375, az), '#4a3322', 0.06, rnd));
    iron.push(block(0.7, 0.3, 0.55, ax, 0.75, az, '#2a2a2c', 0, rnd));
    iron.push(block(0.4, 0.25, 0.4, ax, 1.05, az, '#2a2a2c', 0, rnd));
    iron.push(block(1.3, 0.28, 0.5, ax, 1.3, az, '#303034', 0, rnd));
    iron.push(paint(new THREE.ConeGeometry(0.22, 0.6, 8).rotateZ(Math.PI / 2).translate(ax - 0.9, 1.44, az), '#303034', 0, rnd));
    glow.push(block(0.5, 0.06, 0.12, ax + 0.2, 1.58, az, '#ff8a3a', 0, rnd)); // a bar still hot
    wood.push(block(0.08, 0.06, 0.7, ax + 0.4, 1.6, az + 0.2, beam, 0.03, rnd, 0.5)); // the hammer's handle
    iron.push(block(0.24, 0.18, 0.16, ax + 0.6, 1.58, az + 0.5, '#222', 0, rnd, 0.5));
    solids.push([ax, az, -0.8, 0, 0]);
    // The quench trough.
    wood.push(block(2.6, 0.9, 1.0, -4.2, 0, -2.4, beam, 0.05, rnd));
    glow.push(block(2.3, 0.04, 0.75, -4.2, 0.86, -2.4, '#203038', 0, rnd));
    solids.push([-4.2, -2.4, 2.8, 1.2, 0]);
    // Tools on the west wall: hammers, tongs; horseshoes on the east wall; bars of iron in a rack.
    for (let i = 0; i < 7; i++) {
      const z = -6 + i * 1.1;
      wood.push(block(0.08, 1.1, 0.08, -W / 2 + 0.25, 2.2, z, beam, 0.03, rnd));
      iron.push(block(0.16, 0.22, 0.32, -W / 2 + 0.25, 3.2, z, '#262626', 0, rnd));
    }
    wood.push(block(0.15, 0.2, 9, -W / 2 + 0.2, 3.5, -2.2, beam, 0.05, rnd));
    for (let i = 0; i < 12; i++) iron.push(paint(new THREE.TorusGeometry(0.22, 0.05, 6, 14, Math.PI * 1.4).rotateY(Math.PI / 2).rotateX(Math.PI * 0.8).translate(W / 2 - 0.2, 2.4 + (i % 3) * 0.6, -4 + Math.floor(i / 3) * 0.9), '#3a3a3c', 0, rnd));
    for (let i = 0; i < 9; i++) iron.push(block(0.08, 2.4, 0.08, W / 2 - 1.2 - (i % 3) * 0.12, 0, 3 + i * 0.22, '#2e2e30', 0, rnd, 0, 0.12));
    wood.push(block(0.4, 1.2, 2.8, W / 2 - 1.2, 0, 3.9, beam, 0.05, rnd));
    solids.push([W / 2 - 1.2, 3.9, 0.8, 3, 0]);
    // A grindstone.
    stone.push(paint(new THREE.CylinderGeometry(0.7, 0.7, 0.22, 18).rotateZ(Math.PI / 2).translate(-5.6, 1.3, 3.6), '#8a8378', 0.04, rnd));
    wood.push(block(0.5, 0.8, 1.2, -5.6, 0, 3.6, beam, 0.05, rnd));
    solids.push([-5.6, 3.6, 1.2, 1.4, 0]);
    for (let i = 0; i < 4; i++) box(-W / 2 + 1.2, D / 2 - 1.3 - i * 1.0, rnd(), 0.9);
    keg(W / 2 - 1.2, D / 2 - 1.4, 0.3);
    solids.push([-W / 2 + 1.2, D / 2 - 2.8, 1.4, 4.2, 0], [W / 2 - 1.2, D / 2 - 1.4, 1.2, 1.2, 0]);
    lantern(-2.5, 4.5, H - 3.2, 40);
  } else {
    // The shop: shelves round three walls, the counter across, goods everywhere.
    const shelves = (x0: number, x1: number, z0: number, z1: number, alongX: boolean, face: number) => {
      const len = alongX ? x1 - x0 : z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      wood.push(alongX ? block(len, 4.6, 0.12, cx, 0, cz, '#3a2616', 0.04, rnd) : block(0.12, 4.6, len, cx, 0, cz, '#3a2616', 0.04, rnd));
      for (let y = 0.5; y < 4.6; y += 1.0) {
        wood.push(alongX ? block(len, 0.08, 0.7, cx, y, cz + face * 0.38, beam, 0.05, rnd) : block(0.7, 0.08, len, cx + face * 0.38, y, cz, beam, 0.05, rnd));
        // Goods: crocks and jars, rolls of cloth lying down, little sacks, boxes, bottles, a gap now and then.
        for (let u = 0.25; u < len - 0.3;) {
          const k = rnd(), w = k < 0.35 ? 0.34 : k < 0.55 ? 0.7 : k < 0.72 ? 0.46 : k < 0.88 ? 0.6 : 0.22;
          const px = alongX ? x0 + u + w / 2 : cx + face * 0.38, pz = alongX ? cz + face * 0.38 : z0 + u + w / 2;
          if (k < 0.35) {
            const h = 0.26 + rnd() * 0.24, rr = 0.12 + rnd() * 0.05;
            stone.push(paint(new THREE.CylinderGeometry(rr * 0.75, rr, h, 10).translate(px, y + 0.08 + h / 2, pz), ['#a86a44', '#c9b090', '#6a7a6a', '#8a5a3a', '#d8cbb0'][Math.floor(rnd() * 5)], 0.1, rnd));
            dark.push(paint(new THREE.CylinderGeometry(rr * 0.6, rr * 0.6, 0.05, 10).translate(px, y + 0.1 + h, pz), '#3a2a1c', 0.1, rnd));
          } else if (k < 0.55) {
            const roll = new THREE.CylinderGeometry(0.15, 0.15, w - 0.06, 10).rotateZ(Math.PI / 2);
            if (!alongX) roll.rotateY(Math.PI / 2);
            const c = ['#7a2a24', '#2a3a5a', '#c9b68a', '#3a5a3a', '#8a6a3a', '#5a2a4a'][Math.floor(rnd() * 6)];
            cloth.push(paint(roll.clone().translate(px, y + 0.23, pz), c, 0.1, rnd));
            if (rnd() < 0.5) cloth.push(paint(roll.translate(px, y + 0.52, pz), c, 0.15, rnd));
          } else if (k < 0.72) cloth.push(paint(new THREE.SphereGeometry(0.2, 9, 7).scale(1, 1.15, 0.9).translate(px, y + 0.3, pz), '#b8a27a', 0.12, rnd));
          else if (k < 0.88) wood.push(alongX ? block(w - 0.06, 0.3 + rnd() * 0.2, 0.5, px, y + 0.08, pz, '#8a6a44', 0.12, rnd) : block(0.5, 0.3 + rnd() * 0.2, w - 0.06, px, y + 0.08, pz, '#8a6a44', 0.12, rnd));
          else if (rnd() < 0.7) dark.push(paint(new THREE.CylinderGeometry(0.06, 0.09, 0.44, 8).translate(px, y + 0.3, pz), rnd() < 0.5 ? '#24382a' : '#3a2418', 0.1, rnd));
          u += w + 0.06;
        }
      }
    };
    shelves(-W / 2 + 0.3, W / 2 - 0.3, -D / 2 + 0.2, -D / 2 + 0.2, true, 1);
    shelves(-W / 2 + 0.2, -W / 2 + 0.2, -D / 2 + 3, -D / 4 - 2, false, 1);
    shelves(-W / 2 + 0.2, -W / 2 + 0.2, -D / 4 + 1.2, D / 4 - 2.2, false, 1);
    shelves(W / 2 - 0.2, W / 2 - 0.2, -D / 2 + 3, D / 2 - 5, false, -1);
    solids.push([0, -D / 2 + 0.6, W, 1.4, 0], [-W / 2 + 0.6, 0, 1.4, D - 2, 0], [W / 2 - 0.6, -2, 1.4, D - 6, 0]);
    // The counter, with scales, a spyglass and a folded cloak on it.
    const cz = -D / 2 + 5.6;
    wood.push(block(11, 1.15, 1.0, 0, 0, cz, '#5a3a22', 0.05, rnd));
    wood.push(block(11.3, 0.1, 1.25, 0, 1.15, cz, '#6e4a2c', 0.04, rnd));
    solids.push([0, cz, 11.4, 1.3, 0]);
    gold.push(paint(new THREE.CylinderGeometry(0.05, 0.08, 0.9, 6).translate(-3, 1.7, cz), '#a8823e', 0.05, rnd));
    gold.push(block(1.1, 0.05, 0.05, -3, 2.1, cz, '#a8823e', 0.05, rnd));
    for (const s of [-1, 1]) gold.push(paint(new THREE.CylinderGeometry(0.24, 0.2, 0.06, 12).translate(-3 + s * 0.55, 1.62, cz), '#b8913e', 0.05, rnd));
    gold.push(paint(new THREE.CylinderGeometry(0.06, 0.08, 0.75, 10).rotateZ(Math.PI / 2).rotateY(0.4).translate(2.4, 1.32, cz), '#b8913e', 0.05, rnd));
    cloth.push(block(0.8, 0.12, 0.6, 3.8, 1.25, cz, '#2e3a2c', 0.05, rnd));
    // The cloak on its stand by the window, sacks of meal by the door, a barrel of apples.
    wood.push(block(0.12, 2.6, 0.12, -W / 2 + 2.4, 0, D / 4 + 1.2, beam, 0.04, rnd));
    cloth.push(paint(new THREE.ConeGeometry(0.62, 2.0, 10, 1, true).translate(-W / 2 + 2.4, 1.6, D / 4 + 1.2), '#2e3a2c', 0.05, rnd));
    cloth.push(paint(new THREE.SphereGeometry(0.3, 10, 8).scale(1, 1.1, 1).translate(-W / 2 + 2.4, 2.65, D / 4 + 1.2), '#2e3a2c', 0.05, rnd));
    solids.push([-W / 2 + 2.4, D / 4 + 1.2, -0.8, 0, 0]);
    for (let i = 0; i < 6; i++) cloth.push(paint(new THREE.SphereGeometry(0.48, 10, 8).scale(1, 1.25, 0.9).translate(W / 2 - 1.2 - (i % 2) * 0.9, 0.55 + Math.floor(i / 4) * 0.8, D / 2 - 1.2 - (i % 3) * 0.8), '#b8a27a', 0.1, rnd));
    solids.push([W / 2 - 1.6, D / 2 - 2, 2.4, 3, 0]);
    keg(-W / 2 + 1.3, D / 2 - 1.4, 0.5);
    for (let i = 0; i < 9; i++) cloth.push(paint(new THREE.SphereGeometry(0.1, 8, 6).translate(-W / 2 + 1.3 + (rnd() - 0.5) * 0.5, 0.9 * M * 0.8 + 0.05, D / 2 - 1.4 + (rnd() - 0.5) * 0.5), '#9a2a1e', 0.15, rnd));
    solids.push([-W / 2 + 1.3, D / 2 - 1.4, -0.7, 0, 0]);
    // Bunches of herbs from the beams.
    for (let i = 0; i < 8; i++) cloth.push(paint(new THREE.ConeGeometry(0.16, 0.6, 6).rotateX(Math.PI).translate(-5 + i * 1.4, H - 1.2, -0.4 + (i % 2) * 3.2), i % 2 ? '#5a6a3a' : '#7a6a3a', 0.1, rnd));
    lantern(-3, 2); lantern(3.5, -2.5);
  }

  return { stone: merge(stone), wood: merge(wood), plaster: merge(plaster), dark: merge(dark), floor: merge(floor), iron: merge(iron), cloth: merge(cloth), gold: merge(gold), glow: merge(glow), flames, lights, wins, solids, barrels, crates };
}

function Shell({ room: r }: { room: Room }) {
  const [rock, bark] = useSurfaces('stone', 'wood');
  const built = useMemo(() => build(r), [r]);
  walls(r, built.solids);
  const mats = useMemo(() => {
    const stone = masonry(tri(rock, 0.45, '#ffffff', true, 0.7), 0.45);
    const wood = tri(bark, 0.42, '#ffffff', true, 0.45);
    const floor = r.floor === 'planks' ? tri(bark, 0.6, '#ffffff', true, 0.32, 0.8) : tri(rock, 0.3, '#ffffff', true, 0.85, 1.2);
    floor.roughness = r.floor === 'planks' ? 0.8 : 0.92;
    const plain = (rough: number, metal = 0) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal });
    const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    glow.color.setScalar(r.hall === 'smithy' ? 2.2 : 1.6);
    return { stone, wood, floor, plaster: plain(0.95), dark: plain(0.95), iron: plain(0.5, 0.6), cloth: plain(0.9), gold: plain(0.35, 0.7), glow };
  }, [rock, bark, r]);
  const mood = MOODS[r.hall];
  return (
    <group>
      <mesh geometry={built.stone} material={mats.stone} castShadow receiveShadow />
      <mesh geometry={built.plaster} material={mats.plaster} castShadow receiveShadow />
      <mesh geometry={built.wood} material={mats.wood} castShadow receiveShadow />
      <mesh geometry={built.floor} material={mats.floor} receiveShadow />
      <mesh geometry={built.dark} material={mats.dark} castShadow receiveShadow />
      <mesh geometry={built.iron} material={mats.iron} castShadow />
      <mesh geometry={built.cloth} material={mats.cloth} castShadow receiveShadow />
      <mesh geometry={built.gold} material={mats.gold} castShadow />
      <mesh geometry={built.glow} material={mats.glow} />
      {built.barrels.length > 0 && <Props name="props/barrel" items={built.barrels} />}
      {built.crates.length > 0 && <Props name="props/crate" items={built.crates} />}
      <Outside room={r} wins={built.wins} />
      <Flames spots={built.flames} />
      {r.hall === 'smithy' && <Embers position={[0, 1.2, -r.d / 2 + 2.4]} count={30} spread={1.6} height={5} />}
      {r.hall === 'tavern' && <FireLight position={[r.w / 2 - 2.6, 1.4, -1.5]} color={r.fire} intensity={260} distance={26} />}
      {r.hall === 'smithy' && <FireLight position={[0, 2.2, -r.d / 2 + 4.2]} color={r.fire} intensity={420 * mood.fires} distance={30} />}
      {built.lights.map(([x, y, z, i], k) => <FireLight key={k} position={[x, y, z]} color={r.fire} intensity={i * mood.fires} distance={16} />)}
      <Dust room={r} />
    </group>
  );
}

/** The day (or the night) in the windows and the doorway. */
function Outside({ room: r, wins }: { room: Room; wins: Win[] }) {
  const day = useMemo(() => new THREE.Color(MOODS[r.hall].day).multiplyScalar(1.2), [r.hall]);
  const night = useMemo(() => new THREE.Color('#1a2436').multiplyScalar(0.8), []);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false, fog: false }), []);
  const door = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false, fog: false }), []);
  useFrame(() => {
    mat.color.copy(day).lerp(night, sky.night);
    door.color.copy(day).multiplyScalar(1.35).lerp(night, sky.night);
  });
  return (
    <group>
      {wins.map((o, i) => (
        <mesh key={i} material={mat} position={[-r.w / 2 - T - 0.5, (o.y0 + o.y1) / 2, o.at]} rotation-y={Math.PI / 2}><planeGeometry args={[o.width + 0.4, o.y1 - o.y0 + 0.3]} /></mesh>
      ))}
      <mesh material={door} position={[0, 2.3, r.d / 2 + T + 0.8]} rotation-y={Math.PI}><planeGeometry args={[3.6, 4.8]} /></mesh>
    </group>
  );
}

/** Where the drinkers stand in the tavern, round the tables (x, z, facing, y). */
const DRINKERS: { body: string; kind: string; at: [number, number, number, number]; does: Move[] }[] = [
  { body: 'peasant-m', kind: 'man', at: [-5.0, -1.6, -0.6, 0], does: ['drink', 'chat', 'idle'] },
  { body: 'peasant-f', kind: 'woman', at: [-8.2, 1.4, 2.2, 0], does: ['chat', 'talk', 'drink'] },
  { body: 'soldier', kind: 'soldier', at: [-4.8, 7.4, -1.9, 0], does: ['drink', 'idle2', 'chat'] },
  { body: 'peasant-m', kind: 'man', at: [6.9, 2.6, -2.4, 0], does: ['talk', 'drink', 'idle'] },
  { body: 'peasant-f', kind: 'woman', at: [3.6, 5.6, 2.3, 0], does: ['drink', 'chat', 'idle2'] },
  { body: 'peasant-m', kind: 'man', at: [-3.2, -4.0, Math.PI, 0], does: ['drink', 'idle', 'drink'] },
];

/** The keeper behind their counter (the smith at the anvil), and in the tavern the drinkers. */
function Folk({ room: r, shop: s }: { room: Room; shop: Shop }) {
  const keeperAt: Record<ShopKind, [number, number, number, number]> = {
    tavern: [-1.2, -r.d / 2 + 3.4, 0, 0],
    smithy: [2.8, -4.4, -0.5, 0],
    shop: [0.6, -r.d / 2 + 3.9, 0, 0],
  };
  const does: Move[] = s.kind === 'smithy' ? ['idle', 'warm', 'idle2'] : ['idle', 'idle2', 'talk'];
  const tint = s.kind === 'smithy' ? '#3a2a20' : s.kind === 'tavern' ? '#7a5a3a' : '#5a6a4a';
  return (
    <group>
      <Standing url={`/models/${s.body}.glb`} kind={s.body === 'peasant-f' ? 'woman' : 'man'} name={`${s.keeper}, who keeps ${s.name}`} spots={[keeperAt[s.kind]]} tint={tint} does={does} />
      {s.kind === 'tavern' && DRINKERS.map((d, i) => (
        <Standing key={i} url={`/models/${d.body}.glb`} kind={d.kind} spots={[d.at]} does={d.does} cheer={tavernCheer} />
      ))}
    </group>
  );
}
