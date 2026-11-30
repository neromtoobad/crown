// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IRaceSim} from "../interfaces/IRaceSim.sol";

/// @notice A simple deterministic stand-in for the integer race simulator (tests, and a testnet deploy before the
///         real sim is ready). Each team's time is a hash of the seed and the house, less 300 ms a lap for every
///         whip it took; teams finish in order of time (ties: the lower house).
contract MockRaceSim is IRaceSim {
    function run(uint32 seed, uint8 laps, uint32[] calldata whipTicks, uint8[] calldata whipHouses)
        external
        pure
        returns (uint8[8] memory order, uint32[8] memory finishMs, uint32 ticks)
    {
        require(whipTicks.length == whipHouses.length, "whips");
        for (uint8 h = 0; h < 8; h++) {
            uint32 t = uint32(laps) * 15_000 + uint32(uint256(keccak256(abi.encodePacked(seed, h))) % 4_000);
            for (uint256 i = 0; i < whipHouses.length; i++) {
                if (whipHouses[i] == h) t = t > 300 * uint32(laps) + 1 ? t - 300 * uint32(laps) : 1;
            }
            finishMs[h] = t;
            order[h] = h;
        }
        for (uint256 i = 1; i < 8; i++) {
            uint8 x = order[i];
            uint256 j = i;
            while (j > 0 && finishMs[order[j - 1]] > finishMs[x]) {
                order[j] = order[j - 1];
                j--;
            }
            order[j] = x;
        }
        ticks = finishMs[order[7]] / 100 + 1;
    }
}
