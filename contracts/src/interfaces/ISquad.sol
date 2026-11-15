// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface ISquad {
    /// Stock tokens delivered to `member` from a filled squad. Boost uses it to tell who still holds.
    function sharesOf(uint256 squadId, address member) external view returns (uint256);
}
