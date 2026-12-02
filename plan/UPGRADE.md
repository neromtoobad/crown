# Crown: the living realm

30 Nov 2026. The goal: Crown should look sharp, play without glitches, and feel like an open world you can mess about in, the way GTA does, in our own medieval setting. Nobody stands frozen. This plan takes in everything from [POLISH.md](POLISH.md) and goes further.

## What I found today

I opened all nine hall games on the local build and looked at the first screen of each. I did not play every round to the end, so step 1 below starts with a full play-through.

| Where | What's wrong |
|---|---|
| **Whole game** | The picture is drawn at 1.5× and stretched to fit a 2× (Retina) screen, so it looks soft. There is no real edge smoothing on desktop, only a light filter. |
| **Whole game** | Ground and wall pictures are 1024 px with no surface detail maps, so floors look smeared up close. Halls are all one orange-brown. |
| **Whole game** | One error in a text box blanks the whole screen to black. There is no safety net. |
| **Hall games, all** | Most things on the table are plain shapes made in code: the snake is a green ring, the hand is a block, the cups are smooth bells, the coals are cubes, the rocks are rough lumps. This is the main reason the games don't look HD. |
| Lantern Signals | The message prints on top of the lamps and the progress dots. The ship sits inside a rock. |
| Vintner's Cups | The hall's name sits over the instruction line. |
| Asp's Basket, Forge, Ice Stones | The top bar covers your $CROWN balance and house name. In Ice Stones the small map covers it too. |
| Archery | The hall's name covers the key hints, and the hints overlap each other. |
| Falconry | The round opens with the camera behind a pillar and a banner. The key hints wrap badly. |
| Liar's Dice | The status box floats over the middle of the table. |
| **People in halls** | Lords, guards and hall folk are the walk animation paused on one frame. They look frozen mid-step. |
| **People outside** | 48 travellers, 8 lords and one army walk the roads. They only walk up and down a road and turn round. Nobody goes anywhere or does anything. |
| **Horses and carts** | Only your chariot moves. Parked teams stand still. There is no traffic. |

## About Blender

Crown runs live in the browser, so there's nothing to "re-render" the way a video is rendered. What Blender does for us is make the things the game shows: better models, better surfaces, and lighting baked into the halls. That is how the game gets its HD look, and it costs no credits.

## The plan, in order

### 1. Fix the glitches (small)

- Play every hall game from start to finish: win, lose, quit halfway, on gold and on practice, at desktop and phone size. Write down every bug.
- One shared layout for all nine games, so nothing overlaps: balance top right, game bar top centre, message and keys at the bottom, hall name hidden while a game is on.
- Fix each game's own bugs (camera start in Falconry, ship in the rock in Signals, and whatever the play-through finds).
- Add the safety net: an error shows a "something broke, back to the realm" card, not a black screen.

**Done on 30 Nov (local, not live yet):**

- The safety net: an error now shows a "Something broke" card with Carry on and Reload.
- One layout for all nine games. During a game the top right shows only your balance, the hall's name and passers-by's lines are hidden, and key hints no longer fold up.
- Lantern Signals: the count and message moved to the top, off the lamps.
- Falconry: the clock and gull count moved to the top, off the hawk.
- Liar's Dice: the dice no longer sit inside each other, and the bid panel moved to the top corner.

**Still open in step 1:** a full win and lose round of every game on gold (only Lantern Signals was played to six ships; the rest were sampled), a check on a real phone, and Falconry's opening sweep, which still passes close to a post for a moment.

### 2. A sharper picture (small to medium)

- Draw at full screen sharpness on machines that can take it, with proper edge smoothing. Add a Quality setting (Low, High, Ultra) and pick a sensible default per device.
- Sharper shadows near you and softer ones far away.
- 2K ground and wall surfaces with detail maps (bumps, roughness), made or sourced free (CC0).
- A lighting pass on every hall so each has its own colour and mood: cold blue ice hall, green marsh, hot forge.

**Done on 1 Dec (live):**

