// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IMLDSAVerifier} from "./vendor/fireblocks-mldsa/IMLDSAVerifier.sol";

/// @title ArksealAuth: the one message format every Arkseal key signs
/// @notice ML-DSA-44 over seven static ABI words (224 bytes):
///         tag, operation, chainId, contract, nonce, deadline, keccak256(abi.encode(parameters)).
///         The operation code and the contract address keep vault, factory and seal signatures apart.
///         TypeScript mirror: core/src/auth.ts. Parity is tested in test/ArksealVault.t.sol.
library ArksealAuth {
    bytes32 internal constant TAG = "Arkseal.v1";

    uint256 internal constant WITHDRAW = 1;
    uint256 internal constant SET_BACKUP = 2;
    uint256 internal constant ROTATE_KEY = 3;
    uint256 internal constant CANCEL_RECOVERY = 4;
    /// Signed by the backup key.
    uint256 internal constant START_RECOVERY = 5;
    /// Signed by a key that is being added, to prove that its holder really has it.
    uint256 internal constant ACCEPT_BACKUP = 6;
    uint256 internal constant ACCEPT_KEY = 7;
    uint256 internal constant CREATE_VAULT = 16;
    uint256 internal constant SEAL = 32;

    function message(uint256 op, address target, uint256 nonce, uint256 deadline, bytes32 paramsHash)
        internal
        view
        returns (bytes memory)
    {
        return abi.encode(TAG, op, block.chainid, target, nonce, deadline, paramsHash);
    }

    /// A revert inside the verifier counts as "not accepted".
    function check(IMLDSAVerifier verifier, address blob, bytes memory m, bytes calldata sig)
        internal
        view
        returns (bool)
    {
        try verifier.verify(blob, m, sig) returns (bool ok) {
            return ok;
        } catch {
            return false;
        }
    }
}
