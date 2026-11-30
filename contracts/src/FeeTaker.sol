// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ICrown} from "./interfaces/ICrown.sol";

/// @notice The money rule, in one place: every fee splits 85% to the relevant pot or prize pool, 10% to the treasury
///         and 5% burned. The pot takes the rounding remainder, so the three parts always add up to the fee exactly.
abstract contract FeeTaker {
    using SafeERC20 for ICrown;

    uint8 internal constant FEE_ENTRY = 0; // a hall's entry
    uint8 internal constant FEE_TOLL = 1; // the Gate's toll
    uint8 internal constant FEE_TAKEOUT = 2; // a race's takeout
    uint8 internal constant FEE_EDGE = 3; // the Library's edge
    uint8 internal constant FEE_WHIP = 4; // a whip at the Hippodrome

    uint256 public constant TREASURY_PCT = 10;
    uint256 public constant BURN_PCT = 5;

    ICrown public immutable token;

    /// `kind`: 0 entry, 1 toll, 2 race takeout, 3 Library edge, 4 whip.
    event Fee(uint8 indexed kind, uint256 pot, uint256 treasury, uint256 burned);

    constructor(ICrown token_) {
        token = token_;
    }

    function _treasury() internal view virtual returns (address);

    /// Split a fee already held by this contract. Returns the 85% (plus rounding) the caller must credit to a pot.
    function _takeFee(uint256 amount, uint8 kind) internal returns (uint256 toPot) {
        uint256 t = (amount * TREASURY_PCT) / 100;
        uint256 b = (amount * BURN_PCT) / 100;
        toPot = amount - t - b;
        if (t > 0) token.safeTransfer(_treasury(), t);
        if (b > 0) token.burn(b);
        emit Fee(kind, toPot, t, b);
    }
}
