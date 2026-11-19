// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";

import {Boost} from "../src/Boost.sol";
import {Squad} from "../src/Squad.sol";
import {MockRouter, MockToken} from "../test/Mocks.sol";

/**
 * Base Sepolia TEST deployment, so squads can be created and filled without real money.
 * Stocks and the swap router do not exist on the testnet, so this deploys test stand-ins:
 * a test token for each of the 12 priced stocks and a router that hands them out at a fixed price. Nothing here has value.
 *
 *   DEPLOYER_KEY=0x... forge script script/DeployTestnet.s.sol --rpc-url https://sepolia.base.org --broadcast
 */
contract DeployTestnet is Script {
    /// Circle's test USDC on Base Sepolia (get some free at faucet.circle.com).
    address constant USDC = 0x036CbD53842c5426634e7929541eC2318f3dCF7e;

    function run() external {
        require(block.chainid == 84532, "Base Sepolia only");
        uint256 key = vm.envUint("DEPLOYER_KEY");
        address deployer = vm.addr(key);

        vm.startBroadcast(key);
        MockRouter router = new MockRouter();
        string[12] memory symbols =
            ["SNDKc", "CRCLc", "NVDAc", "MSTRc", "INTCc", "SPCXc", "TSLAc", "METAc", "AMZNc", "AAPLc", "MSFTc", "GOOGLc"];
        string memory map = "{";
        for (uint256 i = 0; i < symbols.length; i++) {
            MockToken t = new MockToken(symbols[i], 18);
            t.mint(address(router), 1_000_000e18);
            map = string.concat(map, i == 0 ? "" : ",", '"', symbols[i], '":"', vm.toString(address(t)), '"');
        }
        map = string.concat(map, "}");

        Squad squad = new Squad(address(router), USDC, deployer, vm.envAddress("QUOTE_SIGNER"));
        Boost boost = new Boost(address(router), USDC, deployer);
        squad.setBoost(address(boost));
        boost.setSquad(address(squad));
        boost.renounceOwnership();
        vm.stopBroadcast();

        console.log("Squad", address(squad));
        console.log("Boost", address(boost));
        console.log("Router", address(router));
        console.log("TESTNET_STOCKS", map);
    }
}
