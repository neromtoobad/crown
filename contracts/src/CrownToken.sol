// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";

/// @title $CROWN
/// @notice The one token of Crown. 1,000,000,000 minted once, at deploy, to `holder`. There is no mint function and
///         no owner: supply can only go down (every fee burns 5%).
contract CrownToken is ERC20, ERC20Burnable {
    uint256 public constant SUPPLY = 1_000_000_000 ether;

    constructor(address holder) ERC20("Crown", "CROWN") {
        _mint(holder, SUPPLY);
    }
}
