// Generated models (public/env/*.glb) placed many times as one instanced mesh each.
// Every placement is a box: the model is stretched to fill it, base on the ground, centred on x/z.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { surfaced } from './materials.ts';
import { inBuildSet, kitUrl } from './kit.ts';
import { windowGlow } from './sky.ts';

export interface Place { x: number; y: number; z: number; ry: number; sx: number; sy: number; sz: number }

export function Props({ name, items, shadows = true }: { name: string; items: Place[]; shadows?: boolean }) {
  const gltf = useGLTF(kitUrl(name));
  const { geo, mat, size, centre } = useMemo(() => {
    let mesh: THREE.Mesh | undefined;
    gltf.scene.traverse((o) => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
    const geo = mesh!.geometry.clone();
    gltf.scene.updateMatrixWorld(true);
    geo.applyMatrix4(mesh!.matrixWorld);
    geo.computeBoundingBox();
    const b = geo.boundingBox!, size = b.getSize(new THREE.Vector3()), centre = b.getCenter(new THREE.Vector3());
    const mat = (mesh!.material as THREE.MeshStandardMaterial).clone();
    mat.roughness = Math.max(mat.roughness, 0.85);
    mat.metalness = 0;
    // Blender props (design/blender) carry a surface tag: give them the realm's wood and stone grain.
    // Props from the building set bring their own texture, so they skip the grain.
    if (name.startsWith('props/') && !inBuildSet(name)) surfaced(mat, geo);
    // Houses: from dusk the window panes glow, in about two houses of three. The panes are the grey squares in the
    // walls' paint (dark, not black, not brown), picked out by colour, so no window list is needed.
    if (name === 'townhouse' || name === 'cottage') mat.onBeforeCompile = (sh) => {
      sh.uniforms.uGlow = windowGlow;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vLit;\nvarying float vUpN;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vLit = step(0.33, fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453));
            vUpN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal).y;
          #else
            vLit = 1.0; vUpN = 0.0;
          #endif`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uGlow;\nvarying float vLit;\nvarying float vUpN;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          if (uGlow > 0.0) {
            vec3 c = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
            float lum = dot(c, vec3(0.2126, 0.7152, 0.0722)), hi = max(c.r, max(c.g, c.b)), sat = (hi - min(c.r, min(c.g, c.b))) / (hi + 0.001);
            float pane = clamp((0.2 - lum) / 0.04, 0.0, 1.0) * clamp((lum - 0.06) / 0.03, 0.0, 1.0) * clamp((0.22 - sat) / 0.08, 0.0, 1.0);
            pane *= 1.0 - smoothstep(0.35, 0.6, abs(vUpN));
            totalEmissiveRadiance += vec3(1.0, 0.58, 0.22) * pane * vLit * uGlow * 5.0;
          }`);
    };
    return { geo, mat, size, centre };
  }, [gltf, name]);
  // One batch per map square, so the renderer skips the squares out of view and, for shadows, every square beyond
  // the sun's shadow area (one batch for the whole map could never be skipped, and drew every house twice a frame).
  const cells = useMemo(() => {
    const by = new Map<string, Place[]>();
    for (const p of items) { const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`; let l = by.get(k); if (!l) by.set(k, (l = [])); l.push(p); }
    return [...by.entries()];
  }, [items]);
  return <>{cells.map(([k, list]) => <Cell key={k} items={list} geo={geo} mat={mat} size={size} centre={centre} shadows={shadows} />)}</>;
}

/** The width of a map square, in world units. */
const CELL = 300;

function Cell({ items, geo, mat, size, centre, shadows }: { items: Place[]; geo: THREE.BufferGeometry; mat: THREE.Material; size: THREE.Vector3; centre: THREE.Vector3; shadows: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const norm = new THREE.Matrix4().makeTranslation(-centre.x, -(centre.y - size.y / 2), -centre.z);
    const t = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    items.forEach((p, i) => {
      t.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.ry), new THREE.Vector3(p.sx / size.x, p.sy / size.y, p.sz / size.z));
      m.setMatrixAt(i, t.multiply(norm));
    });
    m.count = items.length;
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [items, centre, size]);
  return <instancedMesh ref={ref} args={[geo, mat, Math.max(1, items.length)]} castShadow={shadows} receiveShadow />;
}
