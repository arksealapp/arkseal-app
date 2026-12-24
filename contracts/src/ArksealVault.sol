// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ArksealAuth as Auth} from "./ArksealAuth.sol";
import {IMLDSAVerifier} from "./vendor/fireblocks-mldsa/IMLDSAVerifier.sol";

interface IKeyRegistry {
    function blobOf(bytes32 fingerprint) external view returns (address);
}

interface IVaultIndex {
    function recordKey(bytes32 fingerprint) external;
}

/// @title ArksealVault: holds ETH and ERC-20 tokens under an ML-DSA-44 key (EXPERIMENTAL, UNAUDITED)
/// @notice No wallet owns this vault. Every action needs an ML-DSA signature, and any wallet may submit it and pay
///         the gas, so a stolen or broken ECDSA key gives no access. There is no admin, pause, fee or upgrade.
///         A backup key may take over after a waiting period; the main key can cancel until it is finished.
///         If the main key is lost and no backup was set, the contents are locked forever.
/// @dev ERC-20 tokens arrive by plain transfer, so only ETH can be capped. NFTs are not supported.
contract ArksealVault {
    uint256 public constant MIN_DELAY = 2 days;
    uint256 public constant MAX_DELAY = 90 days;

    IMLDSAVerifier public immutable verifier;
    IKeyRegistry public immutable registry;
    IVaultIndex public immutable index;
    uint256 public immutable ethCap;

    /// keccak256 of the ML-DSA public key in control.
    bytes32 public key;
    /// Used by every operation of the main key.
    uint256 public nonce;

    bytes32 public backupKey;
    uint256 public backupDelay;
    /// Used only by the backup key, so it cannot disturb signatures of the main key.
    uint256 public recoveryNonce;
    /// Zero when no recovery is running.
    uint256 public recoveryReadyAt;

    event Deposited(address indexed from, uint256 amount);
    event Withdrawn(address indexed asset, address indexed to, uint256 amount, uint256 nonce);
    event BackupSet(bytes32 indexed backupKey, uint256 delay);
    event KeyChanged(bytes32 indexed oldKey, bytes32 indexed newKey, bool recovered);
    event RecoveryStarted(bytes32 indexed backupKey, uint256 readyAt);
    event RecoveryCancelled();

    error OverEthCap();
    error Expired();
    error BadSignature();
    error BadRecipient();
    error ZeroAmount();
    error TransferFailed();
    error UnknownKey();
    error SameKey();
    error BadDelay();
    error NoBackup();
    error RecoveryRunning();
    error NoRecovery();
    error TooEarly();

    constructor(IMLDSAVerifier verifier_, IKeyRegistry registry_, IVaultIndex index_, uint256 ethCap_, bytes32 key_) {
        verifier = verifier_;
        registry = registry_;
        index = index_;
        ethCap = ethCap_;
        key = key_;
    }

    receive() external payable {
        if (address(this).balance > ethCap) revert OverEthCap();
        emit Deposited(msg.sender, msg.value);
    }

    /// @param asset address(0) for ETH, otherwise an ERC-20 token
    function withdraw(address asset, address to, uint256 amount, uint256 deadline, bytes calldata sig) external {
        if (to == address(0) || to == address(this)) revert BadRecipient();
        if (amount == 0) revert ZeroAmount();
        uint256 used = _useMainKey(Auth.WITHDRAW, deadline, keccak256(abi.encode(asset, to, amount)), sig);
        emit Withdrawn(asset, to, amount, used);
        if (asset == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            if (asset.code.length == 0) revert TransferFailed();
            // 0xa9059cbb = transfer(address,uint256); tokens that return nothing are accepted
            (bool ok, bytes memory ret) = asset.call(abi.encodeWithSelector(0xa9059cbb, to, amount));
            if (!ok || (ret.length != 0 && (ret.length < 32 || abi.decode(ret, (uint256)) != 1))) revert TransferFailed();
        }
    }

    /// @notice Sets or replaces the backup key, and stops a running recovery. Zero key and zero delay remove it.
    /// @param backupSig the backup key's own signature (ACCEPT_BACKUP) over the same values; ignored when removing
    function setBackup(bytes32 newBackup, uint256 delay, uint256 deadline, bytes calldata sig, bytes calldata backupSig)
        external
    {
        bytes32 params = keccak256(abi.encode(newBackup, delay));
        if (newBackup == 0) {
            if (delay != 0) revert BadDelay();
        } else {
            if (delay < MIN_DELAY || delay > MAX_DELAY) revert BadDelay();
            if (newBackup == key) revert SameKey();
            _check(newBackup, Auth.ACCEPT_BACKUP, nonce, deadline, params, backupSig);
        }
        _useMainKey(Auth.SET_BACKUP, deadline, params, sig);
        _stopRecovery();
        backupKey = newBackup;
        backupDelay = delay;
        emit BackupSet(newBackup, delay);
    }

    /// @notice Hands the vault to a new main key at once, and stops a running recovery. The backup key stays.
    /// @param newSig the new key's own signature (ACCEPT_KEY) over the same values
    function rotateKey(bytes32 newKey, uint256 deadline, bytes calldata sig, bytes calldata newSig) external {
        bytes32 oldKey = key;
        if (newKey == oldKey || newKey == backupKey) revert SameKey();
        bytes32 params = keccak256(abi.encode(newKey));
        _check(newKey, Auth.ACCEPT_KEY, nonce, deadline, params, newSig);
        _useMainKey(Auth.ROTATE_KEY, deadline, params, sig);
        _stopRecovery();
        _changeKey(oldKey, newKey, false);
    }

    /// @notice The backup key asks to take over. It becomes the main key after backupDelay, through finishRecovery.
    function startRecovery(uint256 deadline, bytes calldata sig) external {
        bytes32 b = backupKey;
        if (b == 0) revert NoBackup();
        if (recoveryReadyAt != 0) revert RecoveryRunning();
        _check(b, Auth.START_RECOVERY, recoveryNonce, deadline, keccak256(abi.encode(b)), sig);
        ++recoveryNonce;
        uint256 at = block.timestamp + backupDelay;
        recoveryReadyAt = at;
        emit RecoveryStarted(b, at);
    }

    function cancelRecovery(uint256 deadline, bytes calldata sig) external {
        if (recoveryReadyAt == 0) revert NoRecovery();
        // Bound to this recovery attempt, not to a later one.
        _useMainKey(Auth.CANCEL_RECOVERY, deadline, keccak256(abi.encode(recoveryNonce)), sig);
        _stopRecovery();
    }

    /// @notice Anyone may finish a recovery whose waiting period is over.
    function finishRecovery() external {
        uint256 at = recoveryReadyAt;
        if (at == 0) revert NoRecovery();
        if (block.timestamp < at) revert TooEarly();
        bytes32 b = backupKey;
        recoveryReadyAt = 0;
        backupKey = 0;
        backupDelay = 0;
        emit BackupSet(0, 0);
        _changeKey(key, b, true);
    }

    function _changeKey(bytes32 oldKey, bytes32 newKey, bool recovered) private {
        key = newKey;
        emit KeyChanged(oldKey, newKey, recovered);
        index.recordKey(newKey);
    }

    function _stopRecovery() private {
        if (recoveryReadyAt != 0) {
            recoveryReadyAt = 0;
            emit RecoveryCancelled();
        }
    }

    function _useMainKey(uint256 op, uint256 deadline, bytes32 params, bytes calldata sig) private returns (uint256 used) {
        used = nonce;
        _check(key, op, used, deadline, params, sig);
        nonce = used + 1;
    }

    function _check(bytes32 fp, uint256 op, uint256 n, uint256 deadline, bytes32 params, bytes calldata sig) private view {
        if (block.timestamp > deadline) revert Expired();
        address blob = registry.blobOf(fp);
        if (blob == address(0)) revert UnknownKey();
        if (!Auth.check(verifier, blob, Auth.message(op, address(this), n, deadline, params), sig)) revert BadSignature();
    }
}
