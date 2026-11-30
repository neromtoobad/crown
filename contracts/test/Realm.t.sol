// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base, HallsRef} from "./Base.t.sol";
import {Vm} from "forge-std/Vm.sol";
import {Realm} from "../src/Realm.sol";
import {ICrown} from "../src/interfaces/ICrown.sol";

contract NamesAndHousesTest is Base {
    event Named(address indexed player, string name);
    event Joined(address indexed player, uint32 indexed season, uint8 house);

    function test_setNameAndChangeIt() public {
        vm.expectEmit(true, false, false, true, address(realm));
        emit Named(ana, "ana-of-corrin-7");
        vm.prank(ana);
        realm.setName("ana-of-corrin-7");
        assertEq(realm.getPlayer(ana).name, "ana-of-corrin-7");
        vm.prank(ana);
        realm.setName("zz");
        assertEq(realm.getPlayer(ana).name, "zz");
        vm.prank(bob);
        realm.setName("zz"); // names need not be unique
        assertEq(realm.nameOf(bob), "zz");
        vm.prank(cy);
        realm.setName("abcdefghijklmnopqrstuvwx"); // 24 bytes
    }

    function test_badNamesRevert() public {
        string[8] memory bad = ["a", "abcdefghijklmnopqrstuvwxy", "Ana", "ana bob", "ana_b", "ana.b", unicode"ané", ""];
        for (uint256 i = 0; i < bad.length; i++) {
            vm.expectRevert(Realm.BadName.selector);
            vm.prank(ana);
            realm.setName(bad[i]);
        }
    }

    function test_joinOncePerSeason() public {
        vm.expectEmit(true, true, false, true, address(realm));
        emit Joined(ana, 1, 5);
        join(ana, 5);
        Realm.PlayerView memory p = realm.getPlayer(ana);
        assertEq(p.house, 5);
        assertTrue(p.joinedEver);
        assertEq(realm.getRealm().houses[5].members, 1);
        vm.expectRevert(Realm.AlreadyJoined.selector);
        vm.prank(ana);
        realm.join(5);
        vm.expectRevert(Realm.AlreadyJoined.selector);
        vm.prank(ana);
        realm.join(2);
    }

    function test_noSuchHouse() public {
        vm.expectRevert(Realm.NoSuchHouse.selector);
        vm.prank(ana);
        realm.join(8);
    }

    function test_unjoinedPlayerHasNoHouse() public view {
        assertEq(realm.getPlayer(ana).house, 255);
        assertEq(realm.houseOf(1, ana), 255);
    }

    function test_enterNeedsAHouse() public {
        vm.expectRevert(Realm.JoinFirst.selector);
        vm.prank(ana);
        realm.enter(4);
    }

    function test_canSwitchWhenTheSeasonTurns() public {
        join(ana, 5);
        vm.warp(START + SEASON);
        realm.endSeason();
        assertEq(realm.getPlayer(ana).house, 255, "a new season starts unjoined");
        join(ana, 2);
        assertEq(realm.getPlayer(ana).house, 2);
        assertEq(realm.houseOf(1, ana), 5);
    }
}

