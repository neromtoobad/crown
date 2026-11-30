// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title Hall games the chain can judge (a port of crownfall `chain/src/halls.rs`)
/// @notice Two halls are played from a seed the Realm rolls at `enter`, so it can replay the round and decide the win
///         itself instead of taking the player's word:
///         - The Vintner's Cups (House Velmont, hall 2): `play[i]` is the table slot lifted in round i+1. Rounds count
///           up to the first miss; three of five wins.
///         - Lantern Signals (House Ashveil, hall 0): `play` is every lamp answered, in order (TOO_SLOW = 9 where
///           time ran out). Six ships in before three wrecks wins.
///         The browser runs the same generator (`web/src/games/seeded.ts`). Change one, change the other.
/// @dev    What the chain still can't see is how long a player took: the seed is public once entered, so a script can
///         answer perfectly. The check stops a forged "I won", not a bot.
library Halls {
    uint8 internal constant CUPS = 2;
    uint8 internal constant SIGNALS = 0;

    uint32 internal constant CUP_ROUNDS = 5;
    uint32 internal constant CUP_TO_WIN = 3;
    uint32 internal constant SIG_WIN = 6;
    uint32 internal constant SIG_MAX_SHIPS = 8;
    uint32 internal constant SIG_MAX_WRECKS = 3;
    uint8 internal constant TOO_SLOW = 9;

    /// mulberry32 state.
    struct Rng {
        uint32 s;
    }

    function judged(uint8 hall) internal pure returns (bool) {
        return hall == CUPS || hall == SIGNALS;
    }

    /// mulberry32: the same 32-bit generator as the browser.
    function next(Rng memory r) internal pure returns (uint32 out) {
        unchecked {
            r.s += 0x6D2B79F5;
            uint32 a = r.s;
            uint32 t = (a ^ (a >> 15)) * (a | 1);
            t = (t + ((t ^ (t >> 7)) * (t | 61))) ^ t;
            out = t ^ (t >> 14);
        }
    }

    /// A whole number below `n`: exactly `Math.floor(rand() * n)` in the browser.
    function int_(Rng memory r, uint32 n) internal pure returns (uint32) {
        return uint32((uint64(next(r)) * n) >> 32);
    }

    /// True with `pct` percent odds: exactly `rand() < pct / 100` in the browser.
    function chance(Rng memory r, uint64 pct) internal pure returns (bool) {
        return uint64(next(r)) * 100 < pct << 32;
    }

    // ---------- The Vintner's Cups ----------

    /// Rounds cleared. The ram coin is under cup 1, which starts in slot 1; `picks[i]` is the slot lifted in round i+1.
    function judgeCups(uint32 seed, bytes calldata picks) internal pure returns (uint32 cleared) {
        Rng memory r = Rng(seed);
        uint8[3] memory slot = [uint8(0), 1, 2]; // slot[cup] = the table position that cup is in
        for (uint32 round = 1; round <= CUP_ROUNDS; round++) {
            uint32 swaps = 3 + round * 2;
            for (uint32 i = 0; i < swaps; i++) {
                uint8 a = uint8(int_(r, 3));
                uint8 b = uint8(int_(r, 2));
                if (b >= a) b += 1;
                // A feint (from round 4) only looks like a swap. `chance` draws only when round >= 4, as in Rust.
                bool feint = round >= 4 && chance(r, 28);
                if (!feint) {
                    uint8 ca = slot[0] == a ? 0 : slot[1] == a ? 1 : 2;
                    uint8 cb = slot[0] == b ? 0 : slot[1] == b ? 1 : 2;
                    slot[ca] = b;
                    slot[cb] = a;
                }
            }
            if (picks.length >= round && uint8(picks[round - 1]) == slot[1]) {
                cleared++;
            } else {
                break;
            }
        }
    }

    // ---------- Lantern Signals ----------

    /// (ships brought in, wrecks) from every lamp answered, in order. A wrong lamp (or TOO_SLOW) wrecks that ship and
    /// the next lamp answers the next one.
    function judgeSignals(uint32 seed, bytes calldata lamps) internal pure returns (uint32 saved, uint32 wrecks) {
        Rng memory r = Rng(seed);
        uint256 it = 0;
        while (saved < SIG_MAX_SHIPS && wrecks < SIG_MAX_WRECKS) {
            uint256 len = 3 + (uint256(saved) * 3) / 4;
            // The whole sequence is drawn first, as `sig_ship` does, so the generator stays in step.
            uint8[] memory seq = new uint8[](len);
            for (uint256 i = 0; i < len; i++) {
                seq[i] = uint8(int_(r, 4));
            }
            bool wrecked = false;
            for (uint256 i = 0; i < len; i++) {
                if (it >= lamps.length) return (saved, wrecks); // walked out: this ship never came in
                uint8 got = uint8(lamps[it++]);
                if (got != seq[i]) {
                    wrecks++;
                    wrecked = true;
                    break;
                }
            }
            if (!wrecked) saved++;
        }
    }

    /// The chain's verdict on a judged hall: (won, grade 0-100, score).
    function judge(uint8 hall, uint32 seed, bytes calldata play)
        internal
        pure
        returns (bool won, uint8 grade, uint32 score)
    {
        uint32 win;
        uint32 top;
        if (hall == CUPS) {
            (score, win, top) = (judgeCups(seed, play), CUP_TO_WIN, CUP_ROUNDS);
        } else {
            (uint32 s,) = judgeSignals(seed, play);
            (score, win, top) = (s, SIG_WIN, SIG_MAX_SHIPS);
        }
        won = score >= win;
        grade = won ? uint8(((score - win + 1) * 100) / (top - win + 1)) : 0;
    }
}
