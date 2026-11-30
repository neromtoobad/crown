// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base, HallsRef} from "./Base.t.sol";
import {Realm} from "../src/Realm.sol";
import {Races} from "../src/Races.sol";
import {ICrown} from "../src/interfaces/ICrown.sol";
import {IRaceSim} from "../src/interfaces/IRaceSim.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// A token that calls back into a target on every transfer (as an ERC-777 hook would).
contract HookToken is ERC20, ERC20Burnable {
    address public target;
    bytes public data;

    constructor() ERC20("Hook", "HOOK") {
        _mint(msg.sender, 1e30);
    }

    function arm(address t, bytes calldata d) external {
        (target, data) = (t, d);
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        address t = target;
        if (t != address(0)) {
            target = address(0); // once
            (bool ok, bytes memory ret) = t.call(data);
            if (!ok) {
                assembly {
                    revert(add(ret, 32), mload(ret))
                }
            }
        }
    }
}

/// A "simulator" that tries to change state: called with STATICCALL, so it can't.
contract EvilSim {
    Races public races;

    function setRaces(Races r) external {
        races = r;
    }

    function run(uint32, uint8, uint32[] calldata, uint8[] calldata)
        external
        returns (uint8[8] memory order, uint32[8] memory, uint32)
    {
        races.callRace();
        order[0] = 0;
    }
}

contract RevertingSim {
    function run(uint32, uint8, uint32[] calldata, uint8[] calldata)
        external
        pure
        returns (uint8[8] memory, uint32[8] memory, uint32)
    {
        revert("broken");
    }
}

contract BurnerSim {
    function run(uint32 seed, uint8, uint32[] calldata, uint8[] calldata)
        external
        pure
        returns (uint8[8] memory o, uint32[8] memory, uint32)
    {
        uint256 x = seed;
        while (true) {
            x = uint256(keccak256(abi.encode(x)));
        }
        o[0] = uint8(x);
    }
}

