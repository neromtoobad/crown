// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {CrownToken} from "../src/CrownToken.sol";

contract TokenTest is Test {
    CrownToken token;
    address holder = makeAddr("holder");

    function setUp() public {
        token = new CrownToken(holder);
    }

    function test_supplyMintedOnceToHolder() public view {
        assertEq(token.totalSupply(), 1_000_000_000 ether);
        assertEq(token.balanceOf(holder), 1_000_000_000 ether);
        assertEq(token.name(), "Crown");
        assertEq(token.symbol(), "CROWN");
        assertEq(token.decimals(), 18);
    }

    function test_noMintAndNoOwner() public {
        // No mint(address,uint256), mint(uint256) or owner() exists: the calls fall through and revert.
        (bool ok,) = address(token).call(abi.encodeWithSignature("mint(address,uint256)", holder, 1));
        assertFalse(ok);
        (ok,) = address(token).call(abi.encodeWithSignature("mint(uint256)", 1));
        assertFalse(ok);
        (ok,) = address(token).call(abi.encodeWithSignature("owner()"));
        assertFalse(ok);
    }

    function test_burnLowersSupply() public {
        vm.prank(holder);
        token.burn(5 ether);
        assertEq(token.totalSupply(), 1_000_000_000 ether - 5 ether);
    }
}
