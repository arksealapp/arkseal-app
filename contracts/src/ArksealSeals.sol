// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ArksealAuth as Auth} from "./ArksealAuth.sol";
import {IKeyRegistry} from "./ArksealVault.sol";
import {IMLDSAVerifier} from "./vendor/fireblocks-mldsa/IMLDSAVerifier.sol";

/// @title ArksealSeals: dated, ML-DSA-signed document fingerprints (EXPERIMENTAL, UNAUDITED)
/// @notice A seal shows that the holder of a key signed this fingerprint no later than the recorded time. It does not
///         show who that holder is, who wrote the document, or that its content is true. Seals are permanent.
contract ArksealSeals {
    IMLDSAVerifier public immutable verifier;
    IKeyRegistry public immutable registry;

    /// key fingerprint => document SHA-256 => block time, zero when not sealed
    mapping(bytes32 => mapping(bytes32 => uint256)) public sealedAt;

    event Sealed(bytes32 indexed documentHash, bytes32 indexed key, uint256 time);

    error BadDependency();
    error UnknownKey();
    error AlreadySealed();
    error BadSignature();

    constructor(IMLDSAVerifier verifier_, IKeyRegistry registry_) {
        if (address(verifier_).code.length == 0 || address(registry_).code.length == 0) revert BadDependency();
        verifier = verifier_;
        registry = registry_;
    }

    /// @param key fingerprint of a key that is already in the registry
    /// @param sig its signature (SEAL) with nonce 0 and deadline 0; anyone may submit it
    function seal(bytes32 key, bytes32 documentHash, bytes calldata sig) external {
        if (sealedAt[key][documentHash] != 0) revert AlreadySealed();
        address blob = registry.blobOf(key);
        if (blob == address(0)) revert UnknownKey();
        bytes memory m = Auth.message(Auth.SEAL, address(this), 0, 0, keccak256(abi.encode(documentHash)));
        if (!Auth.check(verifier, blob, m, sig)) revert BadSignature();
        sealedAt[key][documentHash] = block.timestamp;
        emit Sealed(documentHash, key, block.timestamp);
    }
}
