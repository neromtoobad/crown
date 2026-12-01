// A cart or chariot you took off the road. Traffic.tsx owns the vehicles and draws this one wherever `ride.now` has
// it; Player.tsx drives it (the same handling as your own chariot, with a cart's top speed). Your own chariot stays
// parked where you left it.
export type RideKind = 'cart' | 'chariot';
export interface Ride {
  /** Which vehicle in the traffic it is. */
  veh: number; kind: RideKind; house: number; name: string;
  /** Where the car (the cart's bed, the chariot's car) is and which way it faces; its speed and the horses' stride. */
  x: number; z: number; yaw: number; v: number; boost: number; cool: number; gait: number;
  /** You're on it (driving). False once you step down: it stands where you left it until you're well away. */
  on: boolean;
}
export const ride: { now?: Ride } = {};

/** Top speed (units a second) and how far ahead of the car the horses' heads reach, by kind. */
export const RIDE_MAX: Record<RideKind, number> = { cart: 13, chariot: 30 };

/** Set by Traffic.tsx: the cart or chariot within reach of a point (one you left standing included), and taking it. */
export const takeable = {
  find: (_x: number, _z: number): { veh: number; what: string } | undefined => undefined,
  take: (_veh: number, _now: number): Ride | undefined => undefined,
};
if (import.meta.env.DEV) Object.assign(window, { __ride: ride });