contract HallRoundsTest is Base {
    event Finished(
        uint64 indexed round,
        address indexed player,
        uint8 hall,
        bool won,
        uint8 grade,
        bool judged,
        uint32 score,
        uint256 favour
    );

    function setUp() public override {
        super.setUp();
        join(ana, 1);
        join(bob, 1);
    }

    function test_entryIsFavourForTheJoinedHouse() public {
        uint64 id = enter(ana, 6); // Marrow's hall costs 25; favour goes to house 1, which Ana joined
        assertEq(id, 1);
        assertEq(realm.favourOf(1, ana), 25 ether);
        assertEq(realm.getRealm().houses[1].favour, 25 ether);
        assertEq(realm.getRealm().houses[6].favour, 0);
        assertEq(realm.getRealm().houses[6].rounds, 1);
        assertEq(realm.getPlayer(ana).plays, 1);
    }

    function test_reportedWinInAnUnjudgedHall() public {
        uint64 id = enter(ana, 4);
        (bool judged,) = realm.hallSeed(id);
        assertFalse(judged, "other halls roll no seed");
        vm.expectEmit(true, true, false, true, address(realm));
        emit Finished(id, ana, 4, true, 80, false, 0, 0);
        vm.prank(ana);
        assertTrue(realm.finish(id, true, 80, ""));
        Realm.PlayerView memory p = realm.getPlayer(ana);
        assertEq(p.wins, 1);
        assertEq(p.hallsWon, 1 << 4);
        assertEq(realm.getRealm().houses[4].wins, 1);
        assertEq(realm.favourOf(1, ana), 20 ether, "a reported win earns no favour");
    }

    function test_reportedWinMovesNoFavour() public {
        // Ana reports every round won and perfect; Bob every round lost. Same entries, same favour.
        for (uint256 i = 0; i < 3; i++) {
            uint64 a = enter(ana, 4);
            vm.prank(ana);
            realm.finish(a, true, 100, "");
            uint64 b = enter(bob, 4);
            vm.prank(bob);
            assertFalse(realm.finish(b, false, 0, ""));
        }
        assertEq(realm.favourOf(1, ana), realm.favourOf(1, bob));
        assertEq(realm.favourOf(1, ana), 60 ether);
        assertEq(realm.getPlayer(bob).wins, 0);
    }

    function test_gradeIsCapped() public {
        uint64 id = enter(ana, 5);
        vm.expectEmit(true, true, false, true, address(realm));
        emit Finished(id, ana, 5, true, 100, false, 0, 0);
        vm.prank(ana);
        realm.finish(id, true, 250, "");
    }

    function test_onlyYouFinishYourRound() public {
        uint64 id = enter(ana, 4);
        vm.expectRevert(Realm.NotYourRound.selector);
        vm.prank(bob);
        realm.finish(id, true, 100, "");
    }

    function test_aLateRoundIsLost() public {
        uint64 id = enter(ana, 4);
        vm.warp(START + 3601);
        vm.prank(bob);
        assertFalse(realm.finish(id, true, 100, ""));
        assertEq(realm.getPlayer(ana).wins, 0);
        vm.expectRevert(Realm.NoRound.selector);
        vm.prank(ana);
        realm.finish(id, true, 100, "");
    }

    function test_judgedHallIgnoresAForgedWin() public {
        for (uint8 hall = 0; hall <= 2; hall += 2) {
            uint64 id = enter(ana, hall);
            uint32 seed = seedOf(id);
            // Signals: the moves for another seed. Cups: every pick one slot off (another seed's picks can clear three
            // rounds by luck, 1 in 27).
            bytes memory wrong = HallsRef.perfect(hall, hall == 0 ? seed ^ 0x5555 : seed);
            if (hall == 2) {
                for (uint256 i = 0; i < wrong.length; i++) {
                    wrong[i] = bytes1((uint8(wrong[i]) + 1) % 3);
                }
            }
            vm.prank(ana);
            assertFalse(realm.finish(id, true, 100, wrong));
            (bool still,) = realm.hallSeed(id);
            assertFalse(still, "the seed is dropped with the round");
            vm.prank(ana);
            // No moves at all: lost too.
            uint64 id2 = realm.enter(hall);
            vm.prank(ana);
            assertFalse(realm.finish(id2, true, 100, ""));
        }
        assertEq(realm.getPlayer(ana).wins, 0);
        assertEq(realm.favourOf(1, ana), 80 ether, "entries only");
    }

    function test_judgedSignalsWinGradesAndEarnsFavour() public {
        uint64 id = enter(ana, 0);
        uint32 seed = seedOf(id);
        bool[] memory plan = HallsRef.allTrue(8);
        plan[1] = false;
        plan[4] = false;
        bytes memory play = HallsRef.sigAll(seed, plan); // six in, two wrecked: graded 33
        vm.expectEmit(true, true, false, true, address(realm));
        emit Finished(id, ana, 0, true, 33, true, 6, 6.6 ether);
        vm.prank(ana);
        assertTrue(realm.finish(id, false, 0, play));
        assertEq(realm.favourOf(1, ana), 26.6 ether);
        Realm.PlayerView memory p = realm.getPlayer(ana);
        assertEq(p.wins, 1);
        assertEq(p.hallsWon, 1);
        assertEq(realm.getRealm().houses[0].wins, 1);
    }

    function test_judgedCupsPerfectWin() public {
        uint64 id = winJudged(ana, 2);
        assertEq(realm.favourOf(1, ana), 40 ether, "entry plus entry * 100 / 100");
        assertEq(realm.getPlayer(ana).hallsWon, 1 << 2);
        (bool still,) = realm.hallSeed(id);
        assertFalse(still);
    }

    function test_aLateJudgedRoundIsLostEvenIfPerfect() public {
        uint64 id = enter(ana, 2);
        bytes memory play = HallsRef.perfect(2, seedOf(id));
        vm.warp(START + 3601);
        vm.prank(ana);
        assertFalse(realm.finish(id, true, 100, play));
    }

    function test_twoRoundsInOneBlockGetDifferentSeeds() public {
        uint64 a = enter(ana, 2);
        uint64 b = enter(ana, 2);
        assertTrue(seedOf(a) != seedOf(b));
        uint64 c = enter(bob, 2);
        assertTrue(seedOf(c) != seedOf(b));
    }

    function test_tooManyMoves() public {
        uint64 id = enter(ana, 0);
        vm.expectRevert(Realm.TooManyMoves.selector);
        vm.prank(ana);
        realm.finish(id, false, 0, new bytes(129));
    }

    function test_winAfterTheSeasonTurnedEarnsForTheNewHouseOnly() public {
        vm.warp(START + SEASON - 60);
        uint64 id = enter(ana, 2);
        bytes memory play = HallsRef.perfect(2, seedOf(id));
        vm.warp(START + SEASON);
        realm.endSeason();
        // Not joined in season 2: the win counts, but its favour can't change season 1's settled numbers.
        vm.prank(ana);
        assertTrue(realm.finish(id, false, 0, play));
        assertEq(realm.favourOf(1, ana), 20 ether);
        assertEq(realm.favourOf(2, ana), 0);
    }

    function test_ownerSetsEntry() public {
        vm.prank(owner);
        realm.setEntry(3, 7 ether);
        assertEq(realm.getRealm().houses[3].entry, 7 ether);
        enter(ana, 3);
        assertEq(realm.favourOf(1, ana), 7 ether);
    }
}

