// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IBoost {
    /// Called by Squad when a squad fills. Buys bonus stock with the pool's USDC and locks it per member.
    function claimFor(
        uint256 poolId,
        uint256 squadId,
        address stock,
        address[] calldata members,
        uint256 seatAmount,
        bytes calldata swapData,
        uint256 minOut
    ) external;
}
