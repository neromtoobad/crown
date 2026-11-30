// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./Base.t.sol";
import {Races} from "../src/Races.sol";
import {RaceSimulator} from "../src/RaceSimulator.sol";
import {IRaceSim} from "../src/interfaces/IRaceSim.sol";

/// Races settled by the real whole-number simulator (not the mock): the contract's result must be exactly what anyone
/// gets by running the same race through `RaceSimulator.run`, and settling must fit well inside Arbitrum's 32M cap.
contract RealSimTest is Base {
    RaceSimulator real;

    function setUp() public override {
        super.setUp();
        real = new RaceSimulator();
        vm.prank(owner);
        races.setSim(IRaceSim(address(real)));
    }

    function _race(uint256 salt) internal returns (uint32 n, uint256 gasUsed) {
        n = races.callRace();
        Races.RaceView memory v = races.getRace(n);
        address[4] memory ps = [ana, bob, cy, dee];
        for (uint8 h = 0; h < 8; h++) {
            vm.prank(ps[h % 4]);
            races.bet(n, h, 10 ether + h);
        }
        vm.warp(v.offAt);
        vm.roll(block.number + 1 + (salt % 7));
        races.startRace(n);
        // A few whips from joined players, spread over the first seconds.
        vm.warp(v.offAt + 3 + (salt % 5));
        vm.prank(ana);
        races.whip(n, uint8(salt % 8));
        vm.warp(v.offAt + 12);
        vm.prank(bob);
        races.whip(n, uint8((salt + 3) % 8));
        vm.warp(v.offAt + 200);
        uint256 g = gasleft();
        races.settle(n);
        gasUsed = g - gasleft();
    }

    function test_realSimSettlesAndMatchesAReplay() public {
        join(ana, 1);
        join(bob, 5);
        uint256 worst;
        for (uint256 i = 0; i < 7; i++) {
            (uint32 n, uint256 used) = _race(i * 7919 + 13);
            if (used > worst) worst = used;
            Races.RaceView memory v = races.getRace(n);
            assertTrue(v.settled, "settled");
            assertFalse(v.voided, "not voided");
            (uint8[8] memory order, uint32[8] memory fin, uint32 ticks) = real.run(v.seed, v.laps, v.whipTicks, v.whipHouses);
            for (uint256 k = 0; k < 8; k++) {
                assertEq(v.order[k], order[k], "order matches a replay");
                assertEq(v.finishMs[k], fin[k], "finish times match a replay");
            }
            assertEq(v.ticks, ticks, "ticks match");
            vm.warp(block.timestamp + 1 hours);
        }
        emit log_named_uint("worst settle gas (7 races, real sim)", worst);
        assertLt(worst, 20_000_000, "settle fits well under the 32M cap");
    }
}
