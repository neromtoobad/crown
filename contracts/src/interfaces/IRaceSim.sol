// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice The integer race simulator (written separately, mirrored in the browser). `pure`, so it is called with
///         STATICCALL and can never change state or call back into the game.
interface IRaceSim {
    function run(uint32 seed, uint8 laps, uint32[] calldata whipTicks, uint8[] calldata whipHouses)
        external
        pure
        returns (uint8[8] memory order, uint32[8] memory finishMs, uint32 ticks);
}
