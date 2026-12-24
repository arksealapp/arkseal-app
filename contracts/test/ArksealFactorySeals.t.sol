// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ArksealBase} from "./ArksealBase.sol";
import {ArksealVault, IKeyRegistry} from "../src/ArksealVault.sol";
import {ArksealVaultFactory} from "../src/ArksealVaultFactory.sol";
import {ArksealSeals} from "../src/ArksealSeals.sol";
import {IMLDSAVerifier} from "../src/vendor/fireblocks-mldsa/IMLDSAVerifier.sol";

contract ArksealFactorySealsTest is ArksealBase {
    ArksealVaultFactory internal f;
    ArksealSeals internal s;

    function setUp() public override {
        super.setUp();
        deployCodeTo("ArksealVaultFactory.sol:ArksealVaultFactory", abi.encode(verifier, registry, 10 ether), FACTORY);
        f = ArksealVaultFactory(FACTORY);
        deployCodeTo("ArksealSeals.sol:ArksealSeals", abi.encode(verifier, registry), SEALS);
        s = ArksealSeals(SEALS);
    }

    function test_nist_vectors_onchain() public {
        string memory acvp = vm.readFile("test/fixtures/acvp_onchain.json");
        bytes[] memory blobs = vm.parseJsonBytesArray(acvp, ".blobs");
        bytes[] memory msgs = vm.parseJsonBytesArray(acvp, ".messages");
        bytes[] memory sigs = vm.parseJsonBytesArray(acvp, ".signatures");
        bool[] memory want = vm.parseJsonBoolArray(acvp, ".expected");
        assertEq(want.length, 9);
        for (uint256 i; i < want.length; ++i) assertEq(verifier.verify(deployRaw(blobs[i]), msgs[i], sigs[i]), want[i]);
    }

    function test_create_two_vaults_and_refuse_replay() public {
        bytes memory pk = _f("pkA");
        bytes memory c0 = _f("create0");
        ArksealVault v0 = f.createVault(pk, DEADLINE, c0);
        assertEq(v0.key(), A);
        assertEq(address(v0.index()), FACTORY);
        assertTrue(f.isVault(address(v0)));
        vm.expectRevert(ArksealVaultFactory.BadSignature.selector);
        f.createVault(pk, DEADLINE, c0);
        ArksealVault v1 = f.createVault(pk, DEADLINE, _f("create1"));
        assertTrue(v0 != v1);
        assertEq(f.vaultCount(A), 2);
        assertEq(f.vaultsOf(A)[1], address(v1));
    }

    function test_create_refuses_other_key_and_expiry() public {
        bytes memory pkB = _f("pkB");
        bytes memory pkA = _f("pkA");
        bytes memory c0 = _f("create0");
        vm.expectRevert(ArksealVaultFactory.BadSignature.selector);
        f.createVault(pkB, DEADLINE, c0);
        vm.warp(DEADLINE + 1);
        vm.expectRevert(ArksealVaultFactory.Expired.selector);
        f.createVault(pkA, DEADLINE, c0);
    }

    function test_only_vaults_record_keys() public {
        vm.expectRevert(ArksealVaultFactory.NotVault.selector);
        f.recordKey(A);
    }

    function test_deployment_guards() public {
        IMLDSAVerifier vf = IMLDSAVerifier(address(verifier));
        vm.expectRevert(ArksealVaultFactory.BadDependency.selector);
        new ArksealVaultFactory(vf, registry, 0);
        vm.chainId(4663);
        vm.expectRevert(ArksealVaultFactory.BadDependency.selector);
        new ArksealVaultFactory(vf, registry, 0.001 ether);
        vm.chainId(1);
        vm.expectRevert(ArksealVaultFactory.UnsupportedChain.selector);
        new ArksealVaultFactory(vf, registry, 1);
        vm.expectRevert(ArksealSeals.BadDependency.selector);
        new ArksealSeals(IMLDSAVerifier(address(1)), IKeyRegistry(address(registry)));
    }

    function test_seal_once_per_key_and_only_with_its_signature() public {
        bytes32 doc = bytes32(_f("doc"));
        bytes memory sig = _f("seal");
        vm.expectRevert(ArksealSeals.UnknownKey.selector);
        s.seal(A, doc, sig);
        registry.register(_f("pkA"));
        registry.register(_f("pkB"));
        bytes memory sigB = _f("sealKeyB");
        vm.expectRevert(ArksealSeals.BadSignature.selector);
        s.seal(A, doc, sigB);
        vm.expectRevert(ArksealSeals.BadSignature.selector);
        s.seal(A, bytes32(uint256(1)), sig);
        s.seal(A, doc, sig);
        assertEq(s.sealedAt(A, doc), block.timestamp);
        vm.expectRevert(ArksealSeals.AlreadySealed.selector);
        s.seal(A, doc, sig);
        s.seal(B, doc, sigB);
        assertEq(s.sealedAt(B, doc), block.timestamp);
    }
}
