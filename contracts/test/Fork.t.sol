// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

import {Quotes} from "./Quotes.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {Boost} from "../src/Boost.sol";
import {Squad} from "../src/Squad.sol";

interface ISlipstreamRouter {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        int24 tickSpacing;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params) external returns (uint256 amountOut);
}

/**
 * Runs the contracts against real Base mainnet: real USDC, a real Aerodrome pool and the real router
 * contract. The unit tests use mocks; this proves the swap checks hold against live liquidity.
 *
 *   forge test --match-contract ForkTest -vv            (uses https://mainnet.base.org)
 *   BASE_RPC_URL=<your rpc> forge test --match-contract ForkTest
 *
 * The swap goes through Aerodrome's Slipstream router here; in production the same Squad contract is
 * deployed pointing at Velora's router, which routes to the same pools.
 */
contract ForkTest is Quotes {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    /// WETH stands in for a tokenized stock. Base's B20 stock tokens run natively on the node, which Foundry's
    /// EVM can't execute, so those get a small live smoke test after deployment instead (see README).
    address constant STOCK = 0x4200000000000000000000000000000000000006;
    address constant SLIPSTREAM = 0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5;
    int24 constant TICK_SPACING = 100; // the USDC/WETH Slipstream pool

    Squad squad;
    Boost boost;
    address owner = makeAddr("owner");
    address[3] u;
    uint256 constant PRICE = 5e6;

    function setUp() public {
        vm.createSelectFork(vm.envOr("BASE_RPC_URL", string("https://mainnet.base.org")));
        squad = new Squad(SLIPSTREAM, USDC, owner, _quoteSigner());
        boost = new Boost(SLIPSTREAM, USDC, owner);
        vm.startPrank(owner);
        squad.setBoost(address(boost));
        boost.setSquad(address(squad));
        vm.stopPrank();

        for (uint256 i = 0; i < 3; i++) {
            u[i] = makeAddr(string.concat("user", vm.toString(i)));
            deal(USDC, u[i], 100e6);
            vm.prank(u[i]);
            IERC20(USDC).approve(address(squad), type(uint256).max);
        }
    }

    function _swap(address to, uint256 amountIn) internal view returns (bytes memory) {
        return abi.encodeCall(
            ISlipstreamRouter.exactInputSingle,
            (ISlipstreamRouter.ExactInputSingleParams({
                    tokenIn: USDC,
                    tokenOut: STOCK,
                    tickSpacing: TICK_SPACING,
                    recipient: to,
                    deadline: block.timestamp + 1 hours,
                    amountIn: amountIn,
                    amountOutMinimum: 1,
                    sqrtPriceLimitX96: 0
                }))
        );
    }

    function test_realSquadFill_buysNvdacAndSplitsToWallets() public {
        vm.prank(u[0]);
        uint256 id = squad.createSquad(STOCK, 3, PRICE, uint64(block.timestamp + 1 days), address(0));
        for (uint256 i = 0; i < 3; i++) {
            vm.prank(u[i]);
            squad.takeSeat(id);
        }
        assertEq(IERC20(USDC).balanceOf(address(squad)), 3 * PRICE);

        vm.prank(u[1]);
        squad.fill(id, _swap(address(squad), 3 * PRICE), 1, 0, "", 0, _dl(), _fillSig(address(squad), id, 1, 0, 0));

        uint256 total;
        for (uint256 i = 0; i < 3; i++) {
            uint256 bal = IERC20(STOCK).balanceOf(u[i]);
            assertGt(bal, 0, "member got no stock");
            assertEq(squad.sharesOf(id, u[i]), bal);
            total += bal;
        }
        assertEq(total, squad.getSquad(id).stockOut);
        assertEq(IERC20(STOCK).balanceOf(address(squad)), 0, "stock left in the contract");
        assertEq(IERC20(USDC).balanceOf(address(squad)), 0, "usdc left in the contract");
        emit log_named_decimal_uint("WETH bought with $15", total, 18);
    }

    function test_realRefund_returnsRealUsdc() public {
        vm.prank(u[0]);
        uint256 id = squad.createSquad(STOCK, 3, PRICE, uint64(block.timestamp + 1 days), address(0));
        vm.prank(u[0]);
        squad.takeSeat(id);
        vm.warp(block.timestamp + 1 days + 1);
        squad.refund(id);
        assertEq(IERC20(USDC).balanceOf(u[0]), 100e6);
    }

    function test_realBoost_locksThenVestsRealStock() public {
        address sponsor = makeAddr("sponsor");
        deal(USDC, sponsor, 50e6);
        vm.startPrank(sponsor);
        IERC20(USDC).approve(address(boost), type(uint256).max);
        uint256 pool = boost.fundPool(STOCK, 50e6, 500, 5e6, address(0), uint64(block.timestamp + 30 days));
        vm.stopPrank();

        vm.prank(u[0]);
        uint256 id = squad.createSquad(STOCK, 3, PRICE, uint64(block.timestamp + 1 days), address(0));
        for (uint256 i = 0; i < 3; i++) {
            vm.prank(u[i]);
            squad.takeSeat(id);
        }
        // 5% of $5 = $0.25 each, $0.75 in all, bought from the pool's USDC
        vm.prank(u[0]);
        squad.fill(id, _swap(address(squad), 3 * PRICE), 1, pool, _swap(address(boost), 0.75e6), 1, _dl(), _fillSig(address(squad), id, 1, pool, 1));

        uint256 locked = IERC20(STOCK).balanceOf(address(boost));
        assertGt(locked, 0);
        uint256 before = IERC20(STOCK).balanceOf(u[2]);

        vm.warp(block.timestamp + 7 days);
        boost.vest(pool, id);
        assertGt(IERC20(STOCK).balanceOf(u[2]), before, "no bonus paid out");
        assertEq(IERC20(STOCK).balanceOf(address(boost)), 0);
        emit log_named_decimal_uint("bonus WETH locked then vested", locked, 18);
    }

    function test_realSoloBuy_andOnwardTransfer() public {
        vm.prank(u[0]);
        uint256 id = squad.createSquad(STOCK, 1, PRICE, uint64(block.timestamp + 1 days), address(0));
        vm.startPrank(u[0]);
        squad.takeSeat(id);
        squad.fill(id, _swap(address(squad), PRICE), 1, 0, "", 0, _dl(), _fillSig(address(squad), id, 1, 0, 0));
        vm.stopPrank();
        assertGt(IERC20(STOCK).balanceOf(u[0]), 0);
        // and a holder can send it on to another wallet
        uint256 bal = IERC20(STOCK).balanceOf(u[0]);
        vm.prank(u[0]);
        IERC20(STOCK).transfer(u[2], bal);
        assertEq(IERC20(STOCK).balanceOf(u[2]), bal);
    }
}