- A **Picture** setting in the pause menu: Low, High, Ultra. Phones start on Low, computers on High. Changing it reloads the game and keeps your seat and purse. It is saved in the browser; `?q=low|high|ultra` overrides it for one visit.
- High draws at full screen sharpness (2× on a Retina screen, was 1.5×) and eases off by itself if the frame rate drops, then climbs back. Ultra holds full sharpness with 4× edge smoothing.
- Two sun shadow maps: a tight one around where you are looking, so near shadows are crisp, and a wide soft one for everything further out. Code in `web/src/realm/Sun.tsx`.
- 2K ground, road, stone and wood surfaces with bump maps from Poly Haven (CC0: sparse_grass, dirt_floor, rock_face_03, rock_boulder_dry, rough_wood). `tools/prep_tex_hd.py` makes them. Low keeps the old 1K set.
- Each hall has its own light (`MOODS` in `rooms.ts`): cold blue ice, green marsh, red forge, sea-grey harbour, and so on. The Library door lamp no longer blows out your character.
- All nine hall games checked under the new light.

**Still open in step 2:** outdoors there is still an occasional stutter (a frame of half a second or so, now and then). It was there before step 2 too. The town draws about 7 million triangles, nearly all casting shadows. Cutting that (simpler far trees and crowds, fewer shadow casters) belongs with step 5's "drawn simply when far away".

### 3. Real art for the hall games (medium)

- Model each game's pieces properly in Blender: a real asp, real hands, goblets, the forge and anvil, axes and target, lanterns and ships, curling stones, the hawk and gulls, dice and cups.
- Add the feel: hit sparks, splashes, dust, screen shake on a strike, a crowd reaction when you win or lose, a short slow-motion on the winning throw.
- The lord you're playing against is at the table and reacts.

### 4. Everyone moves (medium)

This is step 1 of POLISH.md, done for every character.

- A move set for each of the 11 characters: idle, walk, run, talk, sit, cheer, work (hammer, sweep, carry), cower, fall and get up, drive.
- Play the right move for what the person is doing, with smooth blends between them.
- Hall folk walk about the hall, sit, eat, warm their hands, talk to each other. Guards pace their post. The lord gets up and comes to you.
- You get a proper run, and a standing pose in the chariot.
- Horses that move like horses: walk, trot, gallop, and an idle with head and tail.

**Done on 1 Dec (local, not live yet):**

- **One move set for everyone.** All eleven characters share one skeleton, so a single file of 15 moves (`web/public/models/moves.glb`, about 1 MB) works for every one of them. Bought from Higgsfield's rigging library for 120 credits (pilot 8 + 14 moves × 8), logged in `plan/CREDITS.log`. Moves: idle (0), idle2 (11), run (14), talk (313), chat (56), sit (33), sitDrink (343), drink (342), cheer (303), knockDown (187), getUp (344), angry (51), guard (336), bow (41), warm (318). `tools/merge_moves.py` merges them; `web/src/realm/moves.ts` plays them with smooth blends.
- **In the halls:** guards stand watch and shift their weight; hall folk warm their hands, drink, chat and talk with their hands, each on their own loop. The lord turns to face you as you come near, bows the first time, then talks.
- **On the road:** travellers who stop idle instead of freezing mid-step, and dodge at a run. Hit one with the chariot at speed and they are thrown down, lie there, get up and shout at you, then go on their way.
- **You:** stand, walk and run blend by speed. In the chariot you stand braced and lean into the speed.
- **The race:** lords stand in their chariots shifting their weight, and the winner cheers. The Wardens who give story errands idle, and talk with their hands while their errand is open and you are near.
- **Horses:** four gaits in the horse shader, picked by speed: standing (head dips now and then, tail swishes), walk (one foot at a time), trot (diagonal pairs) and gallop. Used by the race teams and your chariot.

**Still open in step 4:** sit and sitDrink are bought but not used yet (they need benches placed in the halls); cheer is used only by the race winner; work moves (hammer, sweep, carry) and cower were not bought; the lord bows and talks from the dais but doesn't walk down to you.

### 5. A living world, the GTA part (big)

