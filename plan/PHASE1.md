# Phase 1: Crown on Robinhood Chain testnet

Started 30 Nov 2026. Robinhood Chain testnet: chain id 46630, RPC https://rpc.testnet.chain.robinhood.com, explorer https://explorer.testnet.chain.robinhood.com.

**Done when:**
- a new player signs in with Google
- they get test $CROWN and a little gas
- they pick a house, play halls, take seals and bet on and whip a race, all paid in test $CROWN
- they see themselves on a leaderboard
- a season ends and the crowned house's players claim the pot
- a proof page rebuilds every number from the chain

## What carries over from the NEAR build

| NEAR (crownfall `chain/src`) | Robinhood Chain (this repo, `contracts/`) |
|---|---|
| 8 house coins on a bonding curve (`market.rs`, NEP-245) | **One token, $CROWN** (ERC-20, fixed supply). Houses become teams you join each season |
| `enter` burns house coin, `finish` scores the round | `enter` pays a $CROWN entry, `finish` scores the round. Judged halls (Cups, Signals) are still replayed by the contract against the round's seed (`halls.rs`) |
| Library: stake NEAR, contract rolls the dice | Stake $CROWN, contract rolls the dice, pays from the Library's bank |
| Seals of the Seven Wardens | Same checks. The Gate's toll is paid in $CROWN |
| Races: bet NEAR, whips, contract re-runs the race (`sim.rs`, floats) | Bet $CROWN, whips, contract re-runs the race. The sim is rewritten in **whole-number maths**, because the EVM and Stylus have no floating point, and the browser uses the same integer sim so both agree to the bit |
| Seasons: most favour is crowned, its players split the pool | Same, with the pool in $CROWN |
| Google sign-in makes a NEAR account (`/api/lord`) | Google sign-in: the browser makes a key, and the server checks the Google token and sends gas and test $CROWN once per Google account |

## The money rule (every fee)

85% to the prize pool or season pot, 10% to the treasury, 5% burned. No reward is ever minted. Supply: 1,000,000,000 $CROWN, minted once at deploy.

Testnet only: a faucet contract hands out test $CROWN (1,000 a day per address), and the sign-in server can drip to new players.

## Order of work

1. Contracts: `CrownToken`, `CrownFaucet`, `Realm` (houses, halls, Library, seals, seasons, races), plus Foundry tests.
2. Integer race sim in TS (`web/src/realm/raceSim.ts`) and Solidity (`RaceSim`), with a fixture test proving they match, and a gas budget for settling a race (Arbitrum caps a transaction at 32M gas).
3. Deploy to testnet with a Crown deployer key (kept in `contracts/.env.testnet`, never committed).
4. Web: replace `web/src/chain/near.ts` with an EVM adapter (viem) behind the same `chain/game.ts` API; Google sign-in with a browser key and a gas/token drip endpoint; leaderboards from contract events.
5. The AI rival lords (`agents/rivals.mjs` in the crownfall repo) moved to EVM.
6. Proof page, a short video, then the Arbitrum Mentorship form (closes Dec 6).

## Honest limits in phase 1

- Randomness: Arbitrum's `prevrandao` is a constant, so seeds come from the previous block hash. A sequencer could predict them. That's fine on testnet. Mainnet needs a VRF or commit-reveal.
- Halls the contract can't replay still trust the browser's "won". Those halls only earn favour, never pay out directly.
