// The photographed surfaces the realm is made of: grass, dirt and rock on the ground, stone and wood in the halls,
// the keeps and the props. At High and Ultra quality they are 2K photographs with a bump map each (CC0, from
// Poly Haven; tools/prep_tex_hd.py fetches them). At Low they are the lighter 1K set with no bumps.
import { useMemo } from 'react';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import AVG from './texAvg.json';
import AVG_HD from './texAvgHd.json';
import { Q } from './quality.ts';

export type SurfaceName = 'grass' | 'dirt' | 'rock' | 'stone' | 'wood';
export interface Surface { map: THREE.Texture; bump?: THREE.Texture; avg: number[] }

/** What each surface was before the 2K set: the file it used, which is still what Low loads. */
const LITE: Record<SurfaceName, string> = { grass: 'grass', dirt: 'dirt', rock: 'rock', stone: 'rock', wood: 'bark' };
export const HD = Q.hd;
export const surfaceUrl = (n: SurfaceName) => (HD ? `/tex/hd/${n}.webp` : `/tex/${LITE[n]}.jpg`);
export const bumpUrl = (n: SurfaceName) => `/tex/hd/${n}_n.webp`;
export const surfaceAvg = (n: SurfaceName): number[] => (HD ? (AVG_HD as Record<string, number[]>)[n] : (AVG as Record<string, number[]>)[LITE[n]]);

/** Set a tiling texture up the way every surface here is used. The 2K set tiles cleanly; the 1K set is mirrored
 *  so its seams never line up. Bump maps hold directions, not colours. */
export function tiling(t: THREE.Texture, colour = true) {
  t.wrapS = t.wrapT = HD ? THREE.RepeatWrapping : THREE.MirroredRepeatWrapping;
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = Q.aniso;
  t.needsUpdate = true;
  return t;
}

/** Load surfaces by name, ready to hand to a material. */
export function useSurfaces(...names: SurfaceName[]): Surface[] {
  const urls = HD ? [...names.map(surfaceUrl), ...names.map(bumpUrl)] : names.map(surfaceUrl);
  const maps = useTexture(urls);
  return useMemo(() => names.map((n, i) => ({
    map: tiling(maps[i]),
    bump: HD ? tiling(maps[names.length + i], false) : undefined,
    avg: surfaceAvg(n),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [maps]);
}
export const preloadSurfaces = (...names: SurfaceName[]) => names.forEach((n) => { useTexture.preload(surfaceUrl(n)); if (HD) useTexture.preload(bumpUrl(n)); });
