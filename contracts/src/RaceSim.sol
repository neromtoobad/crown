// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title RaceSim
/// @notice The chariot race at the Hippodrome, in whole-number maths. It is line for line the same as
///         `web/src/realm/raceSim.ts` (`newRace` + `tick` with no player driving), so the browser's replay and the
///         chain's result agree to the bit; `test/RaceSim.t.sol` checks it against races written by the browser.
/// @dev Keep the two in step: same operations, same order, same constants. Every division truncates toward zero,
///      as `Math.trunc` does in the TS (`sdiv` for the one signed value, drift), and every intermediate stays below
///      2^53, which the TS holds exactly in a double.
///      Units: fractions in millionths, progress in billionths of a lap, speed in millionths of a world unit a second,
///      lane position in hundredths of a lane, finish times in microseconds after the off.
///      The tick loop is inline assembly over a flat block of memory (one 9-word record per team) because the plain
///      Solidity version, with its bounds checks and pointer chasing, cost about 5x the gas.
library RaceSim {
    uint256 internal constant HOUSES = 8;
    /// @notice No race runs longer than this (3 minutes); a team that hasn't finished by then is placed by distance.
    uint256 internal constant MAX_TICKS = 1800;

    // Fixed-point constants: the same literals as raceSim.ts.
    uint256 private constant ONE = 1_000_000; // fractions (form, drift, stamina)
    uint256 private constant LAP = 1_000_000_000; // progress
    uint256 private constant BASE = 26_000_000; // 26 units a second: a fair team
    uint256 private constant HALF_BASE = 13_000_000;
    uint256 private constant COOL = 11_700_000; // the cool-down lap: 45% of BASE
    uint256 private constant LN = 100; // lane position is in hundredths of a lane
    uint256 private constant LANE_STEP = 16;
    uint256 private constant LAP_A = 38_396_348; // lapLen(ln) = LAP_A + LAP_B * ln, in 1e-5 units
    uint256 private constant LAP_B = 8_325;
    uint256 private constant DIST_K = 10_000_000; // dP = V * DIST_K / lapLen
    uint256 private constant AHEAD_GAP = 36_310_666; // a length and a half, in billionths of a lap
    uint256 private constant BODY_GAP = 24_207_111; // a length
    uint256 private constant CLEAR_GAP = 19_365_689; // 0.8 of a length
    uint256 private constant WHIP_TICKS = 22; // +14% for 2.2 s
    uint256 private constant R_LAST_LAP_WHIP = 85_899_346; // rand < 0.02
    uint256 private constant R_WHIP = 17_179_870; // rand < 0.004
    uint256 private constant R_BOXED_MOVE = 343_597_384; // rand < 0.08
    uint256 private constant R_RAIL_MOVE = 107_374_183; // rand < 0.025

    // One record per team, at b + house * REC. Word offsets:
    uint256 private constant REC = 0x120;
    uint256 private constant P = 0x00; // progress
    uint256 private constant V = 0x20; // speed
    uint256 private constant LNP = 0x40; // lane position
    uint256 private constant TL = 0x60; // the lane it's heading for
    uint256 private constant FORM = 0x80;
    uint256 private constant DRIFT = 0xa0; // signed
    uint256 private constant STAM = 0xc0;
    uint256 private constant WHIP = 0xe0; // ticks of whip left
    uint256 private constant FIN = 0x100; // finish, microseconds after the off; 0 until it crosses the line
    uint256 private constant RNG = 0x900; // after the 8 records: the mulberry32 state
    uint256 private constant WORDS = 73; // 8 records of 9 words, and the generator

    error BadLaps();
    error BadWhips();

    /// @notice Run a race to the end: every team over the line, or MAX_TICKS.
    /// @param seed The race's seed.
    /// @param laps Laps to run (1 or more).
    /// @param whipTicks The tick each whip lands on (tenths of a second since the start, plus one). Order and repeats
    ///        don't matter; a tick of 0 or past MAX_TICKS never comes.
    /// @param whipHouses The house (0..7) each whip is cracked over, matched with `whipTicks`.
    /// @return order Houses from first to last: finishers by time, then the rest by distance (ties keep house order).
    /// @return finishMs Milliseconds after the off when each house crossed the line, by house (0 if it never did).
    /// @return ticks Ticks run.
    function run(uint32 seed, uint8 laps, uint32[] memory whipTicks, uint8[] memory whipHouses)
        internal
        pure
        returns (uint8[8] memory order, uint32[8] memory finishMs, uint32 ticks)
    {
        if (laps == 0) revert BadLaps();
        if (whipTicks.length != whipHouses.length) revert BadWhips();
        // The whips cracked on each tick, as a bit per house.
        bytes memory wm = new bytes(MAX_TICKS + 1);
        for (uint256 k; k < whipTicks.length; ++k) {
            uint256 h = whipHouses[k];
            if (h >= HOUSES) revert BadWhips();
            uint256 t = whipTicks[k];
            if (t <= MAX_TICKS) wm[t] = wm[t] | bytes1(uint8(1 << h));
        }

        uint256 b = _start(seed);
        uint256 lapsP = uint256(laps) * LAP;
        uint256 tick;
        uint256 done;
        uint256 lordNext; // the lords' whips for the next tick, a bit per house
        unchecked {
            while (tick < MAX_TICKS && done < HOUSES) {
                ++tick;
                uint256 now_ = lordNext | uint8(wm[tick]);
                lordNext = 0;
                if (now_ != 0) {
                    for (uint256 h; h < HOUSES; ++h) {
                        if (now_ & (1 << h) != 0) _put(b, h, WHIP, WHIP_TICKS);
                    }
                }
                for (uint256 i; i < HOUSES; ++i) {
                    (uint256 lordWhip, uint256 crossed) = _step(b, i, tick, lapsP);
                    lordNext |= lordWhip << i;
                    done += crossed;
                }
            }

            // Finishers by time, then the rest by distance; a stable insertion sort, so ties keep house order.
            uint256[8] memory o;
            for (uint256 i; i < HOUSES; ++i) {
                uint256 j = i;
                while (j > 0 && _before(b, i, o[j - 1])) {
                    o[j] = o[j - 1];
                    --j;
                }
                o[j] = i;
            }
            for (uint256 i; i < HOUSES; ++i) {
                order[i] = uint8(o[i]);
                uint256 f = _get(b, i, FIN);
                finishMs[i] = f == 0 ? 0 : uint32((f + 500) / 1000);
            }
        }
        ticks = uint32(tick);
    }

    /// @notice The lane each house starts in, by house (the same draw `run` makes first).
    function startLanes(uint32 seed) internal pure returns (uint8[8] memory lanes) {
        uint256 b = _start(seed);
        for (uint256 h; h < HOUSES; ++h) {
            lanes[h] = uint8(_get(b, h, TL));
        }
    }

    /// Make the teams' records: shuffle the lanes, then draw each team's form (and the practice pool the browser
    /// draws, to keep the stream in step). Returns the records' base.
    function _start(uint32 seed) private pure returns (uint256 b) {
        uint256[] memory block_ = new uint256[](WORDS); // zeroed
        assembly ("memory-safe") {
            b := add(block_, 0x20)
        }
        _put(b, 0, RNG, seed);
        uint256[8] memory lanes = [uint256(0), 1, 2, 3, 4, 5, 6, 7];
        unchecked {
            for (uint256 i = HOUSES - 1; i > 0; --i) {
                uint256 j = (_next(b) * (i + 1)) >> 32;
                (lanes[i], lanes[j]) = (lanes[j], lanes[i]);
            }
            for (uint256 i; i < HOUSES; ++i) {
                _put(b, lanes[i], TL, i);
                _put(b, lanes[i], LNP, i * LN);
            }
            for (uint256 h; h < HOUSES; ++h) {
                _put(b, h, FORM, 950_000 + ((_next(b) * 100_000) >> 32)); // 0.95 to 1.05
                _put(b, h, STAM, ONE);
                _next(b); // the practice pool
            }
        }
    }

    /// One tick for team `i`, in the same order as the TS: the lord's whip roll, the pace it aims for, the traffic
    /// ahead and a lane change, then speed, lane and progress. Returns whether the lord cracks a whip (it lands next
    /// tick) and whether the team crossed the line now.
    function _step(uint256 b, uint256 i, uint256 tick, uint256 lapsP)
        private
        pure
        returns (uint256 lordWhip, uint256 crossed)
    {
        assembly ("memory-safe") {
            // rand(): the mulberry32, a whole number in [0, 2^32)
            function rnd(base) -> x {
                let ptr := add(base, RNG)
                let a := and(add(mload(ptr), 0x6d2b79f5), 0xffffffff)
                mstore(ptr, a)
                let t := and(mul(xor(a, shr(15, a)), or(a, 1)), 0xffffffff)
                t := xor(t, and(add(t, and(mul(xor(t, shr(7, t)), or(t, 61)), 0xffffffff)), 0xffffffff))
                x := xor(t, shr(14, t))
            }
            // ahead(): the team right ahead of `me` in its lane (within 0.7 of a lane), within a length and a half;
            // 8 if none. Finished teams don't count. Unrolled over the 8 records (REC = 0x120 apart): `0 < g < bg` is
            // tested as `g - 1 < bg - 1` on wrapping words, which also skips `me`, whose g is 0.
            function ahead(base, p, ln) -> best {
                best := 8
                let bgm := sub(AHEAD_GAP, 1)
                let p1 := add(p, 1)
                let gm
                gm := sub(mload(base), p1)
                if lt(gm, bgm) { if near(base, ln) {
                    bgm := gm
                    best := 0
                } }
                gm := sub(mload(add(base, 0x120)), p1)
                if lt(gm, bgm) { if near(add(base, 0x120), ln) {
                    bgm := gm
                    best := 1
                } }
                gm := sub(mload(add(base, 0x240)), p1)
                if lt(gm, bgm) { if near(add(base, 0x240), ln) {
                    bgm := gm
                    best := 2
                } }
                gm := sub(mload(add(base, 0x360)), p1)
                if lt(gm, bgm) { if near(add(base, 0x360), ln) {
                    bgm := gm
                    best := 3
                } }
                gm := sub(mload(add(base, 0x480)), p1)
                if lt(gm, bgm) { if near(add(base, 0x480), ln) {
                    bgm := gm
                    best := 4
                } }
                gm := sub(mload(add(base, 0x5a0)), p1)
                if lt(gm, bgm) { if near(add(base, 0x5a0), ln) {
                    bgm := gm
                    best := 5
                } }
                gm := sub(mload(add(base, 0x6c0)), p1)
                if lt(gm, bgm) { if near(add(base, 0x6c0), ln) {
                    bgm := gm
                    best := 6
                } }
                gm := sub(mload(add(base, 0x7e0)), p1)
                if lt(gm, bgm) { if near(add(base, 0x7e0), ln) {
                    bgm := gm
                    best := 7
                } }
            }
            // near(): still racing, and within 0.7 of a lane of `ln` (`|d| <= 70` as `d + 70 <= 140`).
            function near(o, ln) -> ok {
                ok := and(iszero(mload(add(o, FIN))), lt(add(sub(mload(add(o, LNP)), ln), 70), 141))
            }
            // clear(): is lane `l` (0..7; anything else is not) clear beside `me`: no team within 0.85 of a lane and
            // 0.8 of a length either way? (`|d| < 85` as `d + 84 < 169`, `|g| < CLEAR_GAP` likewise.)
            function clear(base, me, l) -> ok {
                if lt(l, 8) {
                    ok := 1
                    let at := mul(l, LN)
                    let p := mload(add(base, mul(me, REC)))
                    let o := base
                    for { let j := 0 } lt(j, 8) { j := add(j, 1) } {
                        if iszero(eq(j, me)) {
                            if lt(add(sub(mload(add(o, LNP)), at), 84), 169) {
                                if lt(add(sub(mload(o), p), sub(CLEAR_GAP, 1)), sub(mul(CLEAR_GAP, 2), 1)) {
                                    ok := 0
                                    break
                                }
                            }
                        }
                        o := add(o, REC)
                    }
                }
            }
            // pace(): the speed the team aims for, from its form, its drift, a whip and its stamina.
            function pace(base, r) -> target {
                // drift = drift * 0.97 + (rand - 0.5) * 0.012
                let drift :=
                    add(
                        sdiv(mul(mload(add(r, DRIFT)), 97), 100),
                        sdiv(mul(sub(rnd(base), 2147483648), 12000), 4294967296)
                    )
                mstore(add(r, DRIFT), drift)
                target := div(mul(BASE, mload(add(r, FORM))), ONE)
                target := div(mul(target, add(ONE, drift)), ONE) // * (1 + drift); 1 + drift is always > 0
                let st := mload(add(r, STAM))
                let wh := mload(add(r, WHIP))
                switch wh
                case 0 {
                    st := add(st, 2000)
                    if gt(st, ONE) { st := ONE }
                }
                default {
                    target := div(mul(target, 114), 100)
                    switch gt(st, 16000)
                    case 1 { st := sub(st, 16000) }
                    default { st := 0 }
                    mstore(add(r, WHIP), sub(wh, 1))
                }
                mstore(add(r, STAM), st)
                target := div(mul(target, add(840000, div(mul(st, 16), 100))), ONE) // * (0.84 + 0.16 * stamina)
            }
            // traffic(): boxed in, a team just ahead in your lane sets your pace. A lord who is boxed in, or sees the
            // rail open, changes lane. For a team still racing.
            function traffic(base, me, r, target) -> t {
                t := target
                let p := mload(r)
                let ln := mload(add(r, LNP))
                let blocked := 0
                let f := ahead(base, p, ln)
                if lt(f, 8) {
                    let fo := add(base, mul(f, REC))
                    let fv := mload(add(fo, V))
                    blocked := lt(fv, t)
                    if lt(sub(mload(fo), p), BODY_GAP) { fv := div(mul(fv, 97), 100) }
                    if lt(fv, t) { t := fv }
                }
                let at := mload(add(r, TL))
                if lt(add(sub(ln, mul(at, LN)), 4), 9) {
                    // |ln - at| < 5
                    let roll := rnd(base)
                    switch blocked
                    case 1 {
                        if lt(roll, R_BOXED_MOVE) {
                            switch clear(base, me, add(at, 1))
                            case 1 { mstore(add(r, TL), add(at, 1)) }
                            default { if clear(base, me, sub(at, 1)) { mstore(add(r, TL), sub(at, 1)) } }
                        }
                    }
                    default {
                        if lt(roll, R_RAIL_MOVE) {
                            if clear(base, me, sub(at, 1)) { mstore(add(r, TL), sub(at, 1)) }
                        }
                    }
                }
            }
            // move(): speed toward the target, drift toward the lane it's heading for, and run on. 1 if it crossed
            // the line on this tick.
            function move(r, target, fin, k, lp) -> c {
                let v := mload(add(r, V))
                let rate := 9
                if lt(v, HALF_BASE) { rate := 5 }
                switch lt(target, v)
                case 0 { v := add(v, div(mul(sub(target, v), rate), 100)) }
                default { v := sub(v, div(mul(sub(v, target), rate), 100)) }
                mstore(add(r, V), v)
                let ln := mload(add(r, LNP))
                let to := mul(mload(add(r, TL)), LN)
                switch gt(to, ln)
                case 1 {
                    let d := sub(to, ln)
                    if gt(d, LANE_STEP) { d := LANE_STEP }
                    ln := add(ln, d)
                }
                default {
                    let d := sub(ln, to)
                    if gt(d, LANE_STEP) { d := LANE_STEP }
                    ln := sub(ln, d)
                }
                mstore(add(r, LNP), ln)
                let p := mload(r)
                let np := add(p, div(mul(v, DIST_K), add(LAP_A, mul(LAP_B, ln))))
                mstore(r, np)
                // Crossed the line this tick: interpolate when, in microseconds.
                if iszero(or(fin, lt(np, lp))) {
                    mstore(add(r, FIN), sub(mul(k, 100000), div(mul(sub(np, lp), 100000), sub(np, p))))
                    c := 1
                }
            }

            let r := add(b, mul(i, REC))
            let fin := mload(add(r, FIN))
            // The lords crack their own whips, more often on the last lap.
            if iszero(or(fin, mload(add(r, WHIP)))) {
                let th := R_WHIP
                if lt(sub(lapsP, mload(r)), LAP) { th := R_LAST_LAP_WHIP }
                lordWhip := lt(rnd(b), th)
            }
            let target := pace(b, r)
            switch fin
            case 0 { target := traffic(b, i, r, target) }
            default { target := COOL } // the cool-down lap
            crossed := move(r, target, fin, tick, lapsP)
        }
    }

    /// Does house `a` place ahead of house `c`?
    function _before(uint256 b, uint256 a, uint256 c) private pure returns (bool) {
        uint256 fa = _get(b, a, FIN);
        uint256 fc = _get(b, c, FIN);
        if (fa != 0 && fc != 0) return fa < fc;
        if (fa != 0) return true;
        if (fc != 0) return false;
        return _get(b, a, P) > _get(b, c, P);
    }

    /// The generator's next number, outside the tick loop (the same steps as `rnd` in `_step`).
    function _next(uint256 b) private pure returns (uint256 x) {
        assembly ("memory-safe") {
            let ptr := add(b, RNG)
            let a := and(add(mload(ptr), 0x6d2b79f5), 0xffffffff)
            mstore(ptr, a)
            let t := and(mul(xor(a, shr(15, a)), or(a, 1)), 0xffffffff)
            t := xor(t, and(add(t, and(mul(xor(t, shr(7, t)), or(t, 61)), 0xffffffff)), 0xffffffff))
            x := xor(t, shr(14, t))
        }
    }

    function _get(uint256 b, uint256 h, uint256 off) private pure returns (uint256 x) {
        assembly ("memory-safe") {
            x := mload(add(add(b, mul(h, REC)), off))
        }
    }

    function _put(uint256 b, uint256 h, uint256 off, uint256 x) private pure {
        assembly ("memory-safe") {
            mstore(add(add(b, mul(h, REC)), off), x)
        }
    }
}
