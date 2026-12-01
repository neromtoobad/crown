// The whole realm in one canvas: sky, light, land, water, forests, roads, castles, labels and the camera.
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, MapControls, PerformanceMonitor, Sky, useGLTF, useTexture } from '@react-three/drei';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as THREE from 'three';
import type { MapControls as MapControlsImpl } from 'three-stdlib';
import { Terrain, Water, groundUrls } from './Terrain.tsx';
import { Forest } from './Forest.tsx';
import { Roads } from './Roads.tsx';
import { Buildings } from './Buildings.tsx';
import { ground } from './heights.ts';
import './bridges.ts'; // places the Lorimer Bridge label
import { CAPITAL, HOUSES, LANDMARKS } from './layout.ts';
import { Market } from './Market.tsx';
import { Grass } from './Grass.tsx';
import { Birds } from './Birds.tsx';
import { Smoke } from './Smoke.tsx';
import { tickWind } from './wind.ts';
import { tickAmbience } from './ambience.ts';
import { LOW, markReady, me, play, usePlay } from './play.ts';
import { Q } from './quality.ts';
import { SUN, Sunlight } from './Sun.tsx';
export { SUN };
import { kitUrl } from './kit.ts';
import { moodOf } from './rooms.ts';

// Models are Draco-compressed; the decoder is served from this site (public/draco), not a CDN.
useGLTF.setDecoderPath('/draco/');
// Phones get the characters with 512 px textures (public/models/lo), desktops the sharper 1024 px set. One switch here
// rather than at every place a character loads.
if (LOW) THREE.DefaultLoadingManager.setURLModifier((u) => (u.startsWith('/models/') && !u.startsWith('/models/lo/') ? '/models/lo/' + u.slice(8) : u));
// The land, all requested at once: otherwise each part only asks for its files once the part before it has loaded.
groundUrls().forEach((u) => useTexture.preload(u));
['keep', 'throne-hall', 'tower', 'wall', 'townhouse', 'cottage'].forEach((n) => useGLTF.preload(kitUrl(n)));

// The post effects (and their library) load only where they're used: not on phones.
const PostFX = lazy(() => import('./PostFX.tsx'));

/** Mounts once the land's boundary has resolved: the loading screen can lift. */
function Ready() { useEffect(() => { markReady(); }, []); return null; }
import { DEBUG_COLLIDE, DebugCollide } from './DebugCollide.tsx';
import { HallWorld } from './Hall.tsx';
import { KeepDoors } from './KeepDoors.tsx';
import { GameStage } from '../games/Stage.tsx';

// ?cam=x,y,z,tx,ty,tz starts the camera anywhere (y values are heights above the ground), for checks and recording.
const camQ = new URLSearchParams(location.search).get('cam')?.split(',').map(Number);
const START = camQ?.length === 6
  ? { pos: [camQ[0], ground(camQ[0], camQ[2]) + camQ[1], camQ[2]] as [number, number, number], target: [camQ[3], ground(camQ[3], camQ[5]) + camQ[4], camQ[5]] as [number, number, number] }
  : { pos: [380, 520, 760] as [number, number, number], target: [0, 0, 60] as [number, number, number] };


export interface Focus { x: number; z: number; dist: number }

export function Realm({ focus, onPick, children }: { focus?: Focus; onPick: (house: number | 'capital') => void; children?: React.ReactNode }) {
  // Start at the level's sharpness and give up resolution when frames fall behind (and take it back when they recover).
  const [dpr, setDpr] = useState(Q.dpr);
  return (
    <Canvas shadows dpr={dpr} camera={{ fov: 42, near: 1, far: 6000, position: START.pos }} gl={{ antialias: LOW, stencil: false, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.0 }}>
      <color attach="background" args={['#c9b79a']} />
      {LOW && <PerformanceMonitor bounds={() => [42, 58]} flipflops={4} onDecline={() => setDpr((d) => Math.max(Q.dprMin, +(d - 0.25).toFixed(2)))} onIncline={() => setDpr((d) => Math.min(Q.dpr, +(d + 0.25).toFixed(2)))} />}
      {!LOW && Q.dprMin < Q.dpr && <Sharpness dpr={dpr} set={setDpr} />}
      <Haze />
      <Outdoors><Sky sunPosition={SUN.clone().multiplyScalar(1000)} turbidity={4.5} rayleigh={2.2} mieCoefficient={0.004} mieDirectionalG={0.86} /></Outdoors>
      {/* Warm sun, cool sky fill, warm ground bounce: shadows go blue, never black. Indoors the fill drops away and the
          hall is lit by its fires and the sun through its windows. */}
      <SkyFill />
      <Sunlight />
      <WindClock />
      <SoftFill />
      <Suspense fallback={null}><HallWorld /><GameStage /><KeepDoors /></Suspense>
      {/* Each part of the land arrives on its own, so the realm shows as soon as the ground and keeps are in. */}
      <Outdoors>
        <Suspense fallback={null}><Terrain /><Water /><Roads /><Buildings /><Ready /></Suspense>
        <Suspense fallback={null}><Forest /></Suspense>
        <Suspense fallback={null}><Market /></Suspense>
        <Suspense fallback={null}><Grass /><Birds /><Smoke /></Suspense>
        {DEBUG_COLLIDE && <DebugCollide />}
      </Outdoors>
      <Suspense fallback={null}>{children}</Suspense>
      <Labels onPick={onPick} />
      <Camera focus={focus} />
      {!LOW && <Suspense fallback={null}><PostFX /></Suspense>}
    </Canvas>
  );
}

