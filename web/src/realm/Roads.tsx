// Dirt roads draped over the ground, and the Lorimer Bridge where the east road crosses the river.
import { useMemo } from 'react';
import * as THREE from 'three';
import { walkY } from './bridges.ts';
import { ground, groundTop } from './heights.ts';
import { surfaceAvg, useSurfaces } from './surfaces.ts';

// The dirt texture adds detail only: tint = the road colour we want / the texture's own mean colour.
const ROAD = new THREE.Color('#b09670');
const DIRT = surfaceAvg('dirt');
const TINT = new THREE.Color().setRGB(ROAD.r / DIRT[0], ROAD.g / DIRT[1], ROAD.b / DIRT[2]);
import { ROADS, roadCurve } from './layout.ts';

const COLS = 5;
function ribbon(curve: THREE.Curve<THREE.Vector3>, width: number, lift: number) {
  const n = Math.max(20, Math.floor(curve.getLength() / 2.5));
  const pts = curve.getSpacedPoints(n);
  const pos: number[] = [], idx: number[] = [], uv: number[] = [];
  for (let i = 0; i <= n; i++) {
    const p = pts[i], q = pts[Math.min(n, i + 1)], r = pts[Math.max(0, i - 1)];
    const dx = q.x - r.x, dz = q.z - r.z, l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l, nz = dx / l;
    // Five points across, each just above the land as it is drawn (on a bridge, just above the deck), so the road
    // lies on the ground and wheels, hooves and feet stand on it rather than in it.
    for (let k = 0; k < COLS; k++) {
      const s = (k / (COLS - 1)) * 2 - 1;
      const x = p.x + nx * width * 0.5 * s, z = p.z + nz * width * 0.5 * s;
      const w = walkY(x, z), top = w > ground(x, z) + 0.05 ? w : Math.max(w, groundTop(x, z));
      pos.push(x, top + lift, z);
      uv.push(((s + 1) / 2) * 0.7, (i * curve.getLength()) / n / 10); // one texture tile per 10 units
    }
    if (i < n) for (let k = 0; k < COLS - 1; k++) { const a = i * COLS + k, b = a + COLS; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function Roads() {
  const geos = useMemo(() => ROADS.map((r) => ribbon(roadCurve(r), 7, 0.07)), []);
  const [{ map: dirt, bump }] = useSurfaces('dirt');
  return (
    <group>
      {geos.map((g, i) => (
        <mesh key={i} geometry={g} receiveShadow>
          <meshStandardMaterial map={dirt} normalMap={bump ?? null} color={TINT} roughness={1} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
        </mesh>
      ))}
    </group>
  );
}
