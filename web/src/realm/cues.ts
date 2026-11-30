// Small sounds and voices that follow what you do, watched from one place so the scenes don't have to call them:
// a door when you step into or out of a hall, a page when a book opens, a click on any panel button, and the Mint
// clerk's word on the market when you walk up to the counter (at most once every few minutes).
import { play } from './play.ts';
import { click, door, page } from './sound.ts';
import { hasEvent, playVoice } from './vo.ts';
import { bark } from './barks.ts';

const CLERK: Record<string, string> = {
  'mint.calm': 'Fair prices today, my lord. Nobody’s rushing anything.',
};
let clerkAt = -1e9, lastClerk = '';

/** What the clerk says. The house markets are gone (one coin now, $CROWN), so it's plain small talk. */
function clerkLine() {
  return 'mint.calm';
}

function clerk() {
  const now = performance.now() / 1000;
  if (now - clerkAt < 180) return;
  clerkAt = now;
  let id = clerkLine();
  // Calm twice running is dull: skip it the second time.
  if (id === 'mint.calm' && lastClerk === 'mint.calm') return;
  lastClerk = id;
  if (!hasEvent(id)) id = 'mint.calm';
  bark.text = CLERK[id]; bark.who = 'The Mint clerk'; bark.at = now;
  setTimeout(() => void playVoice(id, { gain: 0.8 }), 250);
}

let inside = play.inside, panel = '';
function watch() {
  if (play.inside !== inside) { if (play.mode === 'play') door(); inside = play.inside; }
  const p = play.panel?.panel ?? '';
  if (p !== panel) {
    if (p === 'seals' || p === 'library') page();
    if (p === 'mint') clerk();
    panel = p;
  }
}

if (typeof window !== 'undefined') {
  setInterval(watch, 120);
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement | null)?.closest?.('button');
    if (b && !b.disabled && b.closest('.panel, .pause, .seat-picker')) click();
  }, true);
}