/** High quality only: hold full sharpness while the machine keeps up, and trade it for frames when it doesn't.
 * Every few seconds it looks at the frame rate. Too slow: draw a step fewer pixels. If that step bought nothing, the
 * slowness isn't the pixels (it's the machine's processor), so the step is taken back and the picture stays sharp. */
function Sharpness({ dpr, set }: { dpr: number; set: (d: number) => void }) {
  const s = useRef({ t: 0, n: 0, warm: 0, where: -1, before: 0, from: Q.dpr, tried: false, floor: Q.dprMin, good: 0, ups: 2 });
  useFrame((_, dt) => {
    const k = s.current;
    if (document.hidden || dt > 0.25) { k.t = 0; k.n = 0; return; } // a hidden tab or a loading hitch says nothing
    // A hall and the open land load the machine differently: what was learned in one doesn't hold in the other.
    if (k.where !== play.inside) { k.where = play.inside; k.floor = Q.dprMin; k.tried = false; k.t = 0; k.n = 0; k.warm = Math.min(k.warm, 5); return; }
    if (k.warm < 8) { k.warm += dt; return; }                        // shaders compile in the first seconds
    k.t += dt; k.n++;
    if (k.t < 3) return;
    const fps = k.n / k.t;
    k.t = 0; k.n = 0;
    if (k.tried) {
      k.tried = false;
      if (fps < k.before * 1.12) { k.floor = k.from; set(k.floor); return; }
    }
    if (fps < 44 && dpr > k.floor + 0.01) { k.before = fps; k.from = dpr; k.tried = true; k.good = 0; set(Math.max(k.floor, +(dpr - (fps < 26 ? 0.5 : 0.25)).toFixed(2))); }
    else if (fps > 57 && dpr < Q.dpr - 0.01 && k.ups > 0) { if (++k.good >= 6) { k.good = 0; k.ups--; set(Math.min(Q.dpr, +(dpr + 0.25).toFixed(2))); } }
    else k.good = 0;
  });
  return null;
}

/** Everything outside the halls: hidden (not unmounted) while you are inside one. */
export function Outdoors({ children }: { children: React.ReactNode }) {
  const inside = usePlay().inside >= 0;
  return <group visible={!inside}>{children}</group>;
}

function SkyFill() {
  const hall = usePlay().inside, inside = hall >= 0;
  const scene = useThree((s) => s.scene);
  const mood = inside ? moodOf(hall) : undefined;
  useEffect(() => {
    scene.environmentIntensity = inside ? 0.06 : 0.3;
    scene.background = new THREE.Color(mood ? mood.fog : '#c9b79a').multiplyScalar(mood ? 0.7 : 1);
  }, [inside, mood, scene]);
  // Each hall has its own fill (rooms.ts MOODS): cold blue off the ice, green in the marsh, almost none at the forge.
  return <hemisphereLight key={hall} args={mood ? [mood.sky, mood.ground, mood.fill] : ['#b8c8dc', '#6b5a3e', 0.85]} />;
}

/** The realm's one wind (wind.ts) and the sound of where you stand (ambience.ts), wound on with the frame clock. */
function WindClock() {
  useFrame(({ clock }) => {
    tickWind(clock.elapsedTime, me.x, me.z);
    tickAmbience(clock.elapsedTime, me.x, me.z, play.driving ? Math.abs(me.car.v) : 0, play.mode === 'play');
  });
  return null;
}

/** A dim studio environment so PBR characters keep readable faces when they walk into the sun. */
function SoftFill() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.3;
    if (import.meta.env.DEV) Object.assign(window, { __gl: gl, __scene: scene });
    return () => { scene.environment = null; env.dispose(); pm.dispose(); };
  }, [gl, scene]);
  return null;
}