contract LibraryTest is Base {
    event Staked(uint64 indexed round, address indexed player, uint256 stake, uint256 wager, uint8[5] dice);

    function test_oddsAreFairLessFivePercent() public view {
        uint256[5] memory odds = realm.getLibrary(0).odds;
        for (uint256 k = 1; k <= 5; k++) {
            uint256 n;
            for (uint256 x = 0; x < 7776; x++) {
                uint256 sixes;
                uint256 y = x;
                for (uint256 i = 0; i < 5; i++) {
                    if (y % 6 == 0) sixes++;
                    y /= 6;
                }
                if (sixes >= k) n++;
            }
            assertEq(n, odds[k - 1]);
        }
        uint256 one = 1 ether;
        uint256 fair = (one * 7776) / 4651;
        assertEq(realm.libraryPays(1 ether, 1), fair - fair / 20);
    }

    function test_roll5SkipsHighBytes() public view {
        bytes32 h = bytes32(hex"fcfdfeff0001020304");
        uint8[5] memory d = realm.roll5(h);
        assertEq(d[0], 1);
        assertEq(d[1], 2);
        assertEq(d[4], 5);
    }

    function test_stakeTakesTheEdgeUnderTheFeeRule() public {
        uint256 bank = realm.libraryBank();
        uint256 supply = token.totalSupply();
        vm.prank(ana);
        uint64 id = realm.stake(100 ether);
        // edge 5 CROWN: 4.25 to the bank, 0.5 to the treasury, 0.25 burned; 95 wagered.
        assertEq(realm.libraryBank(), bank + 4.25 ether);
        assertEq(token.balanceOf(treasury), 0.5 ether);
        assertEq(supply - token.totalSupply(), 0.25 ether);
        Realm.LibraryView memory l = realm.getLibrary(id);
        assertTrue(l.open);
        assertEq(l.stake, 100 ether);
        assertEq(l.wager, 95 ether);
        assertEq(l.who, ana);
        for (uint256 i = 0; i < 5; i++) {
            assertTrue(l.mine[i] >= 1 && l.mine[i] <= 6);
        }
        assertEq(realm.getPlayer(ana).plays, 1);
    }

    function test_winAndLoseAreSettledByTheChain() public {
        bool sawWin;
        bool sawLoss;
        for (uint256 i = 0; i < 40 && !(sawWin && sawLoss); i++) {
            uint256 bank = realm.libraryBank();
            uint256 bal = token.balanceOf(ana);
            vm.prank(ana);
            uint64 id = realm.stake(10 ether);
            uint256 afterEdge = realm.libraryBank();
            assertEq(afterEdge, bank + 0.425 ether);
            (uint8 face, uint8 have) = mostFace(realm.getLibrary(id).mine);
            nextBlock(keccak256(abi.encode(i)));
            vm.prank(ana);
            bool won = realm.bid(id, have + 1, face);
            assertFalse(realm.getLibrary(id).open, "the cup is cleared");
            uint256 pays = realm.libraryPays(10 ether, 1);
            if (won) {
                sawWin = true;
                assertEq(token.balanceOf(ana), bal - 10 ether + pays);
                assertEq(realm.libraryBank(), afterEdge - (pays - 9.5 ether));
                assertTrue(realm.getPlayer(ana).hallsWon & (1 << 8) != 0);
            } else {
                sawLoss = true;
                assertEq(token.balanceOf(ana), bal - 10 ether);
                assertEq(realm.libraryBank(), afterEdge + 9.5 ether);
            }
            assertEq(token.balanceOf(address(realm)), realmOwed(new uint64[](0)), "balance covers exactly what's owed");
        }
        assertTrue(sawWin && sawLoss);
    }

    function test_resultMatchesTheDice() public {
        vm.recordLogs();
        (uint64 id, bool won) = wager(ana, 20 ether, 1, keccak256("x"));
        id;
        // Recount from the LibraryResult event's two cups.
        bytes32 sig = keccak256("LibraryResult(uint64,address,uint8,uint8,uint8[5],uint8[5],uint8,bool,uint256)");
        bool found;
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] != sig) continue;
            (uint8 count, uint8 face, uint8[5] memory mine, uint8[5] memory his, uint8 shown, bool w,) =
                abi.decode(logs[i].data, (uint8, uint8, uint8[5], uint8[5], uint8, bool, uint256));
            uint8 n;
            for (uint256 j = 0; j < 5; j++) {
                if (mine[j] == face) n++;
                if (his[j] == face) n++;
            }
            assertEq(n, shown);
            assertEq(w, shown >= count);
            assertEq(w, won);
            found = true;
        }
        assertTrue(found);
    }

    function test_winRateNearTheOdds() public {
        uint256 wins;
        for (uint256 s = 0; s < 256; s++) {
            (, bool won) = wager(ana, 10 ether, 1, keccak256(abi.encode("seed", s)));
            if (won) wins++;
        }
        // 4651 / 7776 = 0.598
        assertGt(wins, 128);
        assertLt(wins, 180);
    }

    function test_haseebRollsInALaterBlock() public {
        vm.prank(ana);
        uint64 id = realm.stake(10 ether);
        (uint8 face, uint8 have) = mostFace(realm.getLibrary(id).mine);
        vm.expectRevert(Realm.LaterBlock.selector);
        vm.prank(ana);
        realm.bid(id, have + 1, face);
    }

    function test_theBankMustCoverTheBid() public {
        vm.prank(ana);
        uint64 id = realm.stake(500 ether);
        (uint8 face, uint8 have) = mostFace(realm.getLibrary(id).mine);
        nextBlock(keccak256("b"));
        // Needing five more of a face pays ~7,387x: more than half the 1M bank.
        if (have == 0) {
            vm.expectRevert(Realm.BankCantCover.selector);
            vm.prank(ana);
            realm.bid(id, 5, face);
        } else {
            vm.expectRevert(Realm.BadBid.selector);
            vm.prank(ana);
            realm.bid(id, have + 6, face);
        }
        // An easy bid is still fine.
        vm.prank(ana);
        realm.bid(id, have + 1, face);
    }

    function test_needFiveIsTooMuchForTheBank() public view {
        uint256 pays = realm.libraryPays(500 ether, 5);
        assertGt(pays - 475 ether, realm.libraryBank() / 2);
    }

    function test_stakesAreLimited() public {
        vm.startPrank(ana);
        vm.expectRevert(Realm.StakeOutOfRange.selector);
        realm.stake(9 ether);
        vm.expectRevert(Realm.StakeOutOfRange.selector);
        realm.stake(501 ether);
        vm.stopPrank();
    }

    function test_anEmptyBankTakesNoStake() public {
        Realm r2 = new Realm(ICrown(address(token)), owner, treasury, SEASON);
        vm.startPrank(ana);
        token.approve(address(r2), type(uint256).max);
        vm.expectRevert(Realm.BankCantCover.selector);
        r2.stake(10 ether);
        r2.fundLibrary(20 ether); // covers 10-CROWN stakes (bank/2 >= 0.59 * 10)
        r2.stake(10 ether);
        vm.expectRevert(Realm.BankCantCover.selector);
        r2.stake(100 ether);
        vm.stopPrank();
    }

    function test_badBids() public {
        vm.prank(ana);
        uint64 id = realm.stake(10 ether);
        (uint8 face, uint8 have) = mostFace(realm.getLibrary(id).mine);
        nextBlock(keccak256("c"));
        vm.startPrank(ana);
        vm.expectRevert(Realm.BadBid.selector);
        realm.bid(id, have, face); // not more than you hold
        vm.expectRevert(Realm.BadBid.selector);
        realm.bid(id, 3, 7); // no face 7
        vm.stopPrank();
        vm.expectRevert(Realm.NotYourRound.selector);
        vm.prank(bob);
        realm.bid(id, have + 1, face);
    }

    function test_walkingOutLosesTheWager() public {
        vm.prank(ana);
        uint64 id = realm.stake(10 ether);
        uint256 bank = realm.libraryBank();
        vm.prank(ana);
        assertFalse(realm.finish(id, true, 100, "")); // a reported win counts for nothing here
        assertEq(realm.libraryBank(), bank + 9.5 ether);
        assertEq(realm.getPlayer(ana).hallsWon, 0);
    }

    function test_aLateLibraryRoundIsLost() public {
        vm.prank(ana);
        uint64 id = realm.stake(10 ether);
        uint256 bank = realm.libraryBank();
        vm.warp(START + 3601);
        nextBlock(keccak256("d"));
        vm.expectRevert(Realm.NoRound.selector);
        vm.prank(ana);
        realm.bid(id, 5, 6);
        vm.prank(bob);
        realm.finish(id, false, 0, "");
        assertEq(realm.libraryBank(), bank + 9.5 ether);
    }

    function test_bidOnAHallRoundReverts() public {
        join(ana, 0);
        uint64 id = enter(ana, 4);
        vm.expectRevert(Realm.NotTheLibrary.selector);
        vm.prank(ana);
        realm.bid(id, 1, 1);
    }

    function test_anyoneFundsTheBank() public {
        uint256 bank = realm.libraryBank();
        vm.prank(bob);
        realm.fundLibrary(5 ether);
        assertEq(realm.libraryBank(), bank + 5 ether);
        vm.expectRevert(Realm.ZeroAmount.selector);
        vm.prank(bob);
        realm.fundLibrary(0);
    }
}

