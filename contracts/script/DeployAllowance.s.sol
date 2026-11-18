// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";

import {Allowance} from "../src/Allowance.sol";

/**
 * Deploys Allowance to Base mainnet.
 *
 *   DEPLOYER_KEY   private key that pays gas (never committed)
 *   OWNER          address that ends up owning Allowance (pause only). Use a safe or a hardware
 *                  wallet, not the deployer.
 *
 *   forge script script/DeployAllowance.s.sol --rpc-url https://mainnet.base.org --broadcast
 *
 * Drop --broadcast to simulate and see the gas and cost first.
 */
contract DeployAllowance is Script {
    /// Circle's USDC on Base.
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    /// Velora (ParaSwap) Augustus v6.2 on Base: the router and its token spender are the same address.
    address constant ROUTER = 0x6A000F20005980200259B80c5102003040001068;

    function run() external returns (Allowance allowance) {
        require(block.chainid == 8453, "Base mainnet only");
        uint256 key = vm.envUint("DEPLOYER_KEY");
        address deployer = vm.addr(key);
        address owner = vm.envOr("OWNER", deployer);

        vm.startBroadcast(key);
        allowance = new Allowance(ROUTER, USDC, owner);
        vm.stopBroadcast();

        console.log("Allowance", address(allowance));
        console.log("Allowance owner", owner);
    }
}
