// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice What the game needs of $CROWN: an ERC-20 that can burn its holder's own balance.
interface ICrown is IERC20 {
    function burn(uint256 value) external;
}
