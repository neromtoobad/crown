# Crownfall next: what the field says (28 Nov 2026)

This is the research behind the plan to take Crownfall from NEAR testnet to Robinhood Chain with a single token. Most sources are secondary, and the numbers are directional.

## What happened to crypto games

- **More than 90% of GameFi projects are effectively dead.** Their tokens are down about 95% from peak. Axie went from about 2.7M daily users to about 5,500. ([CoinDesk on the Caladan report](https://www.coindesk.com/markets/2026/04/23/more-than-90-of-web3-games-failed-after-usd15-billion-boom-as-gamers-never-showed-up-caladan))
- **The cause was mostly the economy:**
  - Rewards were paid in freshly minted tokens with no supply cap, and the sinks were weak. The supply outran what the game produced, the price spiralled down, and players left.
  - Switching to two tokens didn't save Axie or STEPN.
  - Sources: [Avalanche Academy, tokenomics pitfalls](https://build.avax.network/academy/codebase-entrepreneur-community/08-mastering-tokenomics/04-pitfalls), [CoinMarketCap on game tokenomics](https://CoinMarketCap.com/academy/article/web3-game-tokenomics-extrapolating-the-future-from-the-past), [Blockworks: the death of play-to-earn](https://www.blockworks.com/news/play-to-earn-gaming-is-dead).
- **Hamster Kombat lost about 96% of its users within six months.** Average 30-day retention in web3 games is about 12%, against about 25% in normal mobile games. ([Plisio, GameFi in 2026](https://plisio.net/education/gamefi))

## What survived, and why

- **Pixels** has a steady base of daily players. Two things kept it alive:
  - It runs recurring seasons with player unions (Bountyfall).
  - In 2025 it stopped counting wallets and started measuring real usage, because wallets are easy to farm.
  - Sources: [Plisio](https://plisio.net/education/gamefi), [FinanceFeeds](https://financefeeds.com/7-most-exciting-web3-games-in-the-gamefi-sector-2026/).
- **Gigaverse** is reported at about $6M in revenue with no outside funding and no paid ads, and 75,000 paid accounts in its first six months. People paid to play a game they liked. It is moving to Robinhood Chain, citing liquidity and the lack of XP farming. ([BlockchainGamerBiz](https://www.blockchaingamer.biz/news/42971/web3-games-launching-robinhood-chain/), [GamesBeat](https://gamesbeat.com/?p=304821), [YGG Play](https://www.yggplay.fun/news/ygg-play-gigaverse))
- **Off The Grid** (a AAA-style battle royale) reported 12M signups and more than 500K daily players in its first early-access month. It led with a normal game and added ownership on top. ([Plisio](https://plisio.net/education/gamefi))
- **MapleStory Universe** (Nexpace) announced a $10M token buyback. It also says players spent more inside the game in Q1 2026 than the token rewards it paid out. That is the health check that matters. ([BlockchainGamerBiz](https://www.blockchaingamer.biz/news/42304/nexpace-announces-10-million-nxpc-buyback/))

## Robinhood Chain right now

- **The chain:** mainnet has been live since July 2026. It's an Arbitrum L2 aimed at real-world assets and has no chain token yet. ([Eco](https://eco.com/support/en/articles/15859739-what-is-robinhood-chain-inside-robinhood-s-arbitrum-l2), [airdrops.io](https://airdrops.io/speculative/robinhood-chain/))
- **Games already there:**
  - Kindra is a free 3D browser skilling MMO with seven talents, crafting, fishing, farming, raids and groups. It is the closest thing to our life-sim idea.
  - Others: Cropz (a farm), Idle Grind, Yield Fields, Stockmon (a creature collector), Hollowfall (a pixel extraction game paying $ORE) and Farm Valley.
  - Gigaverse is coming, and Cambria is rumoured.
  - Sources: [egamers.io on Kindra](https://egamers.io/games/play-kindra/), [the egamers.io Robinhood index](https://egamers.io/games/?blockchain=robinhood), [Crypto Briefing on Hollowfall](https://cryptobriefing.com/robinhood-chain-hollowfall-play2earn-ore-token/), [playtoearn.com](https://playtoearn.com/news/robinhood-chain-has-real-games-here-are-the-top-5-october-2026).
- **Caution:** activity has cooled. One report says fee income is down 99% from the peak. We can't count on the chain alone to bring players. ([ChainCatcher](https://www.chaincatcher.com/en/article/2298049))
- **Money for builders:**
  - Builder grants run through the Arbitrum Mentorship Program, which closes Dec 6 and has $100K on offer.
  - There's also Net Forge, an open-source game engine on the chain.
  - Sources: [Robinhood Crypto](https://x.com/RobinhoodCrypto/status/2117709284108579041), [BlockchainGamerBiz newsletter](https://blockchaingamerbiz.substack.com/p/degens-games-robinhood-chain).

## Engine

- **Unreal in the browser needs Pixel Streaming.** The game runs on a GPU server per player and streams video, so cost grows with every player. Unreal dropped HTML5 export after 4.24. It's not practical for a mass web game. ([Needle](https://cloud.needle.tools/compare/playcanvas-vs-unreal), [Cinevva](https://app.cinevva.com/blog/2026-06-09-web-game-engines-2026-comparison))
- **The browser options:**
  - PlayCanvas: a full engine with an editor, and its docs show Colyseus multiplayer.
  - Three.js: what Crownfall uses now. It gives full control, but we build the game systems ourselves.
  - People are already shipping real-time browser MMOs on Three.js.
  - Sources: [PlayCanvas networking docs](https://developer.playcanvas.com/tags/networking/), [Realm of Echoes on the Three.js forum](https://discourse.threejs.org/t/realm-of-echoes-a-real-time-browser-mmorpg-built-with-three-js-and-rust-wasm/93006).

## Ideas this gives us

1. **The token is earned by beating other players, never printed as a reward.** Prize pools come from entry fees. Then the token can't inflate itself to death the way SLP did.
2. **Loot is fixed-supply items, not token drips.** Chariots, horses, armour, banners and halls are tradable and scarce. A win gives you an item to keep, sell or use. (This is the "burn tokens, keep the loot" idea.)
3. **A share of game revenue buys back and burns the token every week, shown on a public page.** We already have the /proof habit. Show "players spent X, the game paid out Y, Z was burned" live, the same test MapleStory Universe uses.
4. **Seasons and house wars are the heartbeat.** The 8 houses become teams (not coins). Each season runs a few weeks, and the winning house splits the pool. This is the thing that kept Pixels alive.
5. **Count humans, not wallets.** Google sign-in, one character per person, and rewards that only humans with play history can claim. Bot farming killed most games, and it's why Gigaverse picked this chain.
6. **A paid season pass.** Cosmetics and a premium track paid in USDG or the token, like Gigaverse's paid accounts. Real revenue, from day one.
7. **AI rival lords as a selling point.** We already have them. Give them more to do:
   - They hold the token, bet, trade, taunt you and form alliances against the leading house.
   - Players can follow a lord, or challenge one.
8. **Races you can watch and back.** A spectate mode for the Hippodrome with small, capped bets, and the AI lords commentating. (Keep pure betting small because of gambling law.)
9. **Don't fight Kindra on its own turf.** Kindra is a calm skilling MMO. Crownfall is competitive: houses, a throne, chariot racing and duels. The life-sim mode comes later as "your life in the realm" around that rivalry, not a farming game.
10. **Stay in the browser and get the look from Blender.** Do a full Blender pass, keep Three.js (or move to PlayCanvas), and use Colyseus for multiplayer. An Unreal desktop client can wait until people are playing.
11. **Apply for the Arbitrum Mentorship / Robinhood builder grant by Dec 6** with the testnet port. It takes no equity or tokens and adds credibility before any launch.
