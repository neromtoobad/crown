// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./Base.t.sol";
import {Races} from "../src/Races.sol";
import {Realm} from "../src/Realm.sol";

contract RacesTest is Base {
    event Whip(uint32 indexed race, address indexed player, uint8 house, uint32 tick);

    address starter = makeAddr("starter");

    function _bet(address who, uint32 n, uint8 house, uint256 amount) internal {
        vm.prank(who);
        races.bet(n, house, amount);
    }

    function _predictSeed(uint32 race, address by, bytes32 bh) internal pure returns (uint32) {
        return uint32(uint256(keccak256(abi.encodePacked(bh, race, by, bytes4("race")))));
    }

    function test_lapsFollowTheCups() public view {
        uint8[7] memory laps = [3, 2, 3, 1, 2, 3, 2];
        for (uint32 n = 0; n < 14; n++) {
            assertEq(races.lapsOf(n), laps[n % 7]);
        }
    }

    function test_lapsAreAlwaysOneToThree() public view {
        for (uint32 n = 0; n < 1000; n++) {
            uint8 l = races.lapsOf(n);
            assertTrue(l >= 1 && l <= races.MAX_LAPS());
        }
        assertEq(races.lapsOf(type(uint32).max), [3, 2, 3, 1, 2, 3, 2][type(uint32).max % 7]);
    }

    function test_aFullRace() public {
        join(ana, 1);
        join(bob, 2);
        join(dee, 4);
        uint32 n = races.callRace();
        Races.RaceView memory v = races.getRace(n);
        assertEq(v.laps, 3);
        assertEq(v.offAt, START + 90);
        assertFalse(v.started);
        assertEq(v.sim, address(sim));
        assertEq(realm.getRealm().races, 1);

        // Everyone backs every team a little, so whoever wins has several backers.
        for (uint8 h = 0; h < 8; h++) {
            _bet(ana, n, h, 30 ether);
            _bet(bob, n, h, 70 ether + h);
            if (h < 4) _bet(cy, n, h, 13 ether);
            else _bet(dee, n, h, 17 ether);
        }
        uint256 total = 8 * 30 ether + 8 * 70 ether + 28 + 4 * 13 ether + 4 * 17 ether;
        assertEq(token.balanceOf(address(races)), total);
        assertTrue(realm.getPlayer(cy).raced);

        vm.expectRevert(Races.BetTooSmall.selector);
        vm.prank(ana);
        races.bet(n, 0, 9 ether);
        vm.expectRevert(Races.StillRunning.selector);
        races.settle(n);

        vm.warp(START + 90);
        vm.expectRevert(Races.BettingClosed.selector);
        vm.prank(ana);
        races.bet(n, 0, 10 ether);

        vm.prank(starter);
        uint32 seed = races.startRace(n);
        assertEq(races.getRace(n).seed, seed);
        assertEq(races.getRace(n).startedAt, START + 90);
        vm.expectRevert(Races.AlreadyStarted.selector);
        races.startRace(n);

        // Whips: three a ticket, in the first 40 s, each a fee and favour for the whipper's house.
        uint256 pot = realm.pot();
        vm.warp(START + 95);
        vm.expectEmit(true, true, false, true, address(races));
        emit Whip(n, ana, 3, 51);
        vm.prank(ana);
        assertEq(races.whip(n, 3), 51);
        assertEq(realm.pot(), pot + 8.5 ether);
        assertEq(realm.favourOf(1, ana), 10 ether);
        vm.warp(START + 100);
        vm.startPrank(ana);
        races.whip(n, 3);
        races.whip(n, 3);
        vm.expectRevert(Races.WhipsUsed.selector);
        races.whip(n, 3);
        vm.stopPrank();
        vm.prank(dee);
        races.whip(n, 6);
        vm.expectRevert(Realm.JoinFirst.selector);
        vm.prank(cy); // has a ticket but joined no house
        races.whip(n, 0);
        vm.expectRevert(Races.NoTicket.selector);
        vm.prank(owner);
        races.whip(n, 0);
        assertEq(races.getTicket(n, ana).whips, 3);
        assertEq(races.getRace(n).whipTicks.length, 4);
        assertEq(realm.getRealm().houses[4].favour, 10 ether);

        vm.warp(START + 129);
        vm.expectRevert(Races.StillRunning.selector);
        races.settle(n);
        vm.warp(START + 130);
        vm.expectRevert(Races.TooLateToWhip.selector);
        vm.prank(bob);
        races.whip(n, 0);

        uint256 tre = token.balanceOf(treasury);
        uint256 supply = token.totalSupply();
        pot = realm.pot();
        uint8[8] memory order = races.settle(n);
        (uint8[8] memory o2, uint32[8] memory fm,) =
            sim.run(seed, 3, races.getRace(n).whipTicks, races.getRace(n).whipHouses);
        assertEq(keccak256(abi.encode(order)), keccak256(abi.encode(o2)), "the race is the simulator's");
        v = races.getRace(n);
        assertTrue(v.settled);
        assertEq(v.finishMs[order[0]], fm[order[0]]);
        uint256 cut = (total * 500) / 10_000;
        assertEq(token.balanceOf(treasury) - tre, (cut * 10) / 100, "takeout: 10% to the treasury");
        assertEq(supply - token.totalSupply(), (cut * 5) / 100, "takeout: 5% burned");
        assertEq(realm.pot() - pot, cut - (cut * 10) / 100 - (cut * 5) / 100, "takeout: 85% to the season pot");
        assertEq(v.payout, total - cut);
        vm.expectRevert(Races.AlreadySettled.selector);
        races.settle(n);

        uint8 w = order[0];
        address[4] memory ps = [ana, bob, cy, dee];
        uint256 paid;
        uint256 winners;
        for (uint256 i = 0; i < 4; i++) {
            Races.TicketView memory t = races.getTicket(n, ps[i]);
            if (t.bets[w] == 0) {
                vm.expectRevert(Races.NotAWinner.selector);
                vm.prank(ps[i]);
                races.claimRace(n);
                continue;
            }
            winners++;
            uint256 bal = token.balanceOf(ps[i]);
            vm.prank(ps[i]);
            uint256 got = races.claimRace(n);
            assertEq(got, (v.payout * t.bets[w]) / v.pools[w]);
            assertEq(got, t.owed);
            assertEq(token.balanceOf(ps[i]) - bal, got);
            paid += got;
            vm.expectRevert(Races.AlreadyClaimed.selector);
            vm.prank(ps[i]);
            races.claimRace(n);
        }
        assertEq(winners, 3);
        assertEq(races.getRace(n).claimed, paid);
        assertLe(paid, v.payout);
        assertLt(v.payout - paid, winners, "dust under one wei per winning ticket");
        assertEq(token.balanceOf(address(races)), v.payout - paid, "only the dust stays");
    }

    function test_whipsMoveTheMockRace() public view {
        uint32[] memory none = new uint32[](0);
        uint8[] memory noneH = new uint8[](0);
        (, uint32[8] memory a,) = sim.run(12345, 2, none, noneH);
        uint32[] memory t = new uint32[](2);
        uint8[] memory hs = new uint8[](2);
        (t[0], t[1], hs[0], hs[1]) = (5, 9, 4, 4);
        (, uint32[8] memory b,) = sim.run(12345, 2, t, hs);
        assertEq(a[4] - b[4], 1200);
        assertEq(a[3], b[3]);
    }

    function test_anUnstartedRaceSettlesWithoutWhips() public {
        uint32 n = races.callRace();
        _bet(ana, n, 2, 10 ether);
        vm.warp(START + 90 + 39);
        vm.expectRevert(Races.StillRunning.selector);
        races.settle(n);
        vm.warp(START + 90 + 40);
        races.settle(n);
        Races.RaceView memory v = races.getRace(n);
        assertTrue(v.started && v.settled);
        assertEq(v.whipTicks.length, 0);
    }

    function test_noStartBeforeTheOff() public {
        uint32 n = races.callRace();
        vm.expectRevert(Races.BettingOpen.selector);
        races.startRace(n);
        vm.expectRevert(Races.BettingOpen.selector);
        vm.prank(ana);
        races.whip(n, 0);
    }

    function test_aWhipStartsTheRace() public {
        join(ana, 0);
        uint32 n = races.callRace();
        _bet(ana, n, 2, 10 ether);
        vm.warp(START + 92);
        vm.prank(ana);
        assertEq(races.whip(n, 2), 1, "the first tick after the start");
        assertEq(races.getRace(n).startedAt, START + 92);
    }

    function test_nobodyBackedTheWinnerAllGoesToThePot() public {
        uint32 n = races.callRace();
        // Predict the race (seeds are predictable on this chain: see the note in Realm) and back a loser.
        bytes32 bh = keccak256("start block");
        uint32 seed = _predictSeed(n, starter, bh);
        (uint8[8] memory order,,) = sim.run(seed, races.lapsOf(n), new uint32[](0), new uint8[](0));
        uint8 loser = order[7];
        _bet(ana, n, loser, 100 ether);
        vm.warp(START + 90);
        vm.roll(500);
        vm.setBlockhash(499, bh);
        vm.prank(starter);
        assertEq(races.startRace(n), seed);
        vm.warp(START + 130);
        uint256 pot = realm.pot();
        races.settle(n);
        // Takeout 5: 4.25 to the pot; the other 95 to the pot too.
        assertEq(realm.pot() - pot, 4.25 ether + 95 ether);
        assertEq(races.getRace(n).payout, 0);
        assertEq(token.balanceOf(address(races)), 0);
        vm.expectRevert(Races.NotAWinner.selector);
        vm.prank(ana);
        races.claimRace(n);
    }

    function test_anEmptyRaceSettles() public {
        uint32 n = races.callRace();
        vm.warp(START + 130);
        uint256 pot = realm.pot();
        races.settle(n);
        assertEq(realm.pot(), pot);
    }

    function test_callNeedsTheLastSettled() public {
        races.callRace();
        vm.expectRevert(Races.LastNotSettled.selector);
        races.callRace();
    }

    function test_noSuchRace() public {
        vm.expectRevert(Races.NoSuchRace.selector);
        races.getRace(0);
        vm.expectRevert(Races.NoSuchRace.selector);
        races.settle(3);
    }

    function test_claimBeforeSettleReverts() public {
        uint32 n = races.callRace();
        _bet(ana, n, 2, 10 ether);
        vm.expectRevert(Races.NotSettled.selector);
        vm.prank(ana);
        races.claimRace(n);
    }

    function test_oldRacesCloseAndUnclaimedGoesToThePot() public {
        uint32 n = races.callRace();
        for (uint8 h = 0; h < 8; h++) {
            _bet(ana, n, h, 10 ether + h);
            _bet(bob, n, h, 33 ether + 7 * h);
        }
        vm.warp(START + 130);
        uint8 w = races.settle(n)[0];
        vm.prank(ana);
        uint256 got = races.claimRace(n);
        Races.RaceView memory v = races.getRace(n);
        uint256 left = v.payout - got; // Bob's share and the dust
        assertGt(left, 0);
        assertEq(left, token.balanceOf(address(races)));
        w;
        // 99 more races...
        uint256 t = START + 130;
        for (uint32 i = 1; i < 100; i++) {
            races.callRace();
            t += 130;
            vm.warp(t);
            races.settle(i);
        }
        uint256 pot = realm.pot();
        races.callRace(); // race 100: race 0 is closed
        assertEq(realm.pot() - pot, left);
        assertTrue(races.getRace(0).swept);
        assertEq(token.balanceOf(address(races)), 0, "nothing stuck");
        vm.expectRevert(Races.RaceClosed.selector);
        vm.prank(bob);
        races.claimRace(n);
        assertEq(races.getTicket(n, bob).owed, 0);
    }

    function test_theWhipRackIsBounded() public {
        uint32 n = races.callRace();
        address[] memory ws = new address[](33);
        for (uint256 i = 0; i < 33; i++) {
            ws[i] = address(uint160(0x10000 + i));
            vm.prank(owner);
            token.transfer(ws[i], 100 ether);
            vm.startPrank(ws[i]);
            token.approve(address(races), type(uint256).max);
            realm.join(uint8(i % 8));
            races.bet(n, 0, 10 ether);
            vm.stopPrank();
        }
        vm.warp(START + 90);
        for (uint256 i = 0; i < 32; i++) {
            vm.startPrank(ws[i]);
            races.whip(n, 1);
            races.whip(n, 1);
            races.whip(n, 1);
            vm.stopPrank();
        }
        assertEq(races.getRace(n).whipTicks.length, 96);
        vm.expectRevert(Races.WhipRackEmpty.selector);
        vm.prank(ws[32]);
        races.whip(n, 1);
        vm.warp(START + 130);
        races.settle(n); // 96 whips still settle
    }
}