Built in our own medieval world. Each line stands alone, so we can ship them one at a time.

- **People with lives.** Every person has a home, a job and a day: home to the market, to work, to the tavern, home again. More of them: about 150 on desktop, drawn simply when far away so the game stays fast.
  - **Done on 1 Dec (live, commit b6a3a41):** 150 townsfolk on High and Ultra, 60 on Low (`web/src/realm/Lives.tsx`): 70 in Emberfall and 10 in each house's town. Each lives in a real cottage or townhouse and has a job: stallholders keep a stall and talk to buyers, townsfolk shop from stall to stall, everyone stops at the well and gossips in rings round the square, and guards keep a beat between the keep and the well. They go in their front doors and come out again, and they find their own way between the buildings. Near you they stop for you, horses and chariots, keep right of each other, can be knocked flat, and speak their lines by name ("Joan, a stallholder"). Only the nearest 29 have full bodies (15 on Low). Further out they are simple standing figures, and beyond about 400 m they aren't drawn. Road folk that far off are no longer drawn either. In the busy capital the townsfolk cost about 10% of the frame rate on High in testing (36 fps down to 31 in a headless browser). `?nolives` leaves them out for comparison.
  - **Still open:** there is no clock yet, so rounds loop without a time of day (they will follow the day once day and night land). Taverns don't exist yet, so the square and the wells are the gathering places.
- **Traffic.** Carts, riders, a farmer with sheep, and house patrols on the roads. They keep to their side, queue, stop for people, and shout when you block them.
  - **Done on 1 Dec (live, commit d1fe033):** 22 on the roads on High and Ultra, 9 on Low (`web/src/realm/Traffic.tsx`): 12 carters leading a horse and a cart loaded with hay or crates, 4 house chariots with a charioteer at the reins in the house colour, 3 house patrols marching two by two, and 3 shepherdesses driving six sheep each. The sheep are made in code, so they cost no credits. Each keeps to the right of the road and queues behind slower traffic on its side. It stops short of anyone in its way, and calls folk on foot off the road if they dawdle. Walkers already step onto the verge when traffic comes. If you stand in the road it waits, and after a couple of seconds the driver shouts ("Shift, will you? I've a load to deliver.", "Make way for the House!", "Mind the sheep!"). It moves on once you step aside. At a town it waits 8 to 22 seconds, then turns for home. A carter or patrolman knocked flat by your chariot holds up their cart or patrol until they're back on their feet. In testing nothing jammed: all 22 kept moving over 20 seconds. Traffic costs 1 to 2 fps in the capital on High (28 down to 26 in a headless browser). `?notraffic` leaves it out.
- **Take any horse or cart.** Walk up, press a key, and it's yours. The owner shouts and runs for the guards.
  - **Done on 1 Dec (live, commit 84d6716):** walk up to any carter's cart or house chariot on the road and press E ("Take the carter's cart", "Take House Ashveil's chariot"). You drive it like your own chariot: a cart is slower (top speed 13 against 30) and its whip gives a smaller burst. Your own chariot stays parked where you left it. The owner is left in the road shouting ("Thief! Stop, thief!", "That's a House chariot, you dog!"), then runs off up the road toward the nearer town, calling for the guards. Press E to step down; the cart or chariot stands where you left it and you can take it again. Once you are well away from it (over 110 m), it goes back on the nearest road with its owner aboard and carries on. Taking one now sets the Watch on you (the next line). Riding a horse on its own isn't in: there is no riding pose yet, so it's carts and chariots (`web/src/realm/ride.ts`, `Traffic.tsx`, `Player.tsx`).
