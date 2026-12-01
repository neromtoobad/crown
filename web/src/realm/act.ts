// What pressing E does at a place: walk through a door (or knock at a barred one), start a hall game, or open the place's panel.
import { openPanel, type Prompt } from './play.ts';
import { enterRoom, leaveRoom } from './rooms.ts';
import { startGame } from '../games/host.ts';
import { barred, hallOpen, say, scribes } from './missions.ts';
import { HOUSES } from './layout.ts';
import { enterShop, shopNear } from './shops.ts';
import { me } from './play.ts';

export function act(p: Prompt) {
  if (p.panel === 'enter' && p.house! < HOUSES.length && !hallOpen(p.house!)) return say(barred(p.house!));
  if (p.panel === 'shop-door') { const s = shopNear(me.x, me.z); if (s) enterShop(s); return; }
  if (p.panel === 'enter') return enterRoom(p.house!);
  if (p.panel === 'leave') return leaveRoom();
  if (p.panel === 'game') return startGame(p.house!);
  if (p.panel === 'scribes') return say(scribes());
  openPanel(p);
}
