// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ArksealAuth as Auth} from "./ArksealAuth.sol";
import {ArksealVault, IKeyRegistry, IVaultIndex} from "./ArksealVault.sol";
import {KeyRegistry} from "./KeyRegistry.sol";
import {IMLDSAVerifier} from "./vendor/fireblocks-mldsa/IMLDSAVerifier.sol";

/// @title ArksealVaultFactory: creates vaults and lists them by key (EXPERIMENTAL, UNAUDITED)
/// @notice Runs only on a local chain (31337) or on Robinhood Chain (4663). On 4663 the verifier and registry are
///         pinned by address and code hash, and the ETH cap per vault cannot exceed MAINNET_MAX_ETH_CAP.
contract ArksealVaultFactory is IVaultIndex {
    uint256 public constant MAINNET_MAX_ETH_CAP = 0.01 ether;
    address internal constant MAINNET_VERIFIER = 0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7;
    bytes32 internal constant MAINNET_VERIFIER_CODEHASH = 0xef0f1e3bc1bc2007290bace64f125dc9e0501c460bfc461ff27dfd84f24b204e;
    address internal constant MAINNET_REGISTRY = 0x6985bF95a702CDc20e4D0C56cafA55d6B907D557;
    bytes32 internal constant MAINNET_REGISTRY_CODEHASH = 0x187edbf49548ee4967484a6c2cf44642f3b2d9b1d0a761c0cb34f5d2f02eab50;

    IMLDSAVerifier public immutable verifier;
    KeyRegistry public immutable registry;
    uint256 public immutable ethCap;

    mapping(address => bool) public isVault;
    mapping(bytes32 => address[]) private _vaultsOf;

    event VaultCreated(bytes32 indexed key, address indexed vault, uint256 index);

    error UnsupportedChain();
    error BadDependency();
    error CapTooHigh();
    error Expired();
    error BadSignature();
    error NotVault();

    constructor(IMLDSAVerifier verifier_, KeyRegistry registry_, uint256 ethCap_) {
        if (block.chainid == 4663) {
            if (
                address(verifier_) != MAINNET_VERIFIER || address(verifier_).codehash != MAINNET_VERIFIER_CODEHASH
                    || address(registry_) != MAINNET_REGISTRY || address(registry_).codehash != MAINNET_REGISTRY_CODEHASH
            ) revert BadDependency();
            if (ethCap_ > MAINNET_MAX_ETH_CAP) revert CapTooHigh();
        } else if (block.chainid != 31337) {
            revert UnsupportedChain();
        }
        if (ethCap_ == 0 || address(verifier_).code.length == 0 || address(registry_).code.length == 0) revert BadDependency();
        verifier = verifier_;
        registry = registry_;
        ethCap = ethCap_;
    }

    /// @param pk 1,312-byte ML-DSA-44 public key; registered here when it is new
    /// @param sig its signature (CREATE_VAULT) with nonce = vaultCount(keccak256(pk))
    function createVault(bytes calldata pk, uint256 deadline, bytes calldata sig) external returns (ArksealVault vault) {
        if (block.timestamp > deadline) revert Expired();
        address blob = registry.register(pk);
        bytes32 fp = keccak256(pk);
        uint256 n = _vaultsOf[fp].length;
        bytes memory m = Auth.message(Auth.CREATE_VAULT, address(this), n, deadline, keccak256(abi.encode(fp)));
        if (!Auth.check(verifier, blob, m, sig)) revert BadSignature();
        vault = new ArksealVault{salt: keccak256(abi.encode(fp, n))}(
            verifier, IKeyRegistry(address(registry)), this, ethCap, fp
        );
        isVault[address(vault)] = true;
        _vaultsOf[fp].push(address(vault));
        emit VaultCreated(fp, address(vault), n);
    }

    /// @notice Called by a vault when its key changes, so the new key finds it. The list only grows:
    ///         always read key() on the vault to see who controls it now.
    function recordKey(bytes32 fp) external {
        if (!isVault[msg.sender]) revert NotVault();
        _vaultsOf[fp].push(msg.sender);
    }

    function vaultsOf(bytes32 fp) external view returns (address[] memory) {
        return _vaultsOf[fp];
    }

    function vaultCount(bytes32 fp) external view returns (uint256) {
        return _vaultsOf[fp].length;
    }
}
