// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice What the Hippodrome (Races) asks of the Realm.
interface IRealm {
    function treasury() external view returns (address);
    function season() external view returns (uint32);
    /// Pull `amount` CROWN from the caller into the current season's pot (anyone may add to it).
    function addToPot(uint256 amount) external;
    /// Races only: the player has backed a team (for the Hippodrome seal).
    function markRaced(address player) external;
    /// Races only: a whip paid `amount`; it is favour for the player's house this season. Reverts if they joined none.
    function creditWhip(address player, uint256 amount) external;
}
