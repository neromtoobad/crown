// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {RaceSim} from "./RaceSim.sol";

/// @title RaceSimulator
/// @notice A thin wrapper so anyone (the browser, a test, a block explorer) can run a race through `eth_call`.
contract RaceSimulator {
    /// @notice See `RaceSim.run`.
    function run(uint32 seed, uint8 laps, uint32[] calldata whipTicks, uint8[] calldata whipHouses)
        external
        pure
        returns (uint8[8] memory order, uint32[8] memory finishMs, uint32 ticks)
    {
        return RaceSim.run(seed, laps, whipTicks, whipHouses);
    }

    /// @notice See `RaceSim.startLanes`.
    function startLanes(uint32 seed) external pure returns (uint8[8] memory) {
        return RaceSim.startLanes(seed);
    }
}
