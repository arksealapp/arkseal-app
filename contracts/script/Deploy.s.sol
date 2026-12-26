// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {Deployer} from "./Deployer.sol";

/// @notice Puts Arkseal on Ink. Run it through web/scripts/deploy.mjs, which checks the network and the result.
contract Deploy is Script, Deployer {
    function run() external returns (Deployed memory d) {
        vm.startBroadcast();
        d = deployAll(0.01 ether);
        vm.stopBroadcast();
    }
}