/** Fly the camera to a seat when one is picked. */
function Camera({ focus }: { focus?: Focus }) {
  const controls = useRef<MapControlsImpl>(null);
  const goal = useRef<{ target: THREE.Vector3; pos: THREE.Vector3 } | null>(null);
  const { camera } = useThree();
  useEffect(() => {
    if (!focus) return;
    const target = new THREE.Vector3(focus.x, ground(focus.x, focus.z), focus.z);
    const dir = new THREE.Vector3(0.45, 0.62, 0.9).normalize();
    goal.current = { target, pos: target.clone().addScaledVector(dir, focus.dist) };
  }, [focus?.x, focus?.z, focus?.dist]);
  useFrame((_, dt) => {
    const c = controls.current, g = goal.current;
    if (!c || !g) return;
    const k = 1 - Math.exp(-dt * 2.2);
    c.target.lerp(g.target, k);
    camera.position.lerp(g.pos, k);
    if (camera.position.distanceTo(g.pos) < 0.5) goal.current = null;
    c.update();
  });
  // In play mode the camera is yours (Player.tsx); the map controls come back where you left off.
  const mode = usePlay().mode;
  const last = useRef<[number, number, number]>(START.target);
  if (mode === 'play') {
    last.current = [me.x, ground(me.x, me.z), me.z];
    return null;
  }
  return (
    <MapControls ref={controls} makeDefault target={last.current} minDistance={18} maxDistance={1500} maxPolarAngle={1.32} enableDamping dampingFactor={0.08} screenSpacePanning={false}
      onStart={() => { goal.current = null; }} />
  );
}

/** A map label that keeps a readable size: it shrinks a little with distance and fades out beyond `far`. */
function Tag({ position, far, z, children }: { position: [number, number, number]; far: number; z: number; children: React.ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  const at = new THREE.Vector3(...position);
  useFrame(({ camera }) => {
    const d = camera.position.distanceTo(at), e = el.current;
    if (!e) return;
    const s = THREE.MathUtils.clamp(520 / d, 0.62, 1);
    const o = THREE.MathUtils.clamp((far - d) / (far * 0.25), 0, 1);
    e.style.transform = `scale(${s.toFixed(3)})`;
    e.style.opacity = o.toFixed(2);
    e.style.visibility = o < 0.02 ? 'hidden' : 'visible';
  });
  return <Html position={position} center zIndexRange={[z, 0]}><div ref={el} className="tag">{children}</div></Html>;
}

function Labels({ onPick }: { onPick: (house: number | 'capital') => void }) {
  // In play the world speaks for itself: the radar, the markers and the area name do this job.
  const { mode, inside } = usePlay();
  if (mode === 'play' || inside >= 0) return null;
  return (
    <group>
      {HOUSES.map((h) => (
        <Tag key={h.id} position={[h.pos[0], ground(h.pos[0], h.pos[1]) + 54, h.pos[1]]} far={2400} z={20}>
          <button className="seat" onClick={() => onPick(h.id)} style={{ ['--c' as string]: h.colors[0], ['--c2' as string]: h.colors[1] }}>
            <i />
            <span><b>House {h.name}</b><small>{h.seat}</small></span>
          </button>
        </Tag>
      ))}
      <Tag position={[CAPITAL.pos[0] + 35, 70, CAPITAL.pos[1] - 40]} far={2400} z={20}>
        <button className="seat capital" onClick={() => onPick('capital')}><span><b>Emberfall</b><small>the Ashen Throne</small></span></button>
      </Tag>
      {LANDMARKS.map((l) => (
        <Tag key={l.name} position={[l.pos[0], ground(l.pos[0], l.pos[1]) + 14, l.pos[1]]} far={700} z={10}>
          <div className="landmark"><b>{l.name}</b><small>{l.note}</small></div>
        </Tag>
      ))}
    </group>
  );
}

/** Air between you and the hills. On the map it only softens the far edge; on foot it starts close, so the
 * distance goes warm and pale and the near ground stays rich: the oldest trick for depth. */
function Haze() {
  const scene = useThree((s) => s.scene);
  const { mode, inside } = usePlay();
  useEffect(() => {
    const m = inside >= 0 ? moodOf(inside) : undefined;
    scene.fog = m ? new THREE.Fog(m.fog, m.near, m.far) : mode === 'play' ? new THREE.Fog('#d8c6a6', 90, 1150) : new THREE.Fog('#c9b49a', 700, 2600);
  }, [scene, mode, inside]);
  return null;
}

