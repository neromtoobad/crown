// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./Base.t.sol";
import {Realm} from "../src/Realm.sol";

contract SeasonsTest is Base {
    uint256 constant P68 = 68 ether;
    event SeasonCrowned(uint32 indexed season, uint8 house, uint256 pot, uint256 favour);

    function _play() internal {
        join(ana, 1);
        join(bob, 1);
        join(cy, 2);
        enter(ana, 3);
        enter(ana, 4);
        enter(bob, 5);
        enter(cy, 0);
    }

    function test_crownIsClaimedProRata() public {
        _play();
        assertEq(realm.pot(), 4 * 17 ether);
        vm.expectRevert(Realm.SeasonNotOver.selector);
        realm.endSeason();
        vm.warp(START + SEASON);
        vm.expectEmit(true, false, false, true, address(realm));
        emit SeasonCrowned(1, 1, 68 ether, 60 ether);
        vm.prank(dee); // anyone
        assertEq(realm.endSeason(), 1);
        assertEq(realm.season(), 2);
        assertEq(uint256(realm.seasonEnds()), START + 2 * SEASON);
        assertEq(realm.pot(), 0);

        Realm.CrownView memory c = realm.getCrown(1, ana);
        assertTrue(c.ended);
        assertEq(c.crowned, 1);
        assertEq(c.mine, 40 ether);
        assertEq(c.share, (P68 * 40) / 60);

        vm.prank(ana);
        uint256 a = realm.claimCrown(1);
        assertEq(a, (P68 * 40) / 60);
        vm.prank(bob);
        uint256 b = realm.claimCrown(1);
        assertEq(b, (P68 * 20) / 60);
        assertLe(a + b, 68 ether);
        assertLt(68 ether - a - b, 2, "dust under a wei a claimer");
        assertTrue(realm.getCrown(1, ana).claimed);

        vm.expectRevert(Realm.AlreadyClaimed.selector);
        vm.prank(ana);
        realm.claimCrown(1);
        vm.expectRevert(Realm.NoFavour.selector); // played for house 2
        vm.prank(cy);
        realm.claimCrown(1);
        vm.expectRevert(Realm.NoFavour.selector); // never joined
        vm.prank(dee);
        realm.claimCrown(1);
        vm.expectRevert(Realm.NoSuchSeason.selector);
        vm.prank(ana);
        realm.claimCrown(2);
        vm.expectRevert(Realm.NoSuchSeason.selector);
        vm.prank(ana);
        realm.claimCrown(0);
        assertEq(token.balanceOf(address(realm)), realmOwed(new uint64[](0)));
    }

    function test_tiesGoToTheLowestHouse() public {
        join(ana, 5);
        join(bob, 3);
        enter(ana, 0 + 1);
        enter(bob, 1);
        vm.warp(START + SEASON);
        assertEq(realm.endSeason(), 3);
    }

    function test_noFavourCrownsNobodyAndThePotCarriesOn() public {
        vm.prank(ana);
        realm.seal(0); // a toll: pot without favour
        assertEq(realm.pot(), 8.5 ether);
        vm.warp(START + SEASON);
        assertEq(realm.endSeason(), 255);
        assertEq(realm.pot(), 8.5 ether);
        Realm.CrownView memory c = realm.getCrown(1, ana);
        assertEq(c.crowned, 255);
        assertEq(c.pot, 0);
        vm.expectRevert(Realm.NobodyCrowned.selector);
        vm.prank(ana);
        realm.claimCrown(1);
    }

    function test_unclaimedCrownRollsIntoTheNextAndClaimsClose() public {
        _play();
        vm.warp(START + SEASON);
        realm.endSeason();
        vm.prank(ana);
        uint256 a = realm.claimCrown(1);
        uint256 left = 68 ether - a; // Bob never claims
        // Season 2: Cy plays for house 6 alone.
        join(cy, 6);
        enter(cy, 2);
        vm.warp(START + 2 * SEASON);
        vm.prank(ana);
        assertEq(realm.endSeason(), 6);
        (,, uint256 pot2,,) = realm.seasons(2);
        assertEq(pot2, left + 17 ether, "season 1's leftover joined season 2's pot");
        assertEq(realm.seasonsClosed(), 1);
        assertTrue(realm.getCrown(1, bob).closed);
        vm.expectRevert(Realm.ClaimsClosed.selector);
        vm.prank(bob);
        realm.claimCrown(1);
        vm.prank(cy);
        assertEq(realm.claimCrown(2), pot2, "the only player takes it all");
        assertEq(token.balanceOf(address(realm)), realmOwed(new uint64[](0)));
    }

    function test_seasonLengthChangesForFutureSeasons() public {
        vm.prank(owner);
        realm.setSeasonSecs(1 days);
        assertEq(uint256(realm.seasonEnds()), START + SEASON, "the running season keeps its end");
        vm.warp(START + SEASON);
        realm.endSeason();
        assertEq(uint256(realm.seasonEnds()), START + SEASON + 1 days);
    }

    function test_favourIsPerSeason() public {
        _play();
        vm.warp(START + SEASON);
        realm.endSeason();
        assertEq(realm.getPlayer(ana).favour, 0);
        assertEq(realm.getRealm().houses[1].favour, 0);
        assertEq(realm.getHouseFavour(1)[1], 60 ether);
    }

    function test_whipFavourCountsForTheCrown() public {
        join(ana, 7);
        join(bob, 6);
        enter(bob, 0); // house 6: 20
        uint32 n = races.callRace();
        vm.prank(ana);
        races.bet(n, 0, 10 ether);
        vm.warp(START + 95);
        vm.startPrank(ana);
        races.whip(n, 0);
        races.whip(n, 1);
        races.whip(n, 2); // house 7: 30
        vm.stopPrank();
        vm.warp(START + SEASON);
        assertEq(realm.endSeason(), 7);
    }

    function test_anyoneCanAddToThePot() public {
        vm.prank(dee);
        realm.addToPot(5 ether);
        assertEq(realm.pot(), 5 ether);
    }
}
