// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {Offering} from "../../src/Offering.sol";

/// @notice Audit C3 test helper usable from any contract (Test or handler): lockSeed, roll past
///         seedBlock, plant a block hash there, then revealSeed. Returns the seed settle must use.
library SeedLock {
    Vm private constant VM = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    function lockAndReveal(Offering o) internal returns (bytes32) {
        o.lockSeed();
        uint256 b = o.seedBlock();
        return _reveal(o, b, keccak256(abi.encode("seed", address(o), b)));
    }

    /// @dev Plants `blockHash` as blockhash(seedBlock), e.g. a fixture seed the allocation was built from.
    function lockAndReveal(Offering o, bytes32 blockHash) internal returns (bytes32) {
        o.lockSeed();
        return _reveal(o, o.seedBlock(), blockHash);
    }

    function _reveal(Offering o, uint256 b, bytes32 blockHash) private returns (bytes32) {
        VM.roll(b + 1);
        VM.setBlockhash(b, blockHash);
        return o.revealSeed();
    }
}
