// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {VerifierBase} from "./VerifierBase.sol";
import {KeyRegistry} from "../src/KeyRegistry.sol";

/// Real verifier, registry and signatures (core/scripts/gen-fixtures.ts). Nothing cryptographic is mocked.
abstract contract ArksealBase is VerifierBase {
    address internal constant VAULT = 0xA00000000000000000000000000000000000000A;
    address internal constant FACTORY = 0xFAc7000000000000000000000000000000000003;
    address internal constant SEALS = 0x5EA1000000000000000000000000000000000005;
    address internal constant TOKEN = 0x70cE000000000000000000000000000000000002;
    address internal constant R = 0x000000000000000000000000000000000000bEEF;
    uint256 internal constant DEADLINE = 2_000_000_000;

    KeyRegistry internal registry;
    string internal fx;
    bytes32 internal A;
    bytes32 internal B;
    bytes32 internal C;

    function setUp() public virtual override {
        super.setUp();
        vm.warp(1_700_000_000);
        fx = vm.readFile("test/fixtures/arkseal.json");
        registry = new KeyRegistry(helper);
        A = keccak256(_f("pkA"));
        B = keccak256(_f("pkB"));
        C = keccak256(_f("pkC"));
    }

    function _f(string memory name) internal view returns (bytes memory) {
        return vm.parseJsonBytes(fx, string.concat(".", name));
    }
}
