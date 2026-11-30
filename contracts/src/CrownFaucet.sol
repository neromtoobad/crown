// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title The test $CROWN faucet (testnet only)
/// @notice Holds CROWN. Anyone may `claim` once a day. The sign-in server's hot key (the `dripper`) may `drip` up to
///         `maxDrip` a call to a new player; the owner key can stay cold and only sets the amounts and the dripper.
contract CrownFaucet is Ownable2Step {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    uint256 public claimAmount = 1_000 ether;
    uint256 public cooldown = 24 hours;
    /// The most one `drip` by the dripper may send (the owner is not limited).
    uint256 public maxDrip = 10_000 ether;
    address public dripper;
    mapping(address => uint256) public lastClaim;

    event Claimed(address indexed to, uint256 amount);
    event Dripped(address indexed to, uint256 amount, address indexed by);
    event AmountsSet(uint256 claimAmount, uint256 cooldown, uint256 maxDrip);
    event DripperSet(address indexed dripper);

    error TooSoon(uint256 nextAt);
    error NotDripper();
    error OverMaxDrip();

    constructor(IERC20 token_, address owner_) Ownable(owner_) {
        token = token_;
    }

    /// Take `claimAmount` CROWN, at most once per `cooldown` per address.
    function claim() external {
        uint256 last = lastClaim[msg.sender];
        if (last != 0 && block.timestamp < last + cooldown) revert TooSoon(last + cooldown);
        lastClaim[msg.sender] = block.timestamp;
        token.safeTransfer(msg.sender, claimAmount);
        emit Claimed(msg.sender, claimAmount);
    }

    /// When `who` may claim next (0: now).
    function nextClaimAt(address who) external view returns (uint256) {
        uint256 last = lastClaim[who];
        if (last == 0 || block.timestamp >= last + cooldown) return 0;
        return last + cooldown;
    }

    /// Send CROWN to a player (the sign-in server). The owner, or the dripper up to `maxDrip`.
    function drip(address to, uint256 amount) external {
        if (msg.sender != owner()) {
            if (msg.sender != dripper) revert NotDripper();
            if (amount > maxDrip) revert OverMaxDrip();
        }
        token.safeTransfer(to, amount);
        emit Dripped(to, amount, msg.sender);
    }

    function setDripper(address dripper_) external onlyOwner {
        dripper = dripper_;
        emit DripperSet(dripper_);
    }

    function setAmounts(uint256 claimAmount_, uint256 cooldown_, uint256 maxDrip_) external onlyOwner {
        claimAmount = claimAmount_;
        cooldown = cooldown_;
        maxDrip = maxDrip_;
        emit AmountsSet(claimAmount_, cooldown_, maxDrip_);
    }
}
