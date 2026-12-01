// Dust: puffs kicked up behind wheels and hooves, thrown up by a crash. One pool of soft points, one draw call.
// Anyone can call `kick` (Player.tsx does, for whatever you drive); <Dust /> moves and fades them.
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { sky } from './sky.ts';
import type { Surface } from './sound.ts';

const N = 640;
const pos = new Float32Array(N * 3), col = new Float32Array(N * 4), size = new Float32Array(N);
const vel = new Float32Array(N * 3), age = new Float32Array(N).fill(1e9), life = new Float32Array(N), grow = new Float32Array(N), alpha = new Float32Array(N);
let head = 0;

/** What the ground gives off, by what it is: how much, and its colour. */
const SOIL: Record<Surface, { amt: number; c: THREE.Color }> = {
  dirt: { amt: 1, c: new THREE.Color('#c9b08a') },
  grass: { amt: 0.6, c: new THREE.Color('#bcb08e') },
  stone: { amt: 0.15, c: new THREE.Color('#bdb8ae') },
};
const tc = new THREE.Color();

/** How much dust this ground gives off now: little in the wet. */
export const soil = (s: Surface) => SOIL[s].amt * (1 - 0.85 * sky.rain);

/** One puff at (x, y, z) drifting at (vx, vy, vz). `big` puffs (a crash) start larger and last longer. */
export function kick(x: number, y: number, z: number, vx: number, vy: number, vz: number, s: Surface, big = false) {
  const i = head; head = (head + 1) % N;
  pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
  vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
  age[i] = 0; life[i] = (big ? 2.6 : 1.4) + Math.random() * 0.9;
  size[i] = big ? 2.8 : 1.6; grow[i] = big ? 3.4 : 3;
  alpha[i] = big ? 0.65 : 0.5 + Math.random() * 0.12;
  // Dimmer at night, the same dust.
  const shade = 1 - 0.72 * sky.night, j = 0.92 + Math.random() * 0.16;
  tc.copy(SOIL[s].c).multiplyScalar(shade * j);
  col[i * 4] = tc.r; col[i * 4 + 1] = tc.g; col[i * 4 + 2] = tc.b; col[i * 4 + 3] = 0;
}

/** A soft round spot, drawn once. */
function spot() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function Dust() {
  const { geo, mat } = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({ size: 1, map: spot(), vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true, fog: true });
    // Each puff its own size.
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('uniform float size;', 'uniform float size;\nattribute float aSize;').replace('gl_PointSize = size;', 'gl_PointSize = size * aSize;');
    };
    return { geo, mat };
  }, []);
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const drag = Math.exp(-dt * 2.2);
    for (let i = 0; i < N; i++) {
      if (age[i] >= life[i]) { if (col[i * 4 + 3] !== 0) col[i * 4 + 3] = 0; continue; }
      age[i] += dt;
      const t = Math.min(1, age[i] / life[i]);
      vel[i * 3] *= drag; vel[i * 3 + 2] *= drag; vel[i * 3 + 1] = vel[i * 3 + 1] * drag + dt * 0.4;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      size[i] += grow[i] * dt;
      // In fast, out slow.
      col[i * 4 + 3] = alpha[i] * Math.min(1, t * 8) * (1 - t) * (1 - t);
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.attributes.aSize.needsUpdate = true;
  });
  return <points geometry={geo} material={mat} frustumCulled={false} renderOrder={4} />;
}
