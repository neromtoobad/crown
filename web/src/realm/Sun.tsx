// The sun and its shadows. Two shadow maps: a tight one around what you are looking at, so near shadows are crisp,
// and a wide one for everything beyond it, so far trees and walls still stand on the ground, only softer.
import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { MapControls as MapControlsImpl } from 'three-stdlib';
import { me, play } from './play.ts';
import { Q } from './quality.ts';
import { moodOf, roomOf } from './rooms.ts';

export const SUN = new THREE.Vector3(-0.6, 0.42, 0.5).normalize();
// The shadow cameras look down the sun's ray with world-up as their up: these are their sideways and upward axes.
// They follow the sun as the day moves it (DayNight.tsx).
const RIGHT = new THREE.Vector3(), UP = new THREE.Vector3(), axesFor = new THREE.Vector3();
function axes() {
  if (axesFor.equals(SUN)) return;
  axesFor.copy(SUN);
  RIGHT.crossVectors(new THREE.Vector3(0, 1, 0), SUN).normalize();
  UP.crossVectors(SUN, RIGHT).normalize();
}
axes();
const at = new THREE.Vector3(), fwd = new THREE.Vector3(), farAt = new THREE.Vector3(), farDrawn = new THREE.Vector3(1e9, 0, 0);

/** Move a shadow box's centre onto its own texel grid, so shadow edges hold still while the box follows you. */
function snap(c: THREE.Vector3, texel: number) {
  const r = Math.round(c.dot(RIGHT) / texel) * texel, u = Math.round(c.dot(UP) / texel) * texel, d = c.dot(SUN);
  c.set(0, 0, 0).addScaledVector(RIGHT, r).addScaledVector(UP, u).addScaledVector(SUN, d);
}
function box(l: THREE.DirectionalLight, centre: THREE.Vector3, span: number) {
  l.position.copy(centre).addScaledVector(SUN, 1200);
  l.target.position.copy(centre);
  l.target.updateMatrixWorld();
  const cam = l.shadow.camera;
  if (Math.abs(cam.right - span) > 0.5) { cam.left = -span; cam.right = span; cam.top = span; cam.bottom = -span; cam.updateProjectionMatrix(); }
}

// ---- The second shadow map is read by every lit material through one change to three's own light shader.
// When exactly two directional lights cast shadows, the first is the sun and the second is its far shadow map: the
// sun's light is shadowed by the near map inside the near box, by the far map outside it, blended across the seam.
// The second light gives no light of its own. With one shadow-casting sun (Low, the model viewers) nothing changes.
const MARK = '/* crown: two sun shadow maps */';
if (!THREE.ShaderChunk.lights_fragment_begin.includes(MARK)) {
  const src = THREE.ShaderChunk.lights_fragment_begin;
  const a = src.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), b = src.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  const shadowLine = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
  const lightLine = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  let dir = src.slice(a, b);
  if (a >= 0 && b > a && dir.includes(shadowLine) && dir.includes(lightLine)) {
    dir = dir.replace(shadowLine, `${MARK}
		#if ( UNROLLED_LOOP_INDEX == 0 ) && ( NUM_DIR_LIGHT_SHADOWS == 2 )
		if ( directLight.visible && receiveShadow ) {
			vec3 crownNear = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w;
			float crownSeam = smoothstep( 0.84, 0.98, max( abs( crownNear.x - 0.5 ), abs( crownNear.y - 0.5 ) ) * 2.0 );
			float crownShadow = 1.0;
			if ( crownSeam < 1.0 ) crownShadow = getShadow( directionalShadowMap[ 0 ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] );
			if ( crownSeam > 0.0 ) {
				DirectionalLightShadow crownFar = directionalLightShadows[ 1 ];
				vec3 crownFarAt = vDirectionalShadowCoord[ 1 ].xyz / vDirectionalShadowCoord[ 1 ].w;
				float crownEnd = smoothstep( 0.8, 1.0, max( abs( crownFarAt.x - 0.5 ), abs( crownFarAt.y - 0.5 ) ) * 2.0 );
				float crownFarShadow = getShadow( directionalShadowMap[ 1 ], crownFar.shadowMapSize, crownFar.shadowIntensity, crownFar.shadowBias, crownFar.shadowRadius, vDirectionalShadowCoord[ 1 ] );
				crownShadow = mix( crownShadow, mix( crownFarShadow, 1.0, crownEnd ), crownSeam );
			}
			directLight.color *= crownShadow;
		}
		#else
		${shadowLine}
		#endif`).replace(lightLine, `#if ! ( defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX == 1 ) && ( NUM_DIR_LIGHT_SHADOWS == 2 ) )
		${lightLine}
		#endif`);
    THREE.ShaderChunk.lights_fragment_begin = src.slice(0, a) + dir + src.slice(b);
  } else console.warn('[crown] three.js changed its light shader: the far shadow map is off');
}
const CASCADES = Q.shadowFar > 0 && THREE.ShaderChunk.lights_fragment_begin.includes(MARK);

