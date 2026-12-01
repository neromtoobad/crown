// The time of day and the weather. One day in Vael passes in 24 minutes of play (a game minute a second), starting
// mid-morning. The sun comes up at half past five and sets at half past eight; dusk lights the lamps and windows, most
// folk go home, the Watch thins out, and a blue moon lights the night until dawn.
// Now and then it rains, or a fog comes down (mostly around dawn). `?hour=21` starts at that hour, `?weather=rain`
// (or fog, clear) fixes the weather: both for checks and filming.
import * as THREE from 'three';

export type Weather = 'clear' | 'rain' | 'fog';
const q = new URLSearchParams(location.search);
const startHour = Number(q.get('hour'));
const fixed = (['clear', 'rain', 'fog'] as const).find((w) => w === q.get('weather'));

/** Seconds of play for one whole day. */
export const DAY_SECONDS = 24 * 60;

export const sky = {
  /** 0 to 24. */
  hour: Number.isFinite(startHour) && q.has('hour') ? ((startHour % 24) + 24) % 24 : 9.5,
  weather: (fixed ?? 'clear') as Weather,
  /** How far each has come in (0 to 1): they ease in and out over a game hour or so. */
  rain: fixed === 'rain' ? 1 : 0, fog: fixed === 'fog' ? 1 : 0,
  /** 0 by day, 1 in the dead of night (dusk and dawn in between). */
  night: 0,
  /** Lamps and windows: on from dusk, off after dawn. */
  lamps: 0,
  /** Game hour when the weather next changes its mind. */
  next: NaN,
  /** Time stood still (a test, or a film shot). */
  stop: q.has('hour') && q.has('stophour'),
};
if (import.meta.env.DEV) Object.assign(window, { __sky: sky });

/** The sun's height: sine of its elevation (negative below the horizon). */
export function sunHeight(h = sky.hour) {
  if (h < 4.5 || h > 21.5) return -0.4;
  return Math.sin(Math.PI * (h - 5.5) / 15) * 0.72;
}
/** Where the sun (or by night, the moon) is: a unit vector pointing at it. At five in the afternoon it sits where the
 *  realm's old fixed sun was, low and golden in the south-west. */
const A0 = Math.atan2(-0.6, 0.5);
export function lightDir(out: THREE.Vector3, h = sky.hour) {
  const s = sunHeight(h);
  if (s > 0) {
    const e = Math.asin(Math.min(0.99, s)), a = A0 + (h - 17) * 0.19;
    return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
  }
  // The moon: high in the other half of the sky, drifting slowly over the night.
  const n = ((h + 24 - 20.5) % 24) / 9, a = A0 + Math.PI + (n - 0.5) * 1.6, e = 0.55 + Math.sin(n * Math.PI) * 0.35;
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
}
/** The sun's own height for the sky picture: below the horizon at night so the sky goes dark. */
export function skySun(out: THREE.Vector3, h = sky.hour) {
  const s = sunHeight(h), a = A0 + (h - 17) * 0.19, e = Math.asin(Math.max(-0.99, Math.min(0.99, s)));
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Wind the clock on. `playing`: the day only passes while you play (the map keeps the afternoon light). */
export function tickSky(dt: number, playing: boolean) {
  if (playing && !sky.stop) sky.hour = (sky.hour + (dt * 24) / DAY_SECONDS) % 24;
  const h = playing ? sky.hour : 17;
  const s = sunHeight(h);
  sky.night = 1 - smooth(-0.16, 0.08, s);
  sky.lamps = 1 - smooth(0.03, 0.15, s);
  // The weather changes its mind every few hours: mostly clear, sometimes rain, fog mostly in the early morning.
  if (!fixed && playing) {
    if (Number.isNaN(sky.next)) sky.next = (sky.hour + 3 + Math.random() * 3) % 24;
    const until = (sky.next - sky.hour + 24) % 24;
    if (until < 0.02 || until > 12) {
      const r = Math.random(), dawn = sky.hour > 3 && sky.hour < 8;
      sky.weather = r < (dawn ? 0.35 : 0.1) ? 'fog' : r < (dawn ? 0.5 : 0.32) ? 'rain' : 'clear';
      sky.next = (sky.hour + 3 + Math.random() * 4) % 24;
    }
  }
  const k = Math.min(1, dt * 0.08);
  sky.rain += ((playing && sky.weather === 'rain' ? 1 : 0) - sky.rain) * k;
  sky.fog += ((playing && sky.weather === 'fog' ? 1 : 0) - sky.fog) * k;
}

/** "7:40 pm" */
export function clockText(h = sky.hour) {
  const H = Math.floor(h), M = Math.floor((h - H) * 60 / 10) * 10, h12 = H % 12 || 12;
  return `${h12}:${String(M).padStart(2, '0')} ${H < 12 ? 'am' : 'pm'}`;
}
/** "Morning", "Dusk", "Night"… */
export function partOfDay(h = sky.hour) {
  if (h >= 4.5 && h < 6.5) return 'Dawn';
  if (h >= 6.5 && h < 12) return 'Morning';
  if (h >= 12 && h < 17) return 'Afternoon';
  if (h >= 17 && h < 19) return 'Evening';
  if (h >= 19 && h < 21) return 'Dusk';
  return 'Night';
}

/** How brightly the windows of cottages and townhouses glow (a shader uniform: Props.tsx reads it, DayNight sets it). */
export const windowGlow = { value: 0 };
/** How much daylight there is (1 by day, low at night): for things that light themselves, like chimney smoke. */
export const daylight = { value: 1 };
