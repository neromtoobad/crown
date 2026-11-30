// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./Base.t.sol";
import {FeeTaker} from "../src/FeeTaker.sol";
import {ICrown} from "../src/interfaces/ICrown.sol";
import {CrownToken} from "../src/CrownToken.sol";

contract FeeHarness is FeeTaker {
    address t;

    constructor(ICrown token_, address t_) FeeTaker(token_) {
        t = t_;
    }

    function _treasury() internal view override returns (address) {
        return t;
    }

    function take(uint256 amount) external returns (uint256) {
        return _takeFee(amount, 0);
    }
}

contract FeesTest is Base {
    event Fee(uint8 indexed kind, uint256 pot, uint256 treasury, uint256 burned);

    function testFuzz_splitAddsUpExactly(uint256 amount) public {
        amount = bound(amount, 0, 1_000_000 ether);
        CrownToken tk = new CrownToken(address(this));
        FeeHarness h = new FeeHarness(ICrown(address(tk)), treasury);
        tk.transfer(address(h), amount);
        uint256 supply = tk.totalSupply();
        uint256 toPot = h.take(amount);
        uint256 t = tk.balanceOf(treasury);
        uint256 burned = supply - tk.totalSupply();
        assertEq(t, (amount * 10) / 100);
        assertEq(burned, (amount * 5) / 100);
        assertEq(toPot + t + burned, amount, "85/10/5 adds up to the fee");
        assertEq(tk.balanceOf(address(h)), toPot, "the pot's share stays");
    }

    function test_entrySplits85_10_5AndBurns() public {
        join(ana, 3);
        uint256 supply = token.totalSupply();
        uint256 pot = realm.pot();
        vm.expectEmit(true, false, false, true, address(realm));
        emit Fee(0, 17 ether, 2 ether, 1 ether);
        enter(ana, 3);
        assertEq(realm.pot() - pot, 17 ether);
        assertEq(token.balanceOf(treasury), 2 ether);
        assertEq(supply - token.totalSupply(), 1 ether, "5% burned: supply goes down");
    }

    function test_gateTollSplits() public {
        uint256 supply = token.totalSupply();
        vm.prank(ana);
        realm.seal(0);
        assertEq(realm.pot(), 8.5 ether);
        assertEq(token.balanceOf(treasury), 1 ether);
        assertEq(supply - token.totalSupply(), 0.5 ether);
    }

    function test_treasuryChangeRoutesNewFees() public {
        address t2 = makeAddr("t2");
        vm.prank(owner);
        realm.setTreasury(t2);
        join(ana, 0);
        enter(ana, 1);
        assertEq(token.balanceOf(t2), 2 ether);
        assertEq(token.balanceOf(treasury), 0);
    }
}
