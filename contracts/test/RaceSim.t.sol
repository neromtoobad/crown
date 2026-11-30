// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console} from "forge-std/Test.sol";
import {RaceSim} from "../src/RaceSim.sol";
import {RaceSimulator} from "../src/RaceSimulator.sol";

/// Every race in test/fixtures/races.json was run by the browser's sim (web/src/realm/raceSim.ts, written by
/// web/tools/race-fixture.ts). The Solidity port must give the same order, finish times, tick count and lanes.
contract RaceSimTest is Test {
    RaceSimulator sim;
    string path;

    function setUp() public {
        sim = new RaceSimulator();
        path = string.concat(vm.projectRoot(), "/test/fixtures/races.json");
    }

    function _key(uint256 i, string memory field) internal pure returns (string memory) {
        return string.concat(".races[", vm.toString(i), "].", field);
    }

    function _whips(string memory json, uint256 i)
        internal
        pure
        returns (uint32[] memory ticks, uint8[] memory houses)
    {
        uint256[] memory t = vm.parseJsonUintArray(json, _key(i, "whipTicks"));
        uint256[] memory h = vm.parseJsonUintArray(json, _key(i, "whipHouses"));
        ticks = new uint32[](t.length);
        houses = new uint8[](h.length);
        for (uint256 k; k < t.length; ++k) {
            ticks[k] = uint32(t[k]);
            houses[k] = uint8(h[k]);
        }
    }

    struct Out {
        uint8[8] order;
        uint32[8] finishMs;
        uint32 ticks;
    }

    /// Run fixture race `i` through the contract and check it against the browser's result. Returns the gas it took.
    function _check(string memory json, uint256 i) internal view returns (uint256 g, uint256 ticks) {
        uint32 seed = uint32(vm.parseJsonUint(json, _key(i, "seed")));
        Out memory o;
        (g, o) = _run(json, i, seed);
        ticks = o.ticks;
        string memory name = vm.parseJsonString(json, _key(i, "name"));
        assertEq(o.ticks, vm.parseJsonUint(json, _key(i, "ticks")), string.concat(name, ": ticks"));
        _eq8(o.order, vm.parseJsonUintArray(json, _key(i, "order")), string.concat(name, ": order"));
        uint256[] memory ef = vm.parseJsonUintArray(json, _key(i, "finishMs"));
        for (uint256 h; h < 8; ++h) {
            assertEq(o.finishMs[h], ef[h], string.concat(name, ": finishMs"));
        }
        _eq8(sim.startLanes(seed), vm.parseJsonUintArray(json, _key(i, "lanes")), string.concat(name, ": lanes"));
    }

    function _run(string memory json, uint256 i, uint32 seed) internal view returns (uint256 g, Out memory o) {
        uint8 laps = uint8(vm.parseJsonUint(json, _key(i, "laps")));
        (uint32[] memory wt, uint8[] memory wh) = _whips(json, i);
        uint256 g0 = gasleft();
        (o.order, o.finishMs, o.ticks) = sim.run(seed, laps, wt, wh);
        g = g0 - gasleft();
    }

    function _eq8(uint8[8] memory got, uint256[] memory want, string memory what) internal pure {
        assertEq(want.length, 8, what);
        for (uint256 h; h < 8; ++h) {
            assertEq(got[h], want[h], what);
        }
    }

    function test_matchesBrowserFixtures() public view {
        string memory json = vm.readFile(path); // in memory: read from storage on every lookup, it costs a fortune
        uint256 n = vm.parseJsonUint(json, ".count");
        assertGe(n, 60, "fixture too small");
        // Gas over the races the game runs (1 to 3 laps), and separately over the races cut off at MAX_TICKS.
        uint256 gMin = type(uint256).max;
        uint256 gMax;
        uint256 gSum;
        uint256 games;
        uint256 maxTicks;
        uint256 heaviest;
        uint256 cutMax;
        for (uint256 i; i < n; ++i) {
            (uint256 g, uint256 ticks) = _check(json, i);
            if (vm.parseJsonUint(json, _key(i, "laps")) > 3) {
                if (g > cutMax) cutMax = g;
                continue;
            }
            ++games;
            gSum += g;
            if (g < gMin) gMin = g;
            if (g > gMax) {
                gMax = g;
                heaviest = i;
            }
            if (ticks > maxTicks) maxTicks = ticks;
        }
        console.log("races matched:", n);
        console.log("game races (1-3 laps):", games);
        console.log("  gas min:", gMin);
        console.log("  gas avg:", gSum / games);
        console.log("  gas max:", gMax);
        console.log("  heaviest:", vm.parseJsonString(json, _key(heaviest, "name")));
        console.log("  longest, ticks:", maxTicks);
        console.log("gas max, a race cut off at 1800 ticks:", cutMax);
        assertLt(gMax, 20_000_000, "the longest game race must settle under 20M gas");
    }

    // ---- Hand-written edge cases ----

    function test_ordersAreAPermutationAndFinishersComeFirst() public view {
        (uint8[8] memory order, uint32[8] memory finishMs, uint32 ticks) =
            sim.run(123456789, 2, new uint32[](0), new uint8[](0));
        assertLt(ticks, RaceSim.MAX_TICKS);
        uint256 seen;
        uint32 last;
        for (uint256 i; i < 8; ++i) {
            seen |= 1 << order[i];
            uint32 f = finishMs[order[i]];
            assertGt(f, 0, "everyone finishes a 2-lap race");
            assertGe(f, last, "order follows finish time");
            last = f;
        }
        assertEq(seen, 0xff);
        uint8[8] memory lanes = sim.startLanes(123456789);
        uint256 laneSeen;
        for (uint256 h; h < 8; ++h) {
            laneSeen |= 1 << lanes[h];
        }
        assertEq(laneSeen, 0xff);
    }

    function test_sameInputsSameResult() public view {
        uint32[] memory wt = new uint32[](3);
        uint8[] memory wh = new uint8[](3);
        (wt[0], wt[1], wt[2]) = (10, 10, 200);
        (wh[0], wh[1], wh[2]) = (2, 2, 5);
        (uint8[8] memory o1, uint32[8] memory f1, uint32 t1) = sim.run(42, 3, wt, wh);
        // Whip order in the arrays doesn't matter: only which tick and which house.
        (wt[0], wt[2]) = (200, 10);
        (wh[0], wh[2]) = (5, 2);
        (uint8[8] memory o2, uint32[8] memory f2, uint32 t2) = sim.run(42, 3, wt, wh);
        assertEq(t1, t2);
        for (uint256 i; i < 8; ++i) {
            assertEq(o1[i], o2[i]);
            assertEq(f1[i], f2[i]);
        }
    }

    function test_aWhipChangesTheRace() public view {
        (, uint32[8] memory f0,) = sim.run(42, 1, new uint32[](0), new uint8[](0));
        uint32[] memory wt = new uint32[](1);
        uint8[] memory wh = new uint8[](1);
        wt[0] = 30;
        wh[0] = 4;
        (, uint32[8] memory f1,) = sim.run(42, 1, wt, wh);
        assertTrue(f1[4] != f0[4], "the whipped team's time changes");
    }

    function test_revertsOnZeroLaps() public {
        vm.expectRevert(RaceSim.BadLaps.selector);
        sim.run(1, 0, new uint32[](0), new uint8[](0));
    }

    function test_revertsOnBadHouse() public {
        uint32[] memory wt = new uint32[](1);
        uint8[] memory wh = new uint8[](1);
        wt[0] = 5;
        wh[0] = 8;
        vm.expectRevert(RaceSim.BadWhips.selector);
        sim.run(1, 1, wt, wh);
    }

    function test_revertsOnMismatchedWhips() public {
        vm.expectRevert(RaceSim.BadWhips.selector);
        sim.run(1, 1, new uint32[](2), new uint8[](1));
    }
}