contract SealsTest is Base {
    function _toMint(address who, uint8 house) internal {
        vm.prank(who);
        realm.seal(0);
        join(who, house);
        winJudged(who, 2); // a round played (and a Cups win)
        vm.prank(who);
        realm.seal(1);
    }

    function test_gateTakesTheToll() public {
        uint256 bal = token.balanceOf(ana);
        vm.prank(ana);
        realm.seal(0);
        assertEq(token.balanceOf(ana), bal - 10 ether);
        assertEq(realm.getPlayer(ana).seals, 1);
        vm.expectRevert(Realm.HaveSeal.selector);
        vm.prank(ana);
        realm.seal(0);
    }

    function test_gateNeedsApproval() public {
        address broke = makeAddr("broke");
        vm.expectRevert();
        vm.prank(broke);
        realm.seal(0);
    }

    function test_mintNeedsGateHouseAndARound() public {
        vm.expectRevert(abi.encodeWithSelector(Realm.SealLocked.selector, 1));
        vm.prank(ana);
        realm.seal(1);
        vm.prank(ana);
        realm.seal(0);
        vm.expectRevert(abi.encodeWithSelector(Realm.SealLocked.selector, 1));
        vm.prank(ana);
        realm.seal(1);
        join(ana, 3);
        vm.expectRevert(abi.encodeWithSelector(Realm.SealLocked.selector, 1));
        vm.prank(ana);
        realm.seal(1);
        enter(ana, 4);
        vm.prank(ana);
        realm.seal(1);
        assertEq(realm.getPlayer(ana).seals, 3);
    }

    function test_bridgeNeedsACupsWin() public {
        vm.prank(ana);
        realm.seal(0);
        join(ana, 3);
        enter(ana, 4);
        vm.prank(ana);
        realm.seal(1);
        vm.expectRevert(abi.encodeWithSelector(Realm.SealLocked.selector, 2));
        vm.prank(ana);
        realm.seal(2);
        winJudged(ana, 2);
        vm.prank(ana);
        realm.seal(2);
    }

    function test_bridgeNeedsMintFirst() public {
        join(ana, 3);
        winJudged(ana, 2);
        vm.expectRevert(abi.encodeWithSelector(Realm.SealLocked.selector, 2));
        vm.prank(ana);
        realm.seal(2);
    }

    function test_lighthouseNeedsASignalsWin() public {
        _toMint(ana, 3);
        vm.expectRevert(abi.encodeWithSelector(Realm.SealLocked.selector, 3));
        vm.prank(ana);
        realm.seal(3);
        winJudged(ana, 0);
        vm.prank(ana);
        realm.seal(3);
    }

    function test_librarySealNeedsALibraryWin() public {
        _toMint(ana, 3);
        vm.expectRevert(abi.encodeWithSelector(Realm.SealLocked.selector, 4));
        vm.prank(ana);
        realm.seal(4);
        _winLibrary(ana);
        vm.prank(ana);
        realm.seal(4);
    }

    function test_hippodromeNeedsABet() public {
        _toMint(ana, 3);
        vm.expectRevert(abi.encodeWithSelector(Realm.SealLocked.selector, 5));
        vm.prank(ana);
        realm.seal(5);
        uint32 n = races.callRace();
        vm.prank(ana);
        races.bet(n, 3, 10 ether);
        assertTrue(realm.getPlayer(ana).raced);
        vm.prank(ana);
        realm.seal(5);
    }

    function test_throneNeedsSixSealsAndThreeHalls() public {
        _toMint(ana, 3);
        vm.prank(ana);
        realm.seal(2);
        winJudged(ana, 0);
        vm.prank(ana);
        realm.seal(3);
        _winLibrary(ana);
        vm.prank(ana);
        realm.seal(4);
        uint32 n = races.callRace();
        vm.prank(ana);
        races.bet(n, 3, 10 ether);
        // Wins in two houses' halls (Cups, Signals) and the Library: not three houses yet.
        vm.expectRevert(abi.encodeWithSelector(Realm.SealLocked.selector, 6));
        vm.prank(ana);
        realm.seal(6);
        vm.prank(ana);
        realm.seal(5);
        vm.expectRevert(abi.encodeWithSelector(Realm.SealLocked.selector, 6));
        vm.prank(ana);
        realm.seal(6);
        uint64 id = enter(ana, 7);
        vm.prank(ana);
        realm.finish(id, true, 90, "");
        vm.prank(ana);
        realm.seal(6);
        assertEq(realm.getPlayer(ana).seals, 0x7f);
    }

    function test_noSuchSeal() public {
        vm.expectRevert(Realm.NoSuchSeal.selector);
        vm.prank(ana);
        realm.seal(7);
    }

    function _winLibrary(address who) internal {
        for (uint256 i = 0; i < 50; i++) {
            (, bool won) = wager(who, 10 ether, 1, keccak256(abi.encode("lib", i)));
            if (won) return;
        }
        revert("no library win in 50 tries");
    }
}
