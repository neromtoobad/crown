# Crown: the plan

Draft 1, 29 Nov 2026. Updated 30 Nov 2026: story mode replaces seasons for now (see "Story mode"). This is the research behind each choice: [RESEARCH.md](RESEARCH.md).

## The goal

Take Crown (first built as Crownfall, a NEAR testnet hackathon game) to a real game on Robinhood Chain:
- one tradable token
- multiplayer
- your own character
- a much higher visual bar

The aim is to be one of the biggest crypto games. That only happens if people play it for fun first. The token grows because the game is good, not the other way round.

**What changes:**
- **Chain:** NEAR testnet → Robinhood Chain (EVM, Arbitrum-based; testnet 46630, mainnet 4663).
- **Coins:** eight house coins → **one token**. The eight houses stay, as teams.
- **Players:** single player with AI rivals → **multiplayer**, plus the AI rivals.
- **Looks:** a good hackathon build → a Blender quality pass on everything.
- **The name** is now **Crown**, and the ticker is **$CROWN** (see "Name").

**What stays:**
- the realm
- the eight houses and their halls
- chariot racing
- the empty throne and the Seven Wardens story
- the AI rival lords
- Google sign-in with no wallet popups
- a public proof page for every number

---

## Decisions

| # | Decision | Recommendation | Status |
|---|---|---|---|
| D1 | Engine | **Stay in the browser** (Three.js, which we already have ~16k lines of) and do the quality jump in Blender. Unreal only as a later desktop client. Unreal in a browser needs a GPU server per player. | Open |
| D2 | Aim phase 1 at the Arbitrum Mentorship / Robinhood builder grants (closes **Dec 6**)? | Yes, with a cut-down phase 1 (see "Phase 1"). It takes no equity or tokens. | Open |
| D3 | Name and ticker | **Crown, $CROWN.** The ticker is shared with other tokens (see "Name") | Decided 30 Nov |
| D4 | When the token launches | **After** multiplayer works and players come back (phase 4), never on a half-built game | Open |
| D5 | Launch route | Pons on Robinhood Chain (we set up the flow for Tint), or our own Uniswap v3 pool | Open, decide in phase 4 |
| D6 | Keep the NEAR version live? | Keep crownfall.nerom.site up as it is, frozen, until the new game replaces it | Recommended |

---

## The token

### Its jobs inside the game
1. **Entry** to the hall games, races and duels. Fees go into prize pools.
2. **Prizes:** winners of halls, races, duels and seasons are paid from those pools.
3. **Bonds:** stake the token on your house for the season. Bonds lock, earn a share of the season pot if your house wins, and give you voting weight on house decisions.
4. **Items:** buy gear, horses, chariots and cosmetics.
5. **Season pass:** the premium track and cosmetics.
6. **Gas you never see:** the game pays transaction fees behind the scenes.

### Rules we keep, because they're what killed the others
- **Nothing is printed as a reward.** Every prize comes from fees other players paid in. There's no emissions schedule that only holds up while new money arrives (Axie's SLP).
- **Fixed supply.** Minted once at launch, never again.
- **Real sinks:**
  - a share of every entry fee is burned
  - a share of game revenue buys back and burns the token weekly
  - items cost tokens to craft and repair
- **Loot is items, not token drips.** A win can give you a scarce item (a horse, a chariot, a banner) that you can keep, use or sell.
- **Humans, not wallets.** One character per person. Prizes need play history, and new accounts can't farm.
- **A public scoreboard:** "players spent X, the game paid out Y, Z was burned this week". This lives on the proof page.

### Rules for staying out of trouble
- **Skill games first.** Halls, duels and races are skill contests (your whips, your timing).
- **Keep pure-luck betting small and capped**, or leave it out in places where it's gambling.
- **Get a short legal read before mainnet** on the token and the wager features.
- **No promises of returns anywhere**: not on the site, not on X, not in the docs.

---

## The game

