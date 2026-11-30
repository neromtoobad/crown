# Crown: the polish pass

> 30 Nov 2026: this is now part of the bigger plan in [UPGRADE.md](UPGRADE.md).

30 Nov 2026. The story is simple now (see "Story mode" in [PLAN.md](PLAN.md)). This pass makes the game finer and more beautiful: characters that move properly, better motion everywhere, and the small details.

## What's there now (audit)

| Thing | How it works today | What's wrong |
|---|---|---|
| **People** (11 models: 8 lords, 2 peasants, 1 soldier) | Each GLB has **one** animation, a casual walk. Standing still is the walk paused on a frame. | No idle, run, talk, drive, sit, cheer, or fall. Lords on their dais and people in the halls just freeze mid-step. Running is the walk sped up. |
| **You** | The same walk, sped up for running (`Player.tsx`). | Running looks like fast walking. You stand in the chariot frozen. |
| **Horses** | One static horse mesh, with legs bent in a vertex shader (`rigHorse` in `Race.tsx`). | A stiff gallop: no head bob, no tail, no trot or idle. Parked horses gallop on the spot or freeze. |
| **Chariot** | Car and two wheels from code; the wheels turn. | No lean in turns, no bounce on rough ground, no dust. |
| **Getting hit** | Road folk leap aside when a chariot charges (`People.tsx`), or stop if you bump them. | Nobody ever gets knocked down. |
| **Crowds** | Hippodrome stands and town folk walk or freeze. | Nobody cheers at the races. |

## The plan, in order

1. **A move set for every character.** Use the same animation library the models came from: Higgsfield's 3D tool, with 678 moves on the same rig. Per character:
   - idle
   - run
   - talk (with a gesture)
   - drive (standing, holding reins)
   - sit (for the throne and the halls)
   - cheer
   - hit and fall, then get up

   Merge the clips into each GLB in Blender, headless. Then play them by state in code: walk or run by speed, idle when still, talk while speaking, and so on.
2. **Knocked down.** When your chariot hits someone above a set speed, they play hit-and-fall, lie there a moment, then get up and shout at you. There's a sound and a line ("Oi! Watch it!"). A soft version (a stumble) for slow bumps. Until the new clips are in, a code-only version tips the figure over and back.
3. **Real horses.** Replace the shader gallop with a rigged horse that has walk, trot, gallop and idle (head down, tail swish), blended by speed. Source: a free CC0 rigged horse, or a Higgsfield model rigged in Blender. Also add reins between the horses and the car.
4. **The chariot.** Lean into turns, bounce on rough ground, dust behind the wheels, and wheel spin matched to ground speed.
5. **The small details.**
   - Lords turn to face you and gesture when they speak.
   - Hall crowds react when you win or lose.
   - The Hippodrome crowd cheers.
   - Footstep dust.
   - Cloth and banner sway.
   - A short camera move on each "House yields" card.
6. **The look.** A lighting and colour pass on the realm and each hall in Blender. Swap the weakest building and prop models.

## Cost

- **Higgsfield:** the move set is the big item. Price one character first, then multiply by 11 (and 1 horse). We ask before spending more than 25 credits at a time.
- **Blender work** (merging clips, the horse rig, the lighting pass) is free and done headless.

## Done when

You can ride through the realm and nothing looks frozen. People idle, talk and run, and they fall over when you hit them. Horses gallop like horses. The race crowd cheers.
