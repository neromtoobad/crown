// How sharp and how heavy the picture is. Three levels, chosen in the pause menu and kept in this browser.
// Low is what phones get. High is the desktop default: full screen sharpness that steps down by itself if the
// machine falls behind. Ultra holds full sharpness whatever the frame rate, with the finest shadows and shading.
export type Quality = 'low' | 'high' | 'ultra';

const P = typeof window !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
export const TOUCH = typeof window !== 'undefined' && (P.has('touch') || matchMedia('(pointer: coarse)').matches);

const KEY = 'crown.quality';
const pick = (v: string | null | undefined): Quality | undefined => (v === 'low' || v === 'high' || v === 'ultra' ? v : undefined);
const saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
/** ?q=low|high|ultra (or the older ?low) wins for one visit; then the saved choice; then the device's default. */
export const QUALITY: Quality = pick(P.get('q')) ?? (P.has('low') ? 'low' : undefined) ?? pick(saved) ?? (TOUCH ? 'low' : 'high');
/** Lighter rendering: lower resolution, smaller shadows, no post effects, fewer people. */
export const LOW = QUALITY === 'low';

/** The levels a device is offered. Phones don't get Ultra. */
export const QUALITIES: Quality[] = TOUCH ? ['low', 'high'] : ['low', 'high', 'ultra'];
export const QUALITY_NAME: Record<Quality, string> = { low: 'Low', high: 'High', ultra: 'Ultra' };

/** Save a new level. The renderer is built once for a level, so the page reloads to apply it. */
export function setQuality(v: Quality) {
  try { localStorage.setItem(KEY, v); } catch { /* private window: the choice lasts until the tab closes */ }
  const u = new URL(location.href);
  u.searchParams.delete('q'); u.searchParams.delete('low');
  location.replace(u.toString());
}

const SCREEN = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
export interface Level {
  /** Pixels drawn per screen pixel: where it starts, and how far it may fall when frames drop. */
  dpr: number; dprMin: number;
  /** Samples per pixel on edges (MSAA) in the post-effects chain. */
  msaa: number;
  /** The sun's shadow near you, and the wide soft one beyond it (0: none). */
  shadow: number; shadowFar: number;
  /** Ambient shading at full or half resolution. */
  aoFull: boolean;
  /** How well ground and wall textures hold up at a slant. */
  aniso: number;
  /** The 2K surfaces with bump maps. */
  hd: boolean;
}
export const Q: Level = {
  low: { dpr: Math.min(1.5, SCREEN), dprMin: 0.85, msaa: 0, shadow: 1536, shadowFar: 0, aoFull: false, aniso: 4, hd: false },
  high: { dpr: SCREEN, dprMin: Math.min(1.25, SCREEN), msaa: 2, shadow: 4096, shadowFar: 2048, aoFull: false, aniso: 8, hd: true },
  ultra: { dpr: SCREEN, dprMin: SCREEN, msaa: 4, shadow: 4096, shadowFar: 4096, aoFull: true, aniso: 16, hd: true },
}[QUALITY];

/** Edge samples for the sharpness being drawn right now. Measured on an M1 Pro, extra samples cost about a third
 *  more frame time, as much as the step from 1.5x to 2x sharpness does. So High spends its budget on sharpness: at
 *  full Retina sharpness the extra pixels smooth the edges and it takes no samples; it adds them only once it has
 *  eased the sharpness off. Ultra always takes them. */
export const samplesAt = (dpr: number) => (QUALITY === 'ultra' || dpr < 1.75 ? Q.msaa : 0);

// For checks: ?dpr=1.5 and ?msaa=2 override the level's numbers for one visit.
if (P.has('dpr')) { Q.dpr = +P.get('dpr')!; Q.dprMin = Q.dpr; }
if (P.has('msaa')) Q.msaa = +P.get('msaa')!;
if (P.has('hd')) Q.hd = P.get('hd') !== '0';
if (P.has('far')) Q.shadowFar = +P.get('far')!;
if (P.has('aniso')) Q.aniso = +P.get('aniso')!;

if (import.meta.env.DEV && typeof window !== 'undefined') Object.assign(window, { __quality: { QUALITY, Q, setQuality } });