contract SecurityTest is Base {
    function test_ownerCannotTouchEscrow() public {
        // Fill every kind of escrow: the pot, the bank, an open Library stake, race bets, a crowned season.
        join(ana, 1);
        join(bob, 2);
        enter(ana, 3);
        enter(bob, 4);
        vm.prank(cy);
        uint64 lib = realm.stake(100 ether);
        uint32 n = races.callRace();
        for (uint8 h = 0; h < 8; h++) {
            vm.prank(dee);
            races.bet(n, h, 20 ether);
        }
        uint256 realmBal = token.balanceOf(address(realm));
        uint256 racesBal = token.balanceOf(address(races));
        uint256 ownerBal = token.balanceOf(owner);
        uint64[] memory open = new uint64[](1);
        open[0] = lib;
        assertEq(realmBal, realmOwed(open));

        // Everything the owner can do.
        vm.startPrank(owner);
        realm.setEntry(0, 1);
        realm.setPrices(1, 1, type(uint256).max);
        realm.setSeasonSecs(1);
        realm.setTreasury(owner);
        vm.expectRevert(Realm.RacesAlreadySet.selector);
        realm.setRaces(owner);
        races.setCosts(1, 1);
        races.setSim(IRaceSim(address(new RevertingSim())));
        vm.expectRevert(Realm.NotRaces.selector);
        realm.markRaced(owner);
        vm.expectRevert(Realm.NotRaces.selector);
        realm.creditWhip(owner, 1e30);
        // No withdraw, sweep or rescue function exists on either contract.
        bytes[4] memory tries = [
            abi.encodeWithSignature("withdraw(uint256)", 1),
            abi.encodeWithSignature("withdraw(address,uint256)", owner, 1),
            abi.encodeWithSignature("rescue(address,uint256)", owner, 1),
            abi.encodeWithSignature("sweep(address)", owner)
        ];
        for (uint256 i = 0; i < tries.length; i++) {
            (bool ok1,) = address(realm).call(tries[i]);
            (bool ok2,) = address(races).call(tries[i]);
            assertFalse(ok1 || ok2);
        }
        vm.stopPrank();
        assertEq(token.balanceOf(address(realm)), realmBal);
        assertEq(token.balanceOf(address(races)), racesBal);
        assertEq(token.balanceOf(owner), ownerBal);

        // And the players still settle in full: the race keeps the simulator it was called with.
        assertEq(races.getRace(n).sim, address(sim));
        vm.warp(START + 130);
        races.settle(n);
        assertFalse(races.getRace(n).voided);
        vm.prank(dee);
        assertEq(races.claimRace(n), (160 ether * 95) / 100);
        nextBlock(keccak256("e"));
        (uint8 face, uint8 have) = mostFace(realm.getLibrary(lib).mine);
        vm.prank(cy);
        realm.bid(lib, have + 1, face);
        vm.warp(START + SEASON);
        realm.endSeason();
        vm.prank(ana); // house 1 and house 2 tie at 20: house 1 is crowned, Ana alone: two entries + the takeout
        assertEq(realm.claimCrown(1), 34 ether + 6.8 ether);
    }

    function test_strangersCantUseOwnerFunctions() public {
        bytes memory err = abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, ana);
        vm.startPrank(ana);
        vm.expectRevert(err);
        realm.setEntry(0, 1);
        vm.expectRevert(err);
        realm.setPrices(1, 1, 1);
        vm.expectRevert(err);
        realm.setSeasonSecs(1);
        vm.expectRevert(err);
        realm.setTreasury(ana);
        vm.expectRevert(err);
        realm.setRaces(ana);
        vm.expectRevert(err);
        races.setSim(IRaceSim(ana));
        vm.expectRevert(err);
        races.setCosts(1, 1);
        vm.stopPrank();
    }

    function test_ownershipIsTwoStep() public {
        vm.prank(owner);
        realm.transferOwnership(ana);
        assertEq(realm.owner(), owner);
        assertEq(realm.pendingOwner(), ana);
        vm.prank(ana);
        realm.acceptOwnership();
        assertEq(realm.owner(), ana);
    }

    function test_newSimOnlyForNewRaces() public {
        uint32 n = races.callRace();
        MockRaceSim2 s2 = new MockRaceSim2();
        vm.prank(owner);
        races.setSim(IRaceSim(address(s2)));
        assertEq(races.getRace(n).sim, address(sim));
        vm.warp(START + 130);
        races.settle(n);
        uint32 m = races.callRace();
        assertEq(races.getRace(m).sim, address(s2));
    }

    function test_aBrokenSimVoidsTheRaceAndRefunds() public {
        RevertingSim bad = new RevertingSim();
        vm.prank(owner);
        races.setSim(IRaceSim(address(bad)));
        uint32 n = races.callRace();
        vm.prank(ana);
        races.bet(n, 0, 30 ether);
        vm.prank(ana);
        races.bet(n, 5, 12 ether);
        vm.prank(bob);
        races.bet(n, 2, 50 ether);
        vm.warp(START + 130);
        uint256 pot = realm.pot();
        races.settle(n);
        assertTrue(races.getRace(n).voided);
        assertEq(realm.pot(), pot, "no takeout on a void race");
        uint256 a = token.balanceOf(ana);
        vm.prank(ana);
        assertEq(races.claimRace(n), 42 ether);
        assertEq(token.balanceOf(ana) - a, 42 ether);
        vm.prank(bob);
        assertEq(races.claimRace(n), 50 ether);
        assertEq(token.balanceOf(address(races)), 0);
    }

    function test_starvingTheSimOfGasDoesNotVoid() public {
        BurnerSim burner = new BurnerSim();
        vm.prank(owner);
        races.setSim(IRaceSim(address(burner)));
        uint32 n = races.callRace();
        vm.prank(ana);
        races.bet(n, 0, 30 ether);
        vm.warp(START + 130);
        vm.expectRevert(Races.SimOutOfGas.selector);
        races.settle{gas: 3_000_000}(n);
        assertFalse(races.getRace(n).settled);
    }

    function test_simCantChangeState() public {
        EvilSim evil = new EvilSim();
        evil.setRaces(races);
        vm.prank(owner);
        races.setSim(IRaceSim(address(evil)));
        uint32 n = races.callRace();
        vm.prank(ana);
        races.bet(n, 0, 30 ether);
        vm.warp(START + 130);
        races.settle(n);
        // The state change failed under STATICCALL, so the race is void and refundable, and no race was called.
        assertTrue(races.getRace(n).voided);
        assertEq(races.raceCount(), 1);
    }

    function test_reentrancyIsBlocked() public {
        HookToken hk = new HookToken();
        Realm r2 = new Realm(ICrown(address(hk)), owner, treasury, SEASON);
        hk.approve(address(r2), type(uint256).max);
        r2.fundLibrary(1_000 ether);
        r2.join(0);
        // During enter's transferFrom the token calls back into the Realm.
        hk.arm(address(r2), abi.encodeCall(Realm.fundLibrary, (1 ether)));
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        r2.enter(1);
        hk.arm(address(0), ""); // the revert undid the hook's own disarm
        // A crown payout that tries to claim again.
        r2.enter(1);
        vm.warp(START + SEASON);
        r2.endSeason();
        hk.arm(address(r2), abi.encodeCall(Realm.claimCrown, (1)));
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        r2.claimCrown(1);
        hk.arm(address(0), "");
        r2.claimCrown(1);
        assertTrue(r2.crownClaimed(1, address(this)));
    }

    function test_racesReentrancyIsBlocked() public {
        HookToken hk = new HookToken();
        Realm r2 = new Realm(ICrown(address(hk)), owner, treasury, SEASON);
        Races q = new Races(ICrown(address(hk)), r2, IRaceSim(address(sim)), owner);
        vm.prank(owner);
        r2.setRaces(address(q));
        hk.approve(address(q), type(uint256).max);
        uint32 n = q.callRace();
        for (uint8 h = 0; h < 8; h++) {
            q.bet(n, h, 10 ether);
        }
        vm.warp(START + 130);
        q.settle(n);
        hk.arm(address(q), abi.encodeCall(Races.claimRace, (n)));
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        q.claimRace(n);
    }
}

contract MockRaceSim2 {
    function run(uint32, uint8, uint32[] calldata, uint8[] calldata)
        external
        pure
        returns (uint8[8] memory o, uint32[8] memory f, uint32 t)
    {
        for (uint8 i = 0; i < 8; i++) {
            o[i] = 7 - i;
            f[i] = 1000;
        }
        t = 10;
    }
}
