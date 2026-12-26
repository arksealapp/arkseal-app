// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {CommonBase} from "forge-std/Base.sol";

/// @notice Every contract goes through the public CREATE2 factory with salt 0. Its address then follows from its code
///         alone: it is known beforehand, does not depend on who pays, and a second run skips what already exists.
abstract contract Deployer is CommonBase {
    struct Deployed {
        address helper;
        address verifier;
        address registry;
        address factory;
        address seals;
    }

    function deployAll(uint256 ethCap) internal returns (Deployed memory d) {
        d.helper = _put(_helperInit());
        d.verifier = _put(bytes.concat(vm.getCode("MLDSA44Verifier.sol:MLDSA44Verifier"), abi.encode(d.helper)));
        d.registry = _put(bytes.concat(vm.getCode("KeyRegistry.sol:KeyRegistry"), abi.encode(d.helper)));
        d.factory = _put(
            bytes.concat(vm.getCode("ArksealVaultFactory.sol:ArksealVaultFactory"), abi.encode(d.verifier, d.registry, ethCap))
        );
        d.seals = _put(bytes.concat(vm.getCode("ArksealSeals.sol:ArksealSeals"), abi.encode(d.verifier, d.registry)));
    }

    /// The Keccak helper is raw code: PUSH2 len DUP1 PUSH1 0x0a PUSH0 CODECOPY PUSH0 RETURN, then the code itself.
    function _helperInit() internal view returns (bytes memory) {
        bytes memory code = vm.parseBytes(string.concat("0x", vm.trim(vm.readFile("helpers/f1600_170.hex"))));
        return bytes.concat(hex"61", bytes2(uint16(code.length)), hex"80600a5f395ff3", code);
    }

    function _put(bytes memory init) internal returns (address a) {
        a = vm.computeCreate2Address(0, keccak256(init), CREATE2_FACTORY);
        if (a.code.length != 0) return a;
        (bool ok,) = CREATE2_FACTORY.call(bytes.concat(bytes32(0), init));
        require(ok && a.code.length != 0, "deployment failed");
    }
}
