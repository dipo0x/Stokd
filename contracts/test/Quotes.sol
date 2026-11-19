// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

/// Signs fill and buy quotes the way Stokd's backend does, with a test key.
abstract contract Quotes is Test {
    uint256 internal constant QUOTE_KEY = 0xA11CE;

    bytes32 internal constant FILL_TYPEHASH =
        keccak256("Fill(uint256 squadId,uint256 minStockOut,uint256 poolId,uint256 boostMinOut,uint64 deadline)");
    bytes32 internal constant BUY_TYPEHASH =
        keccak256("Buy(uint256 grantId,address stock,uint256 amount,uint256 minOut,uint256 salt,uint64 deadline)");

    function _quoteSigner() internal pure returns (address) {
        return vm.addr(QUOTE_KEY);
    }

    /// Five minutes out, like the backend.
    function _dl() internal view returns (uint64) {
        return uint64(block.timestamp + 5 minutes);
    }

    /// Computed here rather than read from the contract, so it never uses up a vm.prank meant for the call under test.
    function _domain(address target) internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("Stokd"),
                keccak256("1"),
                block.chainid,
                target
            )
        );
    }

    function _signWith(uint256 key, address target, bytes32 structHash) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, keccak256(abi.encodePacked("\x19\x01", _domain(target), structHash)));
        return abi.encodePacked(r, s, v);
    }

    function _fillSig(address squad, uint256 squadId, uint256 minOut, uint256 poolId, uint256 boostMinOut)
        internal
        view
        returns (bytes memory)
    {
        return _signWith(QUOTE_KEY, squad, keccak256(abi.encode(FILL_TYPEHASH, squadId, minOut, poolId, boostMinOut, _dl())));
    }

    /// A fresh salt per call, like the backend's random one.
    uint256 internal saltCounter;

    function _salt() internal returns (uint256) {
        return ++saltCounter;
    }

    function _buySig(address allowance, uint256 grantId, address stock, uint256 amount, uint256 minOut, uint256 salt)
        internal
        view
        returns (bytes memory)
    {
        return _signWith(
            QUOTE_KEY, allowance, keccak256(abi.encode(BUY_TYPEHASH, grantId, stock, amount, minOut, salt, _dl()))
        );
    }
}