- **The Watch.** Our wanted level. Knock people down, steal a cart or start a fight and the Watch comes after you: one seal for a telling-off, five for riders on your tail. Lose them, hide, or pay the fine.
  - **Done on 1 Dec (live):** five red marks under your purse show how badly the Watch wants you. Knocking someone flat adds one mark, taking a carter's cart two, taking a House chariot three, and running down a watchman two, up to five. Watchmen in dark blue come running from behind the camera: one at one mark, more as it rises, six when all five are lit (four on Low). From three marks, Watch chariots join in (two on High, one on Low) and run you down even when you're driving. They shout as they come ("Halt! In the name of the Watch!", "Seize him!"). Three ways out: get out of their sight long enough and the marks drop one at a time (the bar under the marks shows how close you are, and it fills twice as fast indoors); or let them reach you, and they pull you off any cart or chariot and fine you from the practice purse, 20, 40, 75, 120 or 200 practice $CROWN by marks (never more than you have, and never on chain). Then they walk off. Nothing happens during races or games. In testing: taking a cart gave two marks and watchmen about 50 m off; standing still got you caught and fined 40 (1000 to 960); walking away dropped it 2, 1, 0; at four marks two chariots came down the road at you, and being caught cost 120. No errors. (`web/src/realm/watch.ts`, `Watch.tsx`, `StoryHud.tsx`)
- **People react.** They dive out of the way, fall when hit, get up angry, cheer you if your house is winning, and remember you for a while.
  - **Done on 1 Dec (live):** drive a chariot hard at someone and, as the horses close in, they throw themselves flat out of the way, scramble up, and shake a fist after you ("Gods! Nearly had me!", "I'm too old to be diving into ditches!"). Folk you run down still go under the horses, and now get up with their own lines ("You could've killed me!", "Somebody fetch the Watch!"). They remember you: anyone you ran down, made dive, shoved, or robbed of a cart, and anyone standing near when you ran someone down or took a cart, holds it against you for one and a half to six minutes. Meet them again after the first twenty seconds and they stop, turn to you, shake a fist and say so ("That's him! The one who ran me down!", "You nearly flattened me back there.", "I saw you take that cart, thief."). When your house leads the season on chain, or took the last cup at the Hippodrome, folk you pass may stop and cheer you with both arms up ("Velmont! Velmont!", "Velmont took the cup! Huzzah!"), at most once every three minutes each and not while the Watch is after you. It works for road travellers and for the townsfolk, and a townsperson's memory stays with that person even when their body is handed to someone else. In testing: a carter dived clear about 10 m ahead of the horses, said his line, and twenty seconds later told me to keep my chariot away; a man knocked down said "I've still got the hoof marks" and a woman who saw it said "I saw what you did back there"; people cheered with arms raised. No errors. Cart drivers and the Watch don't dive (their own code moves them). (`web/src/realm/react.ts`, `People.tsx`, `Lives.tsx`, `Player.tsx`, `barks.ts`)
