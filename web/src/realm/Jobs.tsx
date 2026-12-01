// Jobs on the street, in the world: the person in each town with work going (by the well, a gold "!" bobbing over
// their head while they have some), and the cutpurse you chase on a thief job. The jobs themselves are in jobs.ts.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { walkY } from './bridges.ts';
import { crowd } from './collide.ts';
import { Mover, useMoves } from './moves.ts';
import { me, play } from './play.ts';
import { DOWN_FOR, fallen, useCrowd, useSolid } from './People.tsx';
import { MARKER } from './Story.tsx';
import { OFFER, jobs, offering, placeGivers, thiefBody, tickJobs, type JobGiver } from './jobs.ts';

/** Drawn only this near the camera (the "!" carries much further). */
const SHOW = 170, MARK = 420;

export function Jobs() {
  const [ready, setReady] = useState(false);
  useFrame(({ clock }, dt) => {
    if (!ready) { if (placeGivers()) setReady(true); return; }
    tickJobs(clock.elapsedTime, Math.min(dt, 0.1));
  });
  if (!ready) return null;
  return (
    <>
      {jobs.givers.map((g) => <Giver key={g.town} g={g} />)}
      <Thief />
    </>
  );
}

const mark = (() => {
  let m: THREE.SpriteMaterial | undefined;
  return () => {
    if (m) return m;
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d')!;
    x.fillStyle = MARKER; x.strokeStyle = 'rgba(26,19,12,0.9)'; x.lineWidth = 7;
    x.beginPath(); x.arc(64, 64, 52, 0, Math.PI * 2); x.fill(); x.stroke();
    x.fillStyle = '#1a130c'; x.font = '900 84px Inter, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('!', 64, 70);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return (m = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }));
  };
})();

/** "Wynn, a carter" with what they have going under it. */
function plate(name: string, line: string) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 124;
  const x = c.getContext('2d')!;
  x.textAlign = 'center'; x.shadowColor = 'rgba(0,0,0,0.95)'; x.shadowBlur = 8;
  x.font = '700 40px "Cinzel", Georgia, serif'; x.fillStyle = '#fff3d6'; x.fillText(name, 256, 46);
  x.font = 'italic 30px Georgia, serif'; x.fillStyle = MARKER; x.fillText(line, 256, 94);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false });
}

function Giver({ g }: { g: JobGiver }) {
  const gltf = useGLTF(`/models/${g.body}.glb`);
  const clips = useMoves();
  const y = walkY(g.x, g.z);
  const obj = useMemo(() => {
    const o = cloneSkinned(gltf.scene);
    o.scale.setScalar(2.2);
    o.traverse((x) => { if ((x as THREE.Mesh).isMesh) { x.castShadow = true; x.frustumCulled = false; } });
    o.position.set(g.x, y, g.z); o.rotation.y = g.face;
    Object.assign(o.userData, { kind: g.body === 'peasant-f' ? 'woman' : 'man', name: `${g.name}, ${g.role}` });
    return o;
  }, [gltf, g, y]);
  useEffect(() => { crowd.add(obj as never); return () => { crowd.delete(obj as never); }; }, [obj]);
  const mover = useMemo(() => { const m = new Mover(new THREE.AnimationMixer(obj), obj, clips); m.play('idle', 0, false, Math.random()); return m; }, [obj, clips]);
  const plateRef = useRef<THREE.Sprite>(null), markRef = useRef<THREE.Sprite>(null);
  const shown = useRef('');
  useFrame(({ camera, clock }, dt) => {
    const cd = Math.hypot(camera.position.x - g.x, camera.position.z - g.z), d = Math.hypot(me.x - g.x, me.z - g.z);
    const open = offering(g), out = play.inside < 0;
    obj.visible = cd < SHOW && out;
    if (obj.visible) {
      // Turn to face you as you come up to ask; talk with their hands while you're close.
      const want = d < 12 ? Math.atan2(me.x - g.x, me.z - g.z) : g.face;
      let dy = want - obj.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); obj.rotation.y += dy * Math.min(1, dt * 4);
      mover.play(open && d < 12 ? 'talk' : 'idle', 0.6);
      mover.mixer.update(Math.min(dt, 0.1));
    }
    const p = plateRef.current;
    if (p) {
      const line = open ? OFFER[g.next] : jobs.run?.giver === g ? 'Waiting on you' : 'Nothing just now';
      if (line !== shown.current) { shown.current = line; (p.material as THREE.SpriteMaterial).map?.dispose(); p.material.dispose(); p.material = plate(`${g.name}, ${g.role}`, line); }
      p.visible = d < 45 && out;
      p.material.opacity = Math.min(1, (45 - d) / 12);
    }
    const m = markRef.current;
    if (m) {
      m.visible = open && out && play.mode === 'play' && cd < MARK && d > 3;
      const s = Math.max(2, cd * 0.036);
      m.scale.setScalar(s);
      m.position.y = y + 6.4 + s * 0.4 + Math.sin(clock.elapsedTime * 2.6) * 0.25;
    }
  });
  return (
    <group>
      <primitive object={obj} />
      <sprite ref={plateRef} position={[g.x, y + 5.3, g.z]} scale={[6.6, 1.6, 1]} renderOrder={5} />
      <sprite ref={markRef} material={mark()} position={[g.x, y + 7, g.z]} renderOrder={6} />
    </group>
  );
}

/** The cutpurse: runs while there's a thief job on, lies where you brought him down, then slinks off out of sight. */
function Thief() {
  const [body] = useCrowd('/models/peasant-m.glb', 1, 2.2, 1, 'man', 'the thief');
  useSolid(useMemo(() => [body.obj], [body]));
  useEffect(() => { thiefBody.obj = body.obj; return () => { thiefBody.obj = undefined; }; }, [body]);
  const run = useRef<object>();
  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1), now = clock.elapsedTime;
    const j = jobs.run, th = j?.kind === 'thief' ? j.thief : undefined;
    const u = body.obj.userData as { down?: number; thief?: boolean; canFall?: boolean; noDive?: boolean; shouted?: boolean };
    // A new chase: on his feet again.
    if (th && run.current !== th) { run.current = th; Object.assign(u, { down: undefined, thief: true, canFall: true, noDive: true, shouted: true }); }
    // Gone once he's lain there a while (or with no chase on).
    if (u.down !== undefined ? now - u.down >= 8 : !th) { body.obj.visible = false; body.obj.position.set(1e5, -500, 1e5); u.canFall = false; return; }
    body.obj.visible = play.inside < 0;
    if (u.down !== undefined) {
      // Down: the knock-down and lying there (he's gone before he'd get up and shake a fist).
      fallen(body, body.mover, Math.min(now - u.down, DOWN_FOR - 0.01));
      u.shouted = true;
    } else if (th) {
      body.obj.position.set(th.x, walkY(th.x, th.z), th.z);
      body.obj.rotation.y = th.yaw;
      body.mover.play('run', 0.2);
    }
    body.mixer.update(dt);
  });
  return <primitive object={body.obj} />;
}