### The core loop (what a player does every day)
1. Sign in with Google and walk into the realm as **your own character**.
2. Play your house's hall game, or any hall. Entry costs a little token.
3. Win prizes and items. Your house earns favour.
4. Race at the Hippodrome against real players and the AI lords.
5. Check the leaderboards: daily, weekly, by house and by season.
6. At the end of the season (every 2–4 weeks), the house with the most favour is crowned and its players and bond holders split the pot.

### What we keep and improve
- **The halls:**
  - Keep the 8 house halls plus the Library's Liar's Dice.
  - Rework the weakest ones for multiplayer.
  - Every hall gets a head-to-head mode (you vs another player, best score takes the pot).
- **Chariot racing:**
  - real players in the lanes
  - live whips
  - races settled on chain from a seed nobody can predict
  - spectators can back a team with small, capped stakes
- **The story (now story mode, below):** the Seven Wardens' trials are replaced by a road through the houses.
- **The AI rival lords:** now the story's opponents. Each lord waits in their own hall and you beat them at their own game.

### Story mode (decided 30 Nov 2026)

The user's call: no seasons for now. Crown is a story you play through, simple and fun first.

- **The road:** straight after the opening, you ride from house to house in a loop around the realm: Ashveil, Thorne, Velmont, Corrin, Halloway, Marrow, Draven, Sorrel (skipping the house whose banner you ride under).
- **Each chapter:** ride to the house, walk into its hall, hear its lord, and beat them at the hall's game. Lose three times and the lord lets you pass anyway, so nobody gets stuck. Then the next house opens.
- **Locked and open:** halls you haven't reached are barred. Halls you've beaten stay open to replay, and so does your own.
- **Open any time:** the Hippodrome (drive or bet on the races), Quillon's Library (Liar's Dice) and the Aldous Mint.
- **The finale:** with every house beaten, ride home to Emberfall and sit the Ashen Throne. No timers, no race requirement: the story is meant to be very easy.
- **On chain:** every hall round, race bet and Library stake is still a real $CROWN transaction on Robinhood Chain testnet. The contract's seasons still run underneath, but the game no longer shows them; joining a house happens quietly on your first hall round.
- **Later, not now:** multiplayer and players adding their own characters. Seasons, favour and the house war can come back with multiplayer.

### What's new
- **The character creator:** body, face, outfit and house colours. Your character is yours and gear shows on it.
- **Leaderboards:** daily, weekly, season and all-time, for each game and each house.
- **Multiplayer:** see other players in the realm, chat, race and duel them, and play as a house team.
- **Houses as guilds:** a house hall chat, house treasury votes funded from bonds, and a season war.
- **Life-sim mode (later):**
  - "your life in the realm": a home, a trade (blacksmith, stable master, merchant), a stall at the market, and hired help
  - built around the house rivalry, so we don't become another calm farming MMO (Kindra already does that on this chain)

---

## Tech

| Part | Choice | Notes |
|---|---|---|
| Game client | Browser: Three.js / react-three-fiber (current code) | Move to PlayCanvas only if we hit a wall. Works on phones. |
| Art | Blender (installed, 5.2.3, scripted pipeline in `blender-test/`) and Higgsfield/Meshy for base models | A full pass on characters, horses, halls, the arena, lighting |
| Multiplayer server | Colyseus (Node) on Railway or Hetzner | Room per hall, race and realm area; server-authoritative positions |
| Sign-in | Google, with an embedded wallet (pick a provider in phase 1) | Same "no popup" feel as now |
| Contracts | Solidity on Robinhood Chain (Foundry, as in Tint) | Stylus (Rust) is an option for heavy maths; the market/season logic from `chain/src` ports over as design |
| Randomness | Check for a VRF on Robinhood Chain; otherwise commit-reveal like now | Races and dice must not be predictable |
| Rival lords | The current `agents/rivals.mjs`, moved to EVM | Purse alerts so they never run dry again |
| Proof page | Rebuilt for the new contracts | Spent vs paid out vs burned, live |

