// Day and night in the world (the clock is in sky.ts): the sun's light, the sky, the haze and the fill follow the hour
// and the weather; stars at night; rain falling round you; lanterns on posts in every town, with a few real lights
// thrown by the ones nearest you; and the windows of cottages and townhouses glow from dusk. Halls keep their own light.
import { useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SUN } from './Sun.tsx';
import { CAPITAL, HOUSES, ROADS, roadCurve } from './layout.ts';
import { marketLayout } from './Market.tsx';
import { free } from './collide.ts';
import { walkY } from './bridges.ts';
import { LOW, me, play, usePlay } from './play.ts';
import { QUALITY } from './quality.ts';
import { daylight, lightDir, skySun, sky, tickSky, windowGlow } from './sky.ts';

/** The realm's own light at five in the afternoon (what Realm.tsx and Sun.tsx set up): the day the hours bend. */
const DAY = { sun: new THREE.Color('#ffd29a'), power: 3.3, sky: new THREE.Color('#b8c8dc'), ground: new THREE.Color('#6b5a3e'), fill: 0.85, fog: new THREE.Color('#d8c6a6'), bg: new THREE.Color('#c9b79a'), near: 90, far: 1150, env: 0.3 };
const SUN0 = SUN.clone();
const C = (h: string) => new THREE.Color(h);
const DUSK_SUN = C('#ff8a4a'), MOON = C('#a9bfee'), NIGHT_SKY = C('#3a4d78'), NIGHT_GROUND = C('#1a1712');
const DUSK_FOG = C('#d99877'), NIGHT_FOG = C('#18202f'), RAIN_FOG = C('#959ca4'), RAIN_NIGHT = C('#121822'), MIST = C('#c4c6c4'), MIST_NIGHT = C('#283040'), RAIN_SKY = C('#a7aeb6');
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };


export function DayNight() {
  const { scene, gl } = useThree();
  const found = useRef<{ sun?: THREE.DirectionalLight; hemi?: THREE.HemisphereLight; sky?: THREE.Mesh; at: number }>({ at: -9 });
  const tmp = useMemo(() => ({ c: new THREE.Color(), w: new THREE.Color(), d: new THREE.Vector3(), up: new THREE.Vector3(), last: new THREE.Vector3(9, 9, 9) }), []);
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1), playing = play.mode === 'play', inside = play.inside >= 0;
    tickSky(dt, playing);
    const h = playing ? sky.hour : 17;
    // The lights and the sky dome, found again whenever the scene may have changed them (a hall, a reload of a part).
    const f = found.current;
    if (f.at !== play.inside || !f.sun?.parent || !f.hemi?.parent) {
      f.at = play.inside; f.sun = undefined; f.hemi = undefined; f.sky = undefined;
      scene.traverse((o) => {
        if ((o as THREE.DirectionalLight).isDirectionalLight && (o as THREE.DirectionalLight).castShadow && !f.sun) f.sun = o as THREE.DirectionalLight;
        else if ((o as THREE.HemisphereLight).isHemisphereLight) f.hemi = o as THREE.HemisphereLight;
        else if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.ShaderMaterial)?.uniforms?.sunPosition) f.sky = o as THREE.Mesh;
      });
    }
    windowGlow.value = inside ? 0 : sky.lamps * (1 - sky.fog * 0.3);
    // Halls keep their own light (rooms.ts MOODS): the sun through their windows from where it always was.
    if (inside) { if (!SUN.equals(SUN0)) SUN.copy(SUN0); gl.toneMappingExposure = 1; return; }
    const night = playing ? sky.night : 0, rain = sky.rain, fog = sky.fog;
    const up = lightDir(tmp.d, h).y, sunUp = skySun(tmp.up, h).y;
    const warm = 1 - smooth(0.08, 0.3, sunUp);
    // The light that casts shadows: the sun by day, the moon by night (they swap while both are all but out).
    // Its direction moves in small steps, so shadows don't crawl.
    if (tmp.d.distanceTo(tmp.last) > 0.004) { tmp.last.copy(tmp.d); SUN.copy(tmp.d); }
    const sun = f.sun;
    if (sun) {
      if (sunUp > 0) { sun.color.copy(DAY.sun).lerp(DUSK_SUN, warm); sun.intensity = DAY.power * smooth(0, 0.1, sunUp); }
      else { sun.color.copy(MOON); sun.intensity = 0.75 * night * smooth(0.1, 0.4, up); }
      sun.intensity *= (1 - 0.72 * rain) * (1 - 0.65 * fog);
    }
    const hemi = f.hemi;
    if (hemi) {
      hemi.color.copy(DAY.sky).lerp(NIGHT_SKY, night).lerp(RAIN_SKY, rain * 0.55 * (1 - night));
      hemi.groundColor.copy(DAY.ground).lerp(NIGHT_GROUND, night);
      hemi.intensity = THREE.MathUtils.lerp(DAY.fill, 0.62, night) + rain * 0.15 * (1 - night) + fog * 0.1;
    }
    scene.environmentIntensity = THREE.MathUtils.lerp(DAY.env, 0.07, night);
    daylight.value = THREE.MathUtils.lerp(1, 0.22, night) * (1 - 0.25 * Math.max(rain, fog * 0.5));
    // The haze: warm at dusk, deep blue at night, grey and close in rain, a white wall in fog.
    if (playing && scene.fog instanceof THREE.Fog) {
      const c = tmp.c.copy(DAY.fog).lerp(DUSK_FOG, warm * (1 - night) * 0.85).lerp(NIGHT_FOG, night);
      c.lerp(tmp.w.copy(RAIN_FOG).lerp(RAIN_NIGHT, night), rain * 0.8);
      c.lerp(tmp.w.copy(MIST).lerp(MIST_NIGHT, night), fog);
      scene.fog.color.copy(c);
      let near = THREE.MathUtils.lerp(DAY.near, 50, night), far = THREE.MathUtils.lerp(DAY.far, 620, night);
      near = THREE.MathUtils.lerp(near, 30, rain); far = THREE.MathUtils.lerp(far, 400, rain);
      near = THREE.MathUtils.lerp(near, 6, fog); far = THREE.MathUtils.lerp(far, 140, fog);
      scene.fog.near = near; scene.fog.far = far;
      if (scene.background instanceof THREE.Color) scene.background.copy(DAY.bg).lerp(c, Math.min(1, Math.max(night, rain, fog, warm * 0.6)));
    }
    const dome = f.sky;
    if (dome) {
      const u = (dome.material as THREE.ShaderMaterial).uniforms;
      skySun(u.sunPosition.value as THREE.Vector3, h).multiplyScalar(1000);
      u.mieCoefficient.value = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.004, 0.012, warm), 0.05, Math.max(rain, fog));
      // An overcast sky: the blue scattered out to a flat grey-white.
      u.turbidity.value = THREE.MathUtils.lerp(4.5, 20, Math.max(rain, fog));
      u.rayleigh.value = THREE.MathUtils.lerp(THREE.MathUtils.lerp(2.2, 3.2, warm), 0.04, Math.max(rain, fog));
    }
    gl.toneMappingExposure = 1 + night * 0.12;
  });
  return (
    <>
      <Stars />
      <Rain />
      <Lamps />
    </>
  );
}