/** A low golden sun. Its near shadow box sits ahead of you along your view and stays tight; the far one is redrawn
 * only now and then, because at that distance nothing small can be seen moving. */
export function Sunlight() {
  const light = useRef<THREE.DirectionalLight>(null), far = useRef<THREE.DirectionalLight>(null);
  const controls = useThree((s) => s.controls) as unknown as MapControlsImpl | null;
  const frame = useRef(0), lit = useRef(-2);
  useFrame(({ camera, gl }) => {
    const l = light.current;
    if (!l) return;
    const playing = play.mode === 'play', inside = play.inside >= 0, n = frame.current++;
    axes();
    // Indoors the sun is what comes through the windows, in the hall's own colour (rooms.ts MOODS).
    if (lit.current !== play.inside) {
      lit.current = play.inside;
      const m = inside ? moodOf(play.inside) : undefined;
      l.color.set(m ? m.sun : '#ffd29a'); l.intensity = m ? m.sunPower : 3.3;
    }
    const t = playing ? at.set(me.x, 0, me.z) : at.copy(controls?.target ?? at.set(0, 0, 0));
    const away = !playing && camera.position.distanceTo(t) > 450;
    // Far out on the map, only tiny figures move: redraw the shadow maps every third frame.
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = !away || n % 3 === 0;
    let span: number;
    if (!playing) span = THREE.MathUtils.clamp(camera.position.distanceTo(t) * 0.9, 120, 1100);
    else if (!CASCADES) span = play.driving ? 150 : 95;
    else {
      // With a far map behind it, the near box can be small and sit where you are looking, not around your back.
      span = inside ? 44 : play.driving ? 105 : 58;
      camera.getWorldDirection(fwd); fwd.y = 0;
      if (fwd.lengthSq() > 1e-4) t.addScaledVector(fwd.normalize(), span * (inside ? 0.3 : 0.55));
    }
    snap(t, (2 * span) / l.shadow.mapSize.x);
    box(l, t, span);
    const f = far.current;
    if (!f) return;
    let fspan: number;
    if (inside) { const r = roomOf(play.inside); farAt.set(r.x, 0, r.z); fspan = Math.max(r.w, r.d) * 0.62 + 8; }
    else if (playing) { farAt.set(me.x, 0, me.z).addScaledVector(fwd, 140); fspan = 430; }
    else { farAt.copy(t); fspan = Math.min(2600, span * 2.4); }
    snap(farAt, (2 * fspan) / f.shadow.mapSize.x);
    // Redraw it every eighth frame, or at once when you have jumped somewhere else (a door, the map).
    const jumped = farAt.distanceTo(farDrawn) > fspan * 0.5;
    f.shadow.autoUpdate = false;
    if (jumped || n % 8 === 0) { box(f, farAt, fspan); farDrawn.copy(farAt); f.shadow.needsUpdate = true; }
  });
  return (
    <>
      <directionalLight ref={light} color="#ffd29a" intensity={3.3} castShadow shadow-mapSize={[Q.shadow, Q.shadow]} shadow-bias={-0.0004} shadow-normalBias={CASCADES ? 0.45 : 0.6} shadow-camera-far={3000} />
      {CASCADES && <directionalLight ref={far} color="#000000" intensity={0} castShadow shadow-mapSize={[Q.shadowFar, Q.shadowFar]} shadow-bias={-0.0012} shadow-normalBias={Q.shadowFar >= 4096 ? 1.6 : 2.8} shadow-camera-far={3000} />}
    </>
  );
}
