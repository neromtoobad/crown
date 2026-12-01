// The Watch: how badly the law of Vael wants you, from 0 to 5. Knock someone flat, take a cart or a House chariot,
// or run down a watchman, and it rises; stay out of their sight long enough and it falls a step at a time. Let them
// reach you and you pay a fine from the practice purse (never the chain), and it's over. Watch.tsx sends the men.
import { emitPlay, me, play } from './play.ts';
import { ledger, spend } from './ledger.ts';
import { say } from './missions.ts';
import { ride } from './ride.ts';
import { nearestFree } from './collide.ts';

export type Crime = 'knock' | 'cart' | 'chariot' | 'watchman';
const WEIGHT: Record<Crime, number> = { knock: 1, cart: 2, chariot: 3, watchman: 2 };
/** What they fine you at each level, in practice $CROWN. */
export const FINE = [0, 20, 40, 75, 120, 200];

export const watch = {
  level: 0,
  /** Seconds since any of the Watch had you in sight. */
  unseen: 0,
  /** When it last rose (performance seconds), for the HUD's flash. */
  rose: -99,
  /** Bumped when they catch you: the men stand down and walk off. */
  caught: 0,
};
if (import.meta.env.DEV) Object.assign(window, { __watch: watch });

/** How long out of their sight before the level drops one step. */
export const LOSE_AFTER = (level: number) => 9 + level * 4;

export function crime(c: Crime) {
  if (play.mode !== 'play' || play.racing || play.game) return;
  watch.level = Math.min(5, watch.level + WEIGHT[c]);
  watch.unseen = 0;
  watch.rose = performance.now() / 1000;
  emitPlay();
}

/** They have you: off the cart or chariot if you're on one, pay up, and the Watch stands down. */
export function caught() {
  const lvl = watch.level;
  if (!lvl) return;
  const fine = FINE[lvl], paid = Math.min(fine, Math.floor(ledger.crown));
  if (paid > 0) spend(paid, 'Fined by the Watch');
  if (play.driving) {
    play.driving = false;
    if (ride.now) ride.now.on = false;
    [me.x, me.z] = nearestFree(me.x + Math.cos(me.yaw) * 4.2, me.z - Math.sin(me.yaw) * 4.2, 0.9, true);
    me.speed = 0;
  }
  watch.level = 0; watch.unseen = 0; watch.caught++;
  const short = paid < fine ? ` They wanted ${fine}, but that's all you had.` : '';
  say([{ who: 'A watchman of Vael', text: `That's enough, my lord. The fine is ${paid} practice $CROWN.${short} Mind the law in Vael.` }]);
  emitPlay();
}