// ---- stars
function Stars() {
  const pts = useMemo(() => {
    const n = 900, p = new Float32Array(n * 3), sz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, e = Math.asin(0.08 + Math.random() * 0.92);
      p.set([Math.cos(a) * Math.cos(e) * 2500, Math.sin(e) * 2500, Math.sin(a) * Math.cos(e) * 2500], i * 3);
      sz[i] = 1 + Math.random() ** 3 * 2.5;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('size', new THREE.BufferAttribute(sz, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uOn: { value: 0 } }, transparent: true, depthWrite: false, fog: false,
      vertexShader: 'attribute float size; void main(){ gl_PointSize = size; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform float uOn; void main(){ vec2 d = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(d)); gl_FragColor = vec4(vec3(0.92,0.95,1.0), a * uOn); }',
    });
    const o = new THREE.Points(g, m); o.frustumCulled = false; o.renderOrder = -1;
    return o;
  }, []);
  useFrame(({ camera }) => {
    pts.position.copy(camera.position);
    const on = play.inside < 0 && play.mode === 'play' ? sky.night * (1 - sky.rain) * (1 - sky.fog) : 0;
    (pts.material as THREE.ShaderMaterial).uniforms.uOn.value = on;
    pts.visible = on > 0.01;
  });
  return <primitive object={pts} />;
}

