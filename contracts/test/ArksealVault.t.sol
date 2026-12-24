// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ArksealBase} from "./ArksealBase.sol";
import {ArksealAuth} from "../src/ArksealAuth.sol";
import {ArksealVault, IVaultIndex} from "../src/ArksealVault.sol";
import {TestToken} from "../dev/TestToken.sol";

contract Recorder is IVaultIndex {
    bytes32 public last;
    function recordKey(bytes32 fp) external { last = fp; }
}

contract Refuser {}

/// Returns false instead of reverting, like some old tokens.
contract FalseToken {
    function transfer(address, uint256) external pure returns (bool) { return false; }
}

/// Returns nothing, like USDT.
contract SilentToken {
    mapping(address => uint256) public got;
    function transfer(address to, uint256 a) external { got[to] += a; }
}

/// Tries to replay the same signature while receiving ETH.
contract Reenterer {
    ArksealVault private v;
    bytes private sig;
    uint256 public blocked;
    function arm(ArksealVault v_, bytes calldata s) external { v = v_; sig = s; }
    receive() external payable {
        try v.withdraw(address(0), address(this), 1 ether, 2_000_000_000, sig) {} catch { blocked++; }
    }
}

contract ArksealVaultTest is ArksealBase {
    ArksealVault internal v;
    Recorder internal index;

    function setUp() public override {
        super.setUp();
        registry.register(_f("pkA"));
        registry.register(_f("pkB"));
        registry.register(_f("pkC"));
        index = new Recorder();
        deployCodeTo("ArksealVault.sol:ArksealVault", abi.encode(verifier, registry, index, 10 ether, A), VAULT);
        v = ArksealVault(payable(VAULT));
        deployCodeTo("TestToken.sol:TestToken", TOKEN);
        vm.deal(address(this), 100 ether);
        (bool ok,) = VAULT.call{value: 3 ether}("");
        assertTrue(ok);
    }

    function _eth(string memory sig) private { v.withdraw(address(0), R, 1 ether, DEADLINE, _f(sig)); }
    function _backup() private { v.setBackup(B, 7 days, DEADLINE, _f("backup0"), _f("backup0Accept")); }

    function test_message_matches_typescript() public view {
        bytes memory m = ArksealAuth.message(ArksealAuth.WITHDRAW, VAULT, 0, DEADLINE, keccak256(abi.encode(address(0), R, 1 ether)));
        assertEq(m, _f("ethMessage"));
    }

    // ---- withdraw

    function test_anyone_can_submit_a_signed_eth_withdrawal() public {
        bytes memory sig = _f("eth0");
        vm.prank(address(0x5747));
        v.withdraw(address(0), R, 1 ether, DEADLINE, sig);
        assertEq(R.balance, 1 ether);
        assertEq(v.nonce(), 1);
    }

    function test_token_withdrawal() public {
        TestToken(TOKEN).mint(VAULT, 5 ether);
        v.withdraw(TOKEN, R, 5 ether, DEADLINE, _f("tok0"));
        assertEq(TestToken(TOKEN).balanceOf(R), 5 ether);
    }

    function test_token_that_returns_nothing_is_accepted() public {
        vm.etch(TOKEN, address(new SilentToken()).code);
        v.withdraw(TOKEN, R, 5 ether, DEADLINE, _f("tok0"));
        assertEq(SilentToken(TOKEN).got(R), 5 ether);
    }

    function test_failed_token_transfer_reverts_and_keeps_nonce() public {
        bytes memory sig = _f("tok0");
        vm.etch(TOKEN, address(new FalseToken()).code);
        vm.expectRevert(ArksealVault.TransferFailed.selector);
        v.withdraw(TOKEN, R, 5 ether, DEADLINE, sig);
        vm.etch(TOKEN, "");
        vm.expectRevert(ArksealVault.TransferFailed.selector);
        v.withdraw(TOKEN, R, 5 ether, DEADLINE, sig);
        assertEq(v.nonce(), 0);
    }

    function test_replay_is_refused() public {
        _eth("eth0");
        bytes memory sig = _f("eth0");
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.withdraw(address(0), R, 1 ether, DEADLINE, sig);
    }

    function test_reentrant_replay_is_refused() public {
        vm.etch(R, address(new Reenterer()).code);
        Reenterer(payable(R)).arm(v, _f("eth0"));
        _eth("eth0");
        assertEq(R.balance, 1 ether);
        assertEq(Reenterer(payable(R)).blocked(), 1);
    }

    function test_changed_parameters_are_refused() public {
        bytes memory sig = _f("eth0");
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.withdraw(address(0), R, 2 ether, DEADLINE, sig);
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.withdraw(address(0), address(0xBAD), 1 ether, DEADLINE, sig);
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.withdraw(TOKEN, R, 1 ether, DEADLINE, sig);
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.withdraw(address(0), R, 1 ether, DEADLINE + 1, sig);
    }

    function test_wrong_key_chain_vault_nonce_or_garbage_is_refused() public {
        string[5] memory names = ["eth0KeyB", "eth0Chain", "eth0Vault", "eth1", "ethMessage"];
        for (uint256 i; i < names.length; ++i) {
            bytes memory sig = _f(names[i]);
            vm.expectRevert(ArksealVault.BadSignature.selector);
            v.withdraw(address(0), R, 1 ether, DEADLINE, sig);
        }
    }

    function test_expired_signature_is_refused() public {
        bytes memory sig = _f("eth0");
        vm.warp(DEADLINE + 1);
        vm.expectRevert(ArksealVault.Expired.selector);
        v.withdraw(address(0), R, 1 ether, DEADLINE, sig);
    }

    function test_bad_recipient_amount_and_refusing_receiver() public {
        bytes memory sig = _f("eth0");
        vm.expectRevert(ArksealVault.BadRecipient.selector);
        v.withdraw(address(0), address(0), 1 ether, DEADLINE, sig);
        vm.expectRevert(ArksealVault.BadRecipient.selector);
        v.withdraw(address(0), VAULT, 1 ether, DEADLINE, sig);
        vm.expectRevert(ArksealVault.ZeroAmount.selector);
        v.withdraw(address(0), R, 0, DEADLINE, sig);
        vm.etch(R, address(new Refuser()).code);
        vm.expectRevert(ArksealVault.TransferFailed.selector);
        v.withdraw(address(0), R, 1 ether, DEADLINE, sig);
    }

    function test_eth_cap() public {
        (bool ok,) = VAULT.call{value: 7 ether}("");
        assertTrue(ok);
        (ok,) = VAULT.call{value: 1}("");
        assertFalse(ok);
    }

    // ---- backup and recovery

    function test_recovery_hands_over_after_the_delay() public {
        _backup();
        v.startRecovery(DEADLINE, _f("start0"));
        vm.expectRevert(ArksealVault.TooEarly.selector);
        v.finishRecovery();
        vm.warp(block.timestamp + 7 days);
        v.finishRecovery();
        assertEq(v.key(), B);
        assertEq(v.backupKey(), 0);
        assertEq(index.last(), B);
        bytes memory old = _f("eth1");
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.withdraw(address(0), R, 1 ether, DEADLINE, old);
        _eth("eth1KeyB");
        assertEq(R.balance, 1 ether);
    }

    function test_main_key_cancels_recovery_and_old_start_cannot_be_replayed() public {
        _backup();
        bytes memory s0 = _f("start0");
        v.startRecovery(DEADLINE, s0);
        vm.expectRevert(ArksealVault.RecoveryRunning.selector);
        v.startRecovery(DEADLINE, s0);
        bytes memory wrong = _f("cancel1Wrong");
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.cancelRecovery(DEADLINE, wrong);
        v.cancelRecovery(DEADLINE, _f("cancel1"));
        assertEq(v.recoveryReadyAt(), 0);
        vm.expectRevert(ArksealVault.NoRecovery.selector);
        v.finishRecovery();
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.startRecovery(DEADLINE, s0);
        v.startRecovery(DEADLINE, _f("start1"));
        assertGt(v.recoveryReadyAt(), 0);
    }

    function test_main_key_still_withdraws_during_recovery() public {
        _backup();
        v.startRecovery(DEADLINE, _f("start0"));
        _eth("eth1");
        assertEq(R.balance, 1 ether);
    }

    function test_removing_the_backup_stops_recovery() public {
        _backup();
        v.startRecovery(DEADLINE, _f("start0"));
        v.setBackup(0, 0, DEADLINE, _f("remove1"), "");
        assertEq(v.recoveryReadyAt(), 0);
        bytes memory s1 = _f("start1");
        vm.expectRevert(ArksealVault.NoBackup.selector);
        v.startRecovery(DEADLINE, s1);
    }

    function test_backup_rules() public {
        bytes memory sig = _f("backup0");
        bytes memory unproven = _f("backup0Unproven");
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.setBackup(B, 7 days, DEADLINE, sig, unproven);
        bytes memory s = _f("short0");
        bytes memory sa = _f("short0Accept");
        vm.expectRevert(ArksealVault.BadDelay.selector);
        v.setBackup(B, 2 days - 1, DEADLINE, s, sa);
        vm.expectRevert(ArksealVault.BadDelay.selector);
        v.setBackup(B, 90 days + 1, DEADLINE, s, sa);
        vm.expectRevert(ArksealVault.BadDelay.selector);
        v.setBackup(0, 1, DEADLINE, s, sa);
        vm.expectRevert(ArksealVault.SameKey.selector);
        v.setBackup(A, 7 days, DEADLINE, sig, sig);
        vm.expectRevert(ArksealVault.UnknownKey.selector);
        v.setBackup(bytes32(uint256(1)), 7 days, DEADLINE, sig, sig);
        vm.expectRevert(ArksealVault.NoBackup.selector);
        v.startRecovery(DEADLINE, sig);
    }

    function test_only_the_backup_key_starts_recovery() public {
        _backup();
        bytes memory sig = _f("start0KeyA");
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.startRecovery(DEADLINE, sig);
    }

    // ---- key change

    function test_rotate_key() public {
        v.rotateKey(C, DEADLINE, _f("rotate0"), _f("rotate0Accept"));
        assertEq(v.key(), C);
        assertEq(index.last(), C);
        bytes memory old = _f("eth1");
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.withdraw(address(0), R, 1 ether, DEADLINE, old);
        _eth("eth1KeyC");
    }

    function test_rotate_stops_recovery_and_needs_the_new_key() public {
        _backup();
        v.startRecovery(DEADLINE, _f("start0"));
        bytes memory sig = _f("rotate1");
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.rotateKey(C, DEADLINE, sig, sig);
        v.rotateKey(C, DEADLINE, sig, _f("rotate1Accept"));
        assertEq(v.recoveryReadyAt(), 0);
        assertEq(v.backupKey(), B);
        vm.expectRevert(ArksealVault.SameKey.selector);
        v.rotateKey(B, DEADLINE, sig, sig);
    }

    function testFuzz_random_signature_is_refused(bytes calldata sig) public {
        vm.expectRevert(ArksealVault.BadSignature.selector);
        v.withdraw(address(0), R, 1 ether, DEADLINE, sig);
    }
}
