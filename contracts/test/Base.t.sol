// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, Vm} from "forge-std/Test.sol";
import {CrownToken} from "../src/CrownToken.sol";
import {CrownFaucet} from "../src/CrownFaucet.sol";
import {Realm} from "../src/Realm.sol";
import {Races} from "../src/Races.sol";
import {ICrown} from "../src/interfaces/ICrown.sol";
import {IRealm} from "../src/interfaces/IRealm.sol";
import {IRaceSim} from "../src/interfaces/IRaceSim.sol";
import {MockRaceSim} from "../src/mocks/MockRaceSim.sol";
import {Halls} from "../src/lib/Halls.sol";

/// Perfect (or planned) plays for the judged halls, from the same generator (tests only).
library HallsRef {
    function cupAnswers(uint32 seed) internal pure returns (bytes memory out) {
        Halls.Rng memory r = Halls.Rng(seed);
        uint8[3] memory slot = [uint8(0), 1, 2];
        out = new bytes(5);
        for (uint32 round = 1; round <= 5; round++) {
            for (uint32 i = 0; i < 3 + round * 2; i++) {
                uint8 a = uint8(Halls.int_(r, 3));
                uint8 b = uint8(Halls.int_(r, 2));
                if (b >= a) b += 1;
                bool feint = round >= 4 && Halls.chance(r, 28);
                if (!feint) {
                    uint8 ca = slot[0] == a ? 0 : slot[1] == a ? 1 : 2;
                    uint8 cb = slot[0] == b ? 0 : slot[1] == b ? 1 : 2;
                    slot[ca] = b;
                    slot[cb] = a;
                }
            }
            out[round - 1] = bytes1(slot[1]);
        }
    }

    /// plan[i]: answer ship i right (true) or wreck it on its first lamp (false).
    function sigAll(uint32 seed, bool[] memory plan) internal pure returns (bytes memory out) {
        Halls.Rng memory r = Halls.Rng(seed);
        uint256 saved;
        for (uint256 p = 0; p < plan.length; p++) {
            uint256 len = 3 + (saved * 3) / 4;
            bytes memory seq = new bytes(len);
            for (uint256 i = 0; i < len; i++) {
                seq[i] = bytes1(uint8(Halls.int_(r, 4)));
            }
            if (plan[p]) {
                out = bytes.concat(out, seq);
                saved++;
            } else {
                out = bytes.concat(out, bytes1(uint8(9)));
            }
        }
    }

    function allTrue(uint256 n) internal pure returns (bool[] memory p) {
        p = new bool[](n);
        for (uint256 i = 0; i < n; i++) {
            p[i] = true;
        }
    }

    function perfect(uint8 hall, uint32 seed) internal pure returns (bytes memory) {
        return hall == 2 ? cupAnswers(seed) : sigAll(seed, allTrue(8));
    }
}

abstract contract Base is Test {
    CrownToken token;
    CrownFaucet faucet;
    Realm realm;
    Races races;
    MockRaceSim sim;

    address owner = makeAddr("owner");
    address treasury = makeAddr("treasury");
    address ana = makeAddr("ana");
    address bob = makeAddr("bob");
    address cy = makeAddr("cy");
    address dee = makeAddr("dee");

    uint64 constant SEASON = 7 days;
    uint256 constant START = 1_800_000_000;

    function setUp() public virtual {
        vm.warp(START);
        vm.roll(100);
        token = new CrownToken(owner);
        sim = new MockRaceSim();
        realm = new Realm(ICrown(address(token)), owner, treasury, SEASON);
        races = new Races(ICrown(address(token)), IRealm(address(realm)), IRaceSim(address(sim)), owner);
        faucet = new CrownFaucet(token, owner);
        vm.startPrank(owner);
        realm.setRaces(address(races));
        token.transfer(address(faucet), 100_000_000 ether);
        token.approve(address(realm), type(uint256).max);
        realm.fundLibrary(1_000_000 ether);
        address[4] memory ps = [ana, bob, cy, dee];
        for (uint256 i = 0; i < 4; i++) {
            token.transfer(ps[i], 100_000 ether);
        }
        vm.stopPrank();
        for (uint256 i = 0; i < 4; i++) {
            vm.startPrank(ps[i]);
            token.approve(address(realm), type(uint256).max);
            token.approve(address(races), type(uint256).max);
            vm.stopPrank();
        }
    }

    // ---------- helpers ----------

    function join(address who, uint8 house) internal {
        vm.prank(who);
        realm.join(house);
    }

    function enter(address who, uint8 hall) internal returns (uint64 id) {
        vm.prank(who);
        id = realm.enter(hall);
    }

    function seedOf(uint64 id) internal view returns (uint32 s) {
        bool ok;
        (ok, s) = realm.hallSeed(id);
        require(ok, "no seed");
    }

    /// Enter a judged hall and play it perfectly.
    function winJudged(address who, uint8 hall) internal returns (uint64 id) {
        id = enter(who, hall);
        bytes memory play = HallsRef.perfect(hall, seedOf(id));
        vm.prank(who);
        realm.finish(id, false, 0, play);
    }

    function nextBlock(bytes32 h) internal {
        // vm.getBlockNumber, not block.number: via-IR may treat block.number as fixed within the test's call.
        uint256 n = vm.getBlockNumber() + 1;
        vm.roll(n);
        vm.setBlockhash(n - 1, h);
    }

    function mostFace(uint8[5] memory d) internal pure returns (uint8 face, uint8 have) {
        for (uint8 f = 1; f <= 6; f++) {
            uint8 n;
            for (uint256 i = 0; i < 5; i++) {
                if (d[i] == f) n++;
            }
            if (n > have) (face, have) = (f, n);
        }
    }

    /// Stake, then (next block, with hash `h`) bid `more` above the face you hold most of.
    function wager(address who, uint256 amount, uint8 more, bytes32 h) internal returns (uint64 id, bool won) {
        vm.prank(who);
        id = realm.stake(amount);
        (uint8 face, uint8 have) = mostFace(realm.getLibrary(id).mine);
        nextBlock(h);
        vm.prank(who);
        won = realm.bid(id, have + more, face);
    }

    /// Everything the Realm owes, which its balance must always cover exactly.
    function realmOwed(uint64[] memory openLib) internal view returns (uint256 owed) {
        owed = realm.pot() + realm.libraryBank();
        for (uint256 i = 0; i < openLib.length; i++) {
            Realm.LibraryView memory l = realm.getLibrary(openLib[i]);
            if (l.open) owed += l.wager;
        }
        uint32 s = realm.season();
        for (uint32 x = realm.seasonsClosed() + 1; x < s; x++) {
            (,, uint256 p,, uint256 claimed) = realm.seasons(x);
            owed += p - claimed;
        }
    }
}