- **Jobs on the street.** Small repeatable jobs from people with a marker over their head: deliver a cart before the bell, race a rider to the next town, carry a message, chase a thief. Paid in practice $CROWN first.
  - **Done on 1 Dec (live):** nine people have work going: one in Emberfall and one in each house's town (Wynn the carter, Alys the fishwife, Hob the farmer, Mabel the vintner, Osric the ferryman, Joan the woodcutter, Geoff the smith's lad, Sabine the shepherdess, Roger the harbour hand). Each stands a few strides from the town well with a gold "!" bobbing over their head, which you can see from about 400 m away, and a "!" pin on the radar and the map. Walk up and press E ("Ask Hob about work"). Their nameplate says what they have: "A cart to deliver", "A race to the next town", "A letter to carry" or "Keep an eye on my purse". Each giver offers the next kind once you've done one, and rests 30 seconds between jobs. The four jobs:
    - **Deliver a cart.** They lend you their cart. Driving it is no crime and nobody calls the Watch. Get it to the giver in another town before the bell. The clock is set by the road length (about 1:20 for a near town), and the pay is 40 to 160.
    - **Race Rook.** Whistle your chariot, pull up beside Rook, a hired rider in a house chariot, and he counts you in ("Three… Two… One… Go!"). First to the next town by road wins. The objective line shows who leads and by how much. Pay is 50 to 180.
    - **Carry a letter.** Take it to the giver in another town against the clock. Pay is 25 to 110.
    - **Catch a thief.** A cutpurse snatches the purse and bolts ("Thief! Stop him, my lord!"). He swerves round things and is a shade slower than you at a run, so keep after him. Tackle him on foot or ride him down (that's no crime either), then bring the purse back. You fail if he gets 75 m clear or the minute runs out. Pay is 45.
  - A job runs alongside the story. While it's on, it has the objective line (with its clock and a Give up button), the radar's square and the gold beam. The story's chapter waits underneath and comes back when the job ends. A passed job shows the "Job done" card and pays from the practice purse only, never on chain, and the pay goes in the ledger. A failed one shows "Job failed" with the reason. In testing all four passed:
    - the letter to Redfield Keep paid 30;
    - the thief was caught and the purse brought back, paying 45;
    - Hob's cart reached Pinewatch with no Watch marks, paying 40;
    - Rook was racing toward Emberfall and led by 34 m mid-race before I reached the line, paying 75.
  - There were no errors. (`web/src/realm/jobs.ts`, `Jobs.tsx`, `Traffic.tsx`, `ride.ts`, `Player.tsx`, `missions.ts`, `StoryHud.tsx`, `Radar.tsx`)
- **Day and night, and weather.** Lamps and windows light up at dusk, people go home, the Watch thins out. Rain and fog now and then.
  - **Done on 1 Dec (live):** a day in Vael now passes in 24 minutes of play: a game minute is one second. You start at half past nine in the morning, and the clock only runs while you play. The map view keeps the old late-afternoon light.
    - **The time on screen:** it shows under your purse, for example "Dusk · 8:10 pm · Rain".
    - **The sun and moon:** the sun rises at half past five in the east, crosses the sky and sets at half past eight. Shadows follow it round. Dusk turns the light and the haze warm and pink, and the sky darkens. At night a blue moon casts the shadows, the stars come out and the haze turns deep blue. Chimney smoke dims with the light.
    - **Lanterns and windows:** from dusk, lanterns on posts light up along the roads into every town and round the wells: 68 in all, 21 of them in Emberfall. Each has a soft glow and a warm pool of light on the ground. The window panes of about two houses in three glow orange (picked out from the grey squares in the walls' paint).
    - **Townsfolk go home:** most townsfolk head home after dark and stay in. One in five stays out, and the guards keep their beat. In testing, 129 of 150 were out at 6:50 pm, 48 after two minutes of night, and 138 again the next morning. About two thirds of road travellers are off the roads at night.
    - **The Watch thins out:** at night there is one fewer watchman and one fewer Watch chariot at each level. In the dark, rain or fog they can't see you from as far (up to a third less), so losing them is easier.
    - **Weather:** every three to seven game hours the weather may change. It's mostly clear, sometimes rain, and fog mostly around dawn. Rain greys the sky, brings the haze in close, dims the sun and falls in streaks round you with a hiss. Fog closes everything down to about 140 m.
    - **Sound at night:** the town's murmur, hammering and calls quieten, birds stop, and crickets come in out of town.
    - **Halls:** they keep their own light.
    - **Frame rate:** no measurable cost on High. Headless tests in Emberfall averaged about 23.5 fps with or without day and night. Real lights from the nearest lanterns cost about 5 fps, so only Ultra has them (three). Other quality levels use the painted pools of light.
    - **Test flags:** `?hour=21` starts at that hour, `?stophour` stops the clock, `?weather=rain` (or `fog`, `clear`) fixes the weather, and `?noday` leaves it all out.
    - **Files:** `web/src/realm/sky.ts`, `DayNight.tsx`, `Props.tsx`, `Sun.tsx`, `Smoke.tsx`, `Lives.tsx`, `People.tsx`, `Watch.tsx`, `ambience.ts`, `StoryHud.tsx`.
- **More places to go in.** A tavern, a smithy and a shop in each town, not only the keeps.
  - **Done on 1 Dec (live):** every town (Emberfall and the eight seats) now has a tavern, a smithy and a shop: 27 places, each with its own name and keeper. For example, The Grey Heron in Greywater is kept by Nell, and Fenn's Smithy is in Mirefort.
    - **Finding them:** each is a real house a short walk from the town's well, with its front door on level ground. A painted sign hangs over the door (a tankard, an anvil, or a sack of coin, with the name under it), with a lamp beside it that lights at dusk and a gold ring on the step. They show on the radar as T, F and S.
    - **Going in:** walk onto the ring and press E. Inside each is its own room:
      - The tavern has low beams, a long bar with the keeper behind it, casks racked on the back wall, a hearth, a stair up to the beds, and six drinkers round the tables.
      - The smithy has stone walls, the forge glowing under its hood with sparks rising, the anvil with a bar still hot on it, a quench trough, a grindstone, and tools and horseshoes on the walls.
      - The shop has shelves of jars, rolls of cloth, sacks and boxes round three walls, and a counter with scales and a spyglass on it.
      - The windows show the day, or the night once it falls.
    - **Opening hours:** the smithy and the shop shut at nine at night and open at six. At the door after hours, the keeper says so and points you to the tavern, which never shuts.
    - **What you can buy:** press E at the keeper. Everything is paid in practice $CROWN from the browser purse, never on chain.
      - Tavern, a drink (3): the keeper tells you something true that's being said. It might be the next lord on your road, work going in another town, the Watch asking about you, racing at the Hippodrome, or the Watch seeing less at night.
      - Tavern, a round for the room (15): everyone cheers, and if the Watch is after you, they lose you.
      - Tavern, a bed till morning (20, from 6 pm): you sleep till seven, and the Watch forgets you.
      - Smithy, new shoes (25): your chariot's top speed goes up by a tenth.
      - Smithy, iron rims (30): the whip is ready again in 2 seconds instead of 3.
      - Shop, a hooded cloak (30): the Watch has to come a third closer to spot you.
      - Shop, a spyglass (35): the radar shows half as far again.
      - Each item from the smithy and the shop lasts a day of play (24 minutes); a night's sleep uses up the hours skipped. The counter shows how long each has left.
    - **Tested in the browser:** went into a tavern, smithy and shop in different towns, bought something in each and walked back out to the same door. The purse went 1,000 → 997 → 972 → 942. A round took the Watch from 3 to 0 and the drinkers cheered. A bed at 8:44 pm woke you at 7:00 am and took the skipped 10 hours off the horseshoes. All 27 doors are within a metre of the ground outside. There were no errors.
    - **Frame rate:** about 22 fps in Emberfall with or without the new places (headless test, within the noise). Inside, all three rooms held 60 fps, the same as a lord's hall.
    - **Not done:** what you buy is kept only until the page reloads, and the drinkers stand rather than sit.
    - **Test flag:** `?noshops` leaves the signs and doors out.
    - **Files:** `web/src/realm/shops.ts`, `Shops.tsx`, `rooms.ts`, `places.ts`, `act.ts`, `Hall.tsx`, `Player.tsx`, `Watch.tsx`; `web/src/App.tsx`, `ShopPanel.tsx`, `PlayHud.tsx`, `Radar.tsx`, `StoryHud.tsx`, `styles.css`.
- **Driving that feels good.** The chariot leans, bounces, kicks up dust, and can crash and tip.
  - **Done on 1 Dec (live):** your chariot now handles like a light two-wheeled car behind two horses.
    - **Bounce:** each wheel rides its own ground: the ruts of the road, the tussocks of a field (rougher than the road), the lip of a bridge. At speed it leaves the ground off a crest and lands with a jolt, a thud and a puff of dust. The car sways on its straps a moment after.
    - **Lean:** the car leans out in a turn, more the faster you take it. At top speed with the reins hard over, the inside wheel comes up off the ground and the timber creaks.
    - **Tipping over:** crack the whip and throw it round a tight turn, and it rides up on one wheel. Hold the turn just under a second and over it goes onto its side. It goes over sooner on rough grass. Ease off in time and it drops back onto both wheels.
    - **Sliding:** in a hard turn the car slides out a little before the wheels grip again. It slides more on grass and in the rain.
    - **Crashing:** drive straight into a wall, a house, a tree or a cart at speed (losing more than about half your top speed in a quarter of a second) and it stops dead. You're thrown out over the front with a splintering crash, lie in the road a moment, then get up. A glancing blow just scrapes along the wall.
    - **Righting it:** walk up to it lying there and press E ("Right your chariot") to pull it back onto its wheels, or whistle for it (C) and it comes back upright. Crashing is no crime: the Watch doesn't care.
    - **Dust:** dust trails from both wheels and the hooves, more the faster you go and the harder you slide. Dirt roads give the thickest clouds, grass less, bridges and stone almost none. Wet ground gives almost none, and the dust is darker at night. A crash throws up a big cloud.
    - **A taken cart or chariot:** both slide and kick up dust. A taken chariot also throws you off in a crash (a cart is too slow to crash). Neither leans or tips over.
    - **The camera:** at speed it now keeps the car and you in the lower part of the picture. Before, it ran so far ahead that the car dropped out of the bottom of the frame.
    - **Tested in the browser:**
      - Unwhipped at top speed (30), a full turn leaned the car about 7° with the inside wheel just lifting, and it stayed up.
      - Whipped to 38 and thrown round, it rode up on one wheel, went over after 0.7 s and threw you out.
      - Straight into a house in Pinewatch at 30, it stopped dead, went over and threw you.
      - After each spill you got up after about 3.7 s. "Right your chariot" put it back on its wheels in under a second, and then "Ride" worked again.
      - No errors.
    - **Frame rate:** the same as before. The old and new versions ran side by side and in turns on the same machine: standing in Emberfall about 15–17 fps for both, and driving out of town 15–17 fps for both. The machine was busy (other work running), so every number is lower than in earlier tests.
    - **Not done:**
      - When the car lies on its side, the pole stays level with the horses rather than going down with it.
      - The horses just stand; they don't rear or bolt.
      - There's no splash in the rain, only less dust.
      - Right after a crash against a wall, the camera can be cramped up against it.
    - **Files:** `web/src/realm/Player.tsx`, `Dust.tsx`, `sound.ts`, `play.ts`, `ride.ts`.
  - **Fixes from play-testing, done on 1 Dec (live):**
    - **Wheels sank into the road.** The road was drawn lifted above the ground it follows, but wheels, hooves and feet stand on the ground itself, so they all sank into the road. Now the road lies flat on the land, so they all stand on it. The ruts only rise above the ground, never dig into it.
      - Tested: wheels on a straight country road, parked and at a gallop, touch the road surface. Four stretches of road seen from above, on hills and flats, show no ground showing through.
    - **Black blades on the horses' hind legs.** The horse model is one piece, and the game splits it into body, legs, tail and head to move them. The backs of the hind legs were counted as tail, and some triangles were shared between a hind leg and the tail. When the tail lifted and the leg swung, those triangles stretched into dark blades. Now only the hair on the centre line counts as tail, and each triangle belongs to one part only. The tail also hangs a little shorter and trails out behind at a gallop.
      - Tested: side views at a gallop (four frames) and standing show only legs and a tail. Applies to every horse: your team, races, carts and the Watch.
    - **Half the screen went black in the first mission (Lantern Signals).** One pixel of the lighthouse beam came out as a non-number, and the glow pass (bloom) spread it into a black block that grew as the beam swept round. It only happened at High and Ultra quality; Low has no glow pass. Now the beam's value is kept in range, and so is the same kind of value in the sea.
      - Tested: Lantern Signals at High and Ultra shows the sea, ships and lamps the whole round. All eight other hall games played at High draw in every quarter of the screen.
    - **Files:** `web/src/realm/Roads.tsx`, `heights.ts`, `Player.tsx`, `Race.tsx`; `web/src/games/signals.tsx`.
  - **Second round of play-testing fixes, done on 1 Dec (local, not live yet):**
    - **A rider blocked the road a few seconds out of town.** Riders and carts stopped to rest 44 m from where their road starts. For roads out of the capital, that is still inside the town, right where you ride out. They also rested in the middle of the road, so nobody could get past. Now they:
      - rest only once they are clear of the town;
      - pull over onto the verge to rest;
      - rest for no more than 30 seconds in one place;
      - pull over when they have held you up for a moment.
      - Tested: on the roads out of the capital, no rider or cart rests in the road near the town. One that holds you up pulls onto the verge within a few seconds, and you ride past.
    - **The game lagged.** The forest, houses, props and townsfolk were drawn every frame, even when they were behind you or off screen. Now each is split into patches, and the game skips the patches the camera can't see, both for the picture and for the shadows. Townsfolk out of view are skipped too.
      - Tested: same spot, same settings, High quality, alternating the live version and this one three times each:
        - Triangles drawn per frame fell from about 16 million to 7 million standing, and from 27 to 10 million driving.
        - Frame rate went from about 18 to 23 standing, and from about 20 to 30 driving.
        - The test machine was heavily loaded, so these numbers are lower than a normal machine would get; the gain is the point.
      - Tested: the capital seen from four turning angles shows the same crowds, trees and houses as before, with nothing popping in at the screen edges. Every townsperson's culling bubble was checked to contain their body.
      - Low quality is still about twice as fast as High, if a machine struggles.
    - **Files:** `web/src/realm/Traffic.tsx`, `Forest.tsx`, `Props.tsx`, `People.tsx`, `Lives.tsx`.
- **Sound.** Town noise, hooves, shouts, and minstrels playing while you ride.

### 6. A simple brawl (optional, later)

Shove and punch, and people fight back or run. Only if we still want it after step 5.

## Where the heavy work runs

The game itself always runs on the player's own device, so a rented GPU can't make it faster or sharper for them. What it can do is take the heavy making-of work off the Mac.

Higgsfield rents GPU boxes, paid in credits by the second, with no minimum. A box stops by itself after 10 minutes idle. One kind is **Blender Studio**: full Blender on the rented GPU, which I can script and you can open in a browser tab. Files saved in its `/workspace` folder stay for the next box.

| GPU | Credits per hour | Starts in |
|---|---|---|
| L40S | 71 | about 45 s, busy right now |
| RTX PRO 6000 | 98 | about 20 s |
| H100 | 120 | about 15 s |
| H200 | 134 | about 15 s |
| B200 | 176 | unknown |
| B300 | 197 | about 50 s |

Prices checked 30 Nov 2026. The pick for us is one **RTX PRO 6000 Blender Studio box at 98 credits an hour**.

What goes on the box:

- Baking the hall lighting (step 2). This is the slow one on a Mac.
- Baking surface detail and textures for the new models (steps 2 and 3).
- Rendering any new trailer or promo footage in Blender.

What stays on the Mac, because it is light: all the code, merging animation clips into the characters, and testing the game in the browser.

## What stays as it is

- The contracts on Robinhood Chain testnet are not touched. Entries, bets and the proof page work as they do now.
- Anything in step 5 that pays or fines you runs on the practice purse first. Putting it on chain means a contract change, and that is its own decision.
- The story mode stays easy.
- Phones keep working: they get the Low quality setting and fewer people.

## Cost

- **Free:** all the code, CC0 textures and sounds, and any Blender work done on the Mac.
- **Rented GPU:** 98 credits an hour while a box is on. We time the first hall bake, then you approve the rest. Every rental needs your yes on the hourly price first.
- **Higgsfield credits:** the move sets in step 4 are the one real cost. We price one character first, then decide. Nothing over 25 credits without asking.

## Order I'd do it in

1. Fix the glitches. It's quick, and everything else sits on top of it.
2. Sharper picture. Also quick, and the whole game looks better at once.
3. Everyone moves (step 4). It's what you notice most.
4. The living world (step 5), one line at a time: people with lives, then traffic, then take any cart, then the Watch, then jobs, then the rest.
5. Real art for the hall games (step 3), one game at a time alongside step 5.

## Done when

You can walk out of a keep at dusk, watch people head home, take a cart that isn't yours, get chased by the Watch through traffic, lose them, and sit down to a hall game that looks as good as the world outside. Nothing overlaps, nothing freezes, nothing looks like a plain shape.
