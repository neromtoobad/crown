// A cart or chariot you took off the road. Traffic.tsx owns the vehicles and draws this one wherever `ride.now` has
// it; Player.tsx drives it (the same handling as your own chariot, with a cart's top speed). Your own chariot stays
// parked where you left it.
export type RideKind = 'cart' | 'chariot';
export interface Ride {
  /** Which vehicle in the traffic it is. */
  veh: number; kind: RideKind; house: number; name: string;
  /** Where the car (the cart's bed, the chariot's car) is and which way it faces; its speed and the horses' stride. */
  x: number; z: number; yaw: number; v: number; boost: number; cool: number; gait: number; lat?: number;
  /** You're on it (driving). False once you step down: it stands where you left it until you're well away. */
  on: boolean;
  /** Lent to you for a street job (jobs.ts): taking it is no crime, and nobody runs for the guards. */
  hired?: boolean;
  /** Kept where you left it however far you go (a job still needs it). */
  keep?: boolean;
}
export const ride: { now?: Ride } = {};

/** Top speed (units a second) and how far ahead of the car the horses' heads reach, by kind. */
export const RIDE_MAX: Record<RideKind, number> = { cart: 13, chariot: 30 };

/** Set by Traffic.tsx: the cart or chariot within reach of a point (one you left standing included), and taking it. */
export const takeable = {
  find: (_x: number, _z: number): { veh: number; what: string; hired?: boolean } | undefined => undefined,
  take: (_veh: number, _now: number): Ride | undefined => undefined,
};

/** Set by Traffic.tsx for street jobs (jobs.ts): lend a cart, and put a house chariot on a race route. */
export const lend = {
  /** A cart standing on the road nearest (x, z), yours to drive (not taken from anyone in sight). */
  cart: (_x: number, _z: number): Ride | undefined => undefined,
  /** A house chariot waiting at the start of `route` (points along the road); its vehicle number. */
  racer: (_route: { x: number; z: number }[]): number | undefined => undefined,
  /** Off it goes at `speed` along the route. */
  go: (_veh: number, _speed: number) => {},
  /** How far along the route it is (0 to 1), and where. */
  where: (_veh: number): { k: number; x: number; z: number } | undefined => undefined,
  /** Back to ordinary traffic on the nearest road. */
  done: (_veh: number) => {},
};
if (import.meta.env.DEV) Object.assign(window, { __ride: ride });
