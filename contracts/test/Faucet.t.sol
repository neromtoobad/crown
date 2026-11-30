// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./Base.t.sol";
import {CrownFaucet} from "../src/CrownFaucet.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract FaucetTest is Base {
    address newb = makeAddr("newb");
    address server = makeAddr("server");

    function test_claimOncePerDay() public {
        vm.prank(newb);
        faucet.claim();
        assertEq(token.balanceOf(newb), 1_000 ether);
        assertEq(faucet.nextClaimAt(newb), START + 1 days);
        vm.warp(START + 1 days - 1);
        vm.expectRevert(abi.encodeWithSelector(CrownFaucet.TooSoon.selector, START + 1 days));
        vm.prank(newb);
        faucet.claim();
        vm.warp(START + 1 days);
        assertEq(faucet.nextClaimAt(newb), 0);
        vm.prank(newb);
        faucet.claim();
        assertEq(token.balanceOf(newb), 2_000 ether);
    }

    function test_cooldownIsPerAddress() public {
        vm.prank(newb);
        faucet.claim();
        vm.prank(server);
        faucet.claim();
        assertEq(token.balanceOf(server), 1_000 ether);
    }

    function test_ownerDripsAnyAmount() public {
        vm.prank(owner);
        faucet.drip(newb, 50_000 ether);
        assertEq(token.balanceOf(newb), 50_000 ether);
    }

    function test_dripperDripsUpToMax() public {
        vm.prank(owner);
        faucet.setDripper(server);
        vm.prank(server);
        faucet.drip(newb, 10_000 ether);
        assertEq(token.balanceOf(newb), 10_000 ether);
        vm.expectRevert(CrownFaucet.OverMaxDrip.selector);
        vm.prank(server);
        faucet.drip(newb, 10_001 ether);
    }

    function test_strangersCantDrip() public {
        vm.expectRevert(CrownFaucet.NotDripper.selector);
        vm.prank(newb);
        faucet.drip(newb, 1 ether);
    }

    function test_replacingTheDripperRevokesTheOld() public {
        vm.startPrank(owner);
        faucet.setDripper(server);
        faucet.setDripper(newb);
        vm.stopPrank();
        vm.expectRevert(CrownFaucet.NotDripper.selector);
        vm.prank(server);
        faucet.drip(server, 1 ether);
        vm.prank(newb);
        faucet.drip(newb, 1 ether);
    }

    function test_onlyOwnerSetsDripperAndAmounts() public {
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, server));
        vm.prank(server);
        faucet.setDripper(server);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, server));
        vm.prank(server);
        faucet.setAmounts(1, 1, 1);
        vm.prank(owner);
        faucet.setAmounts(5 ether, 1 hours, 7 ether);
        vm.prank(newb);
        faucet.claim();
        assertEq(token.balanceOf(newb), 5 ether);
        vm.warp(START + 1 hours);
        vm.prank(newb);
        faucet.claim();
        assertEq(token.balanceOf(newb), 10 ether);
        assertEq(faucet.maxDrip(), 7 ether);
    }

    function test_ownershipNeedsAcceptance() public {
        vm.prank(owner);
        faucet.transferOwnership(server);
        assertEq(faucet.owner(), owner);
        vm.prank(server);
        faucet.acceptOwnership();
        assertEq(faucet.owner(), server);
    }
}