// ---- rain: streaks falling in a box that travels with the camera, one draw call
function Rain() {
  const lines = useMemo(() => {
    const n = LOW ? 900 : 2400, p = new Float32Array(n * 6), seed = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = Math.random(), y = Math.random(), z = Math.random();
      p.set([x, y, z, x, y, z], i * 6);
      seed[i * 2] = 0; seed[i * 2 + 1] = 1; // top and bottom of the streak
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('end', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uCam: { value: new THREE.Vector3() }, uOn: { value: 0 } }, transparent: true, depthWrite: false, fog: false,
      vertexShader: `attribute float end; uniform float uT; uniform vec3 uCam;
        void main(){
          vec3 b = vec3(70.0, 36.0, 70.0);
          vec3 w = vec3(mod(position.x * b.x - uCam.x, b.x), mod(position.y * b.y - uT * (26.0 + position.z * 8.0), b.y), mod(position.z * b.z - uCam.z, b.z));
          vec3 p = uCam + w - vec3(b.x * 0.5, b.y * 0.45, b.z * 0.5);
          p += vec3(0.25, -1.0, 0.12) * end * 1.3;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: 'uniform float uOn; void main(){ gl_FragColor = vec4(0.78, 0.82, 0.88, 0.32 * uOn); }',
    });
    const o = new THREE.LineSegments(g, m); o.frustumCulled = false;
    return o;
  }, []);
  useFrame(({ camera, clock }) => {
    const u = (lines.material as THREE.ShaderMaterial).uniforms;
    const on = play.inside < 0 ? sky.rain : 0;
    lines.visible = on > 0.02;
    u.uOn.value = on; u.uT.value = clock.elapsedTime; (u.uCam.value as THREE.Vector3).copy(camera.position);
  });
  return <primitive object={lines} />;
}

// ---- lanterns
const TOWNS = [{ cx: CAPITAL.pos[0] + 20, cz: CAPITAL.pos[1] + 10, r: 125, cap: 30 }, ...HOUSES.map((h) => ({ cx: h.pos[0], cz: h.pos[1] + 4, r: 92, cap: 14 }))];
/** Where the lanterns stand: along the roads where they run into each town, and by the wells. */
function lampSpots() {
  const out: [number, number, number][] = []; // x, z, facing
  const wells = marketLayout()?.P.well ?? [];
  const curves = ROADS.map((r) => roadCurve(r));
  for (const t of TOWNS) {
    let n = 0;
    const near = (x: number, z: number) => out.some(([ox, oz]) => Math.hypot(ox - x, oz - z) < 14);
    for (const w of wells) {
      if (Math.hypot(w.x - t.cx, w.z - t.cz) > t.r) continue;
      for (const a of [0.6, 2.7, 4.6]) {
        const x = w.x + Math.sin(a) * 6.5, z = w.z + Math.cos(a) * 6.5;
        if (n < t.cap && free(x, z, 0.9) && !near(x, z)) { out.push([x, z, a + Math.PI]); n++; }
      }
    }
    for (const c of curves) {
      const L = c.getLength(), steps = Math.floor(L / 24);
      let side = 1;
      for (let i = 0; i <= steps && n < t.cap; i++) {
        const u = i / steps, p = c.getPointAt(u), d = Math.hypot(p.x - t.cx, p.z - t.cz);
        if (d < 18 || d > t.r) continue;
        const tg = c.getTangentAt(u), x = p.x + tg.z * 4.6 * side, z = p.z - tg.x * 4.6 * side;
        side = -side;
        if (free(x, z, 0.9) && !near(x, z)) { out.push([x, z, Math.atan2(p.x - x, p.z - z)]); n++; }
      }
    }
  }
  return out;
}

function lampGeometry() {
  const post = new THREE.CylinderGeometry(0.09, 0.13, 3.4, 6).translate(0, 1.7, 0);
  const arm = new THREE.BoxGeometry(0.08, 0.08, 0.75).translate(0, 3.25, 0.32);
  const cap = new THREE.ConeGeometry(0.32, 0.3, 4).rotateY(Math.PI / 4).translate(0, 3.2, 0.68);
  const wood = mergeGeometries([post, arm, cap])!;
  const glass = new THREE.BoxGeometry(0.34, 0.42, 0.34).translate(0, 2.84, 0.68);
  return { wood, glass };
}

function Lamps() {
  const [spots, setSpots] = useState<[number, number, number][]>();
  const geo = useMemo(lampGeometry, []);
  const mats = useMemo(() => ({
    wood: new THREE.MeshStandardMaterial({ color: '#3b2d22', roughness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: '#5a4a32', emissive: new THREE.Color('#ffb25a'), emissiveIntensity: 0, roughness: 0.4 }),
  }), []);
  const meshes = useMemo(() => {
    if (!spots) return undefined;
    const n = spots.length, m = new THREE.Matrix4(), q = new THREE.Quaternion(), upv = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    const wood = new THREE.InstancedMesh(geo.wood, mats.wood, n), glass = new THREE.InstancedMesh(geo.glass, mats.glass, n);
    spots.forEach(([x, z, a], i) => { m.compose(new THREE.Vector3(x, walkY(x, z), z), q.setFromAxisAngle(upv, a), one); wood.setMatrixAt(i, m); glass.setMatrixAt(i, m); });
    wood.castShadow = true; wood.receiveShadow = true;
    for (const o of [wood, glass]) { o.instanceMatrix.needsUpdate = true; o.computeBoundingSphere(); }
    // The glow round each lantern: soft dots that face you.
    const p = new Float32Array(n * 3);
    spots.forEach(([x, z, a], i) => p.set([x + Math.sin(a) * 0.68, walkY(x, z) + 2.84, z + Math.cos(a) * 0.68], i * 3));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const halo = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uOn: { value: 0 }, uScale: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
      vertexShader: `uniform float uScale; #include <fog_pars_vertex>
        void main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_PointSize = uScale * 3.2 / -mvPosition.z; gl_Position = projectionMatrix * mvPosition; #include <fog_vertex> }`.replace(/#include <(\w+)>/g, '\n#include <$1>\n'),
      fragmentShader: `uniform float uOn; #include <fog_pars_fragment>
        void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.2); gl_FragColor = vec4(vec3(1.0, 0.68, 0.34) * a * uOn, 1.0); #include <fog_fragment> }`.replace(/#include <(\w+)>/g, '\n#include <$1>\n'),
    }));
    halo.frustumCulled = false;
    // The pool of warm light on the ground under each one: a soft disc laid on the ground, added on top.
    const disc = new THREE.CircleGeometry(5.5, 24).rotateX(-Math.PI / 2);
    const pool = new THREE.InstancedMesh(disc, new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uOn: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: `varying vec2 vP; #include <fog_pars_vertex>
        void main(){ vP = position.xz / 5.5; vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition; #include <fog_vertex> }`.replace(/#include <(\w+)>/g, '\n#include <$1>\n'),
      fragmentShader: `uniform float uOn; varying vec2 vP; #include <fog_pars_fragment>
        void main(){ float a = pow(max(0.0, 1.0 - length(vP)), 1.8); gl_FragColor = vec4(vec3(1.0, 0.62, 0.3) * a * 0.55 * uOn, 1.0); #include <fog_fragment> }`.replace(/#include <(\w+)>/g, '\n#include <$1>\n'),
    }), n);
    spots.forEach(([x, z, a], i) => { const px = x + Math.sin(a) * 0.9, pz = z + Math.cos(a) * 0.9; m.compose(new THREE.Vector3(px, walkY(px, pz) + 0.15, pz), q.identity(), one); pool.setMatrixAt(i, m); });
    pool.instanceMatrix.needsUpdate = true; pool.frustumCulled = false; pool.renderOrder = 2;
    return { wood, glass, halo, pool, spots };
  }, [spots, geo, mats]);
  // A few real lights, moved to the lanterns nearest you (a fixed number, so nothing has to be rebuilt as they move).
  // Real lights cost every lit surface in the realm a little (about 5 fps for four on High), so only Ultra has them;
  // elsewhere the pool of light on the ground under each lantern is painted on.
  const N = QUALITY === 'ultra' ? 3 : 0;
  const lights = useMemo(() => Array.from({ length: N }, () => { const l = new THREE.PointLight('#ffb25a', 0, 20, 2); l.castShadow = false; return l; }), [N]);
  const t = useRef(0);
  useFrame(({ gl }, dt) => {
    if (!spots) { const s = marketLayout() && lampSpots(); if (s?.length) setSpots(s); return; }
    const on = play.inside < 0 ? sky.lamps : 0;
    mats.glass.emissiveIntensity = on * 3.2;
    if (meshes) {
      const u = (meshes.halo.material as THREE.ShaderMaterial).uniforms;
      u.uOn.value = on * (1 - sky.fog * 0.4); u.uScale.value = gl.domElement.height * 1.1;
      meshes.halo.visible = on > 0.01;
      (meshes.pool.material as THREE.ShaderMaterial).uniforms.uOn.value = on * (N ? 0.35 : 1);
      meshes.pool.visible = on > 0.01;
    }
    if (!N || !meshes) return;
    if ((t.current -= dt) <= 0) {
      t.current = 0.4;
      const near = meshes.spots.map((s, i) => [i, (s[0] - me.x) ** 2 + (s[1] - me.z) ** 2] as const).sort((a, b) => a[1] - b[1]).slice(0, N);
      near.forEach(([i], k) => { const [x, z, a] = meshes.spots[i]; lights[k].position.set(x + Math.sin(a) * 0.9, walkY(x, z) + 2.6, z + Math.cos(a) * 0.9); });
    }
    for (const l of lights) l.intensity = on * 26;
  });
  const outdoors = usePlay().inside < 0;
  // The lights stay in the scene indoors too (dark): taking them out would make every material rebuild at each door.
  return (
    <>
      <group visible={outdoors}>{meshes && <><primitive object={meshes.wood} /><primitive object={meshes.glass} /><primitive object={meshes.halo} /><primitive object={meshes.pool} /></>}</group>
      {lights.map((l, i) => <primitive key={i} object={l} />)}
    </>
  );
}