### Contracts (first cut)
1. **Token:** fixed-supply ERC-20 (or the launchpad's token, if we use Pons). A test token on testnet first.
2. **Arena:** entry fees, prize pools, the burn share, and payouts for halls, duels and races.
3. **Races:** lanes, seed, whips, settlement.
4. **Seasons and houses:** favour, bonds, crowning, pot split.
5. **Items:** ERC-1155 gear with fixed supply per item, plus crafting and repair sinks.
6. **Treasury:** weekly buyback-and-burn from revenue through the Uniswap v3 pools on the chain.

---

## Phases

### Phase 0: Decide (this week)
- Answer D1 and D2.
- Get the X handle and a domain for Crown, then open the X account (you said you would).
- Pick which hall games survive into multiplayer.

### Phase 1: Port the core to Robinhood Chain testnet (~1–2 weeks)
**Done when:**
- a new player signs in with Google on testnet
- they get test tokens
- they play halls and a race paid in the test token
- they see themselves on a leaderboard
- the proof page shows every number

**If we aim at Dec 6, cut to:**
- the token + arena + races contracts
- 3 halls
- leaderboards
- Google sign-in
- the proof page
- a 2-minute video

Everything else waits.

### Phase 2: The quality pass (3–4 weeks, overlaps phase 1)
- Blender pass on characters, horses, chariots, halls, the arena and the capital.
- New lighting and sound.
- The character creator.
- Bar: someone who doesn't care about crypto watches a clip and wants to play.

### Phase 3: Multiplayer (4–6 weeks)
- Colyseus server.
- Other players in the realm.
- Head-to-head halls.
- Live races with real players.
- House chat and teams.

**Done when** 50 real people play a full season on testnet and we can see:
- day-1, day-7 and day-30 retention
- spent vs paid out
- humans vs wallets

### Phase 4: Mainnet and the token (only when phase 3 numbers are good)
- Contract audit (a paid audit or a serious review).
- Short legal read.
- Mainnet deploy.
- Token launch (D5).
- The first paid season with the season pass.
- Buyback and burn switched on, and the public scoreboard live.

### Phase 5: Life in the realm
- Homes, trades, market stalls and hired help.
- Its own build, after the game has players.

---

## Name

The game is **Crown** and the token is **$CROWN** (decided 30 Nov 2026). The realm is still Vael and the capital is still Emberfall.

$CROWN is already used by other tokens: Crown Token (listed on Coinbase, Bybit and CoinMarketCap) and Crown by Third Time Games (a Solana gaming token). Our launch must lead with the Robinhood Chain contract address and our own handle so people buy the right one.

Still to get: an X handle and a domain.

---

## Numbers we watch from phase 1
- Day-1 / day-7 / day-30 retention. Web3 average is about 12% at day 30, normal mobile games about 25%. We aim for mobile.
- Daily players, counted as **humans**, not wallets.
- Tokens spent by players vs tokens paid out (spent should be higher).
- Burned per week.
- Average session length, and the share of players who join a house.

## Risks

| Risk | What we do |
|---|---|
| The game is fun only for the money | Fun-first test: phase 3 runs on test tokens with nothing to sell. If people don't come back, we fix the game before launching. |
| Token death spiral | Fixed supply, no printed rewards, burns, and the public spent-vs-paid scoreboard |
| Gambling or securities trouble | Skill contests first, capped luck bets, a legal read before mainnet, no return promises |
| Robinhood Chain is quiet (fee income reportedly down 99% from peak) | Bring players from X, streamers and other games' communities, not just the chain's users |
| Kindra and others got there first | Be the competitive game (houses, throne, races, duels), not another skilling MMO |
| Scope is huge | Phases; each one ships something people can play |
| Bots and farmers | Google sign-in, one character per person, prizes need play history |
| Rival lords run out of gas | Purse alerts and an auto top-up from a treasury cap |

## Budget to plan for
- **Art:** Higgsfield/Meshy credits for characters and models. We'll set a cap and log it as usual.
- **Servers:** a Colyseus game server and the rivals agent. Railway now, Hetzner later.
- **Audit and legal:** before phase 4.
- **Launch liquidity:** if we seed our own pool instead of using a launchpad.
