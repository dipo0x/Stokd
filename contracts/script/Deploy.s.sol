// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";

import {Boost} from "../src/Boost.sol";
import {Squad} from "../src/Squad.sol";

/**
 * Deploys Squad and Boost to Base mainnet and links them.
 *
 *   DEPLOYER_KEY   private key that pays gas and does the linking (never committed)
 *   OWNER          address that ends up owning Squad (pause and seat ceiling only). Use a safe or a
 *                  hardware wallet, not the deployer. Boost's ownership is renounced: it has no powers left.
 *   QUOTE_SIGNER   address of Stokd's quote key: the backend's QUOTE_SIGNER_KEY. Only buys whose minimum
 *                  output it signed can spend other people's money (see SwapBase). The owner can rotate it.
 *
 *   forge script script/Deploy.s.sol --rpc-url https://mainnet.base.org --broadcast
 *
 * Drop --broadcast to simulate and see the gas and cost first.
 */
contract Deploy is Script {
    /// Circle's USDC on Base.
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    /// Velora (ParaSwap) Augustus v6.2 on Base: the router and its token spender are the same address.
    address constant ROUTER = 0x6A000F20005980200259B80c5102003040001068;

    function run() external returns (Squad squad, Boost boost) {
        require(block.chainid == 8453, "Base mainnet only");
        uint256 key = vm.envUint("DEPLOYER_KEY");
        address deployer = vm.addr(key);
        address owner = vm.envOr("OWNER", deployer);
        address quoteSigner = vm.envAddress("QUOTE_SIGNER");

        vm.startBroadcast(key);
        squad = new Squad(ROUTER, USDC, deployer, quoteSigner);
        boost = new Boost(ROUTER, USDC, deployer);
        squad.setBoost(address(boost));
        boost.setSquad(address(squad));
        boost.renounceOwnership();
        if (owner != deployer) squad.transferOwnership(owner);
        vm.stopBroadcast();

        console.log("Squad", address(squad));
        console.log("Boost", address(boost));
        console.log("Squad owner", owner);
        console.log("Quote signer", quoteSigner);
    }
}
