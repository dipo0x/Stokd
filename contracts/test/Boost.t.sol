// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

import {Quotes} from "./Quotes.sol";

import {Boost} from "../src/Boost.sol";
import {Squad} from "../src/Squad.sol";
import {SwapBase} from "../src/SwapBase.sol";
import {MockRouter, MockToken} from "./Mocks.sol";

contract BoostTest is Quotes {
    Squad squad;
    Boost boost;
    MockToken usdc;
    MockToken stock;
    MockRouter router;

    address owner = makeAddr("owner");
    address sponsor = makeAddr("sponsor");
    address[5] u;
    uint256 constant PRICE = 10e6;
    uint256 constant POOL_USDC = 100e6;
    uint256 squadId;
    uint256 poolId;

    function setUp() public {
        usdc = new MockToken("USDC", 6);
        stock = new MockToken("NVDAc", 18);
        router = new MockRouter();
        squad = new Squad(address(router), address(usdc), owner, _quoteSigner());
        boost = new Boost(address(router), address(usdc), owner);
        vm.startPrank(owner);
        squad.setBoost(address(boost));
        boost.setSquad(address(squad));
        vm.stopPrank();

        stock.mint(address(router), 1_000_000e18);
        for (uint256 i = 0; i < 5; i++) {
            u[i] = makeAddr(string.concat("user", vm.toString(i)));
            usdc.mint(u[i], 1_000e6);
            vm.prank(u[i]);
            usdc.approve(address(squad), type(uint256).max);
        }
        usdc.mint(sponsor, 1_000e6);
        vm.prank(sponsor);
        usdc.approve(address(boost), type(uint256).max);

        // 2% bonus, $5 cap per buyer, open to anyone, runs 30 days
        poolId = _fund(POOL_USDC, 200, 5e6, address(0));
        squadId = _newSquad(5);
    }

    function _fund(uint256 amount, uint16 rate, uint256 cap, address gate) internal returns (uint256) {
        vm.prank(sponsor);
        return boost.fundPool(address(stock), amount, rate, cap, gate, uint64(block.timestamp + 30 days));
    }

    function _newSquad(uint8 seats) internal returns (uint256 id) {
        vm.prank(u[0]);
        id = squad.createSquad(address(stock), seats, PRICE, uint64(block.timestamp + 1 days), address(0));
    }

    function _fillSquad(uint256 id, uint256 pool, uint256 bonusUsdc, uint256 bonusStock) internal {
        _takeAll(id);
        _doFill(id, pool, bonusUsdc, bonusStock);
    }

    function _takeAll(uint256 id) internal {
        for (uint256 i = 0; i < 5; i++) {
            vm.prank(u[i]);
            squad.takeSeat(id);
        }
    }

    function _doFill(uint256 id, uint256 pool, uint256 bonusUsdc, uint256 bonusStock) internal {
        bytes memory main = abi.encodeCall(
            MockRouter.swap, (address(usdc), 5 * PRICE, address(stock), 100e18, address(squad))
        );
        bytes memory bonus = abi.encodeCall(
            MockRouter.swap, (address(usdc), bonusUsdc, address(stock), bonusStock, address(boost))
        );
        if (pool == 0) bonus = "";
        uint256 bonusMin = pool == 0 ? 0 : 1;
        bytes memory sig = _fillSig(address(squad), id, 1, pool, bonusMin);
        uint64 dl = _dl();
        vm.prank(u[0]);
        squad.fill(id, main, 1, pool, bonus, bonusMin, dl, sig);
    }

    // ---------------------------------------------------------------- funding

    function test_fundPool_holdsSponsorUsdc() public view {
        assertEq(usdc.balanceOf(address(boost)), POOL_USDC);
        Boost.Pool memory p = boost.getPool(poolId);
        assertEq(p.sponsor, sponsor);
        assertEq(p.rateBps, 200);
        assertEq(boost.unspent(poolId), POOL_USDC);
    }

    function test_fundPool_validates() public {
        uint64 end = uint64(block.timestamp + 1 days);
        vm.startPrank(sponsor);
        vm.expectRevert(Boost.BadParams.selector);
        boost.fundPool(address(stock), 0, 200, 5e6, address(0), end);
        vm.expectRevert(Boost.BadParams.selector);
        boost.fundPool(address(stock), 1e6, 0, 5e6, address(0), end);
        vm.expectRevert(Boost.BadParams.selector);
        boost.fundPool(address(stock), 1e6, 2001, 5e6, address(0), end); // over 20%
        vm.expectRevert(Boost.BadParams.selector);
        boost.fundPool(address(stock), 1e6, 200, 0, address(0), end);
        vm.expectRevert(Boost.BadParams.selector);
        boost.fundPool(address(stock), 1e6, 200, 5e6, address(0), uint64(block.timestamp));
        vm.expectRevert(Boost.BadParams.selector);
        boost.fundPool(address(stock), 1e6, 200, 5e6, address(0), uint64(block.timestamp + 91 days));
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- claim on fill

    function test_fill_withPool_locksBonusPerMember() public {
        // 2% of $10 = $0.20 each, $1.00 in all, buys 5 stock
        _takeAll(squadId);
        vm.expectEmit(true, true, true, true);
        emit Boost.BoostLocked(poolId, squadId, u[0], PRICE, 1e18, uint64(block.timestamp + 7 days));
        _doFill(squadId, poolId, 1e6, 5e18);

        for (uint256 i = 0; i < 5; i++) {
            Boost.Grant memory g = boost.grantOf(poolId, squadId, u[i]);
            assertEq(g.stockAmount, 1e18);
            assertEq(uint8(g.status), uint8(Boost.GrantStatus.Locked));
            assertEq(stock.balanceOf(u[i]), 20e18); // their squad shares are untouched by the boost
        }
        assertEq(stock.balanceOf(address(boost)), 5e18);
        assertEq(boost.unspent(poolId), POOL_USDC - 1e6);
        assertEq(boost.bonusUsed(poolId, u[0]), 0.2e6);
    }

    function test_fill_capPerBuyerLimitsBonus() public {
        uint256 capped = _fund(POOL_USDC, 200, 0.15e6, address(0)); // $0.15 cap, below the $0.20 rate
        _fillSquad(squadId, capped, 0.75e6, 5e18);
        assertEq(boost.bonusUsed(capped, u[0]), 0.15e6);
        assertEq(boost.unspent(capped), POOL_USDC - 0.75e6);
    }

    function test_fill_capIsPerBuyerAcrossSquads() public {
        uint256 capped = _fund(POOL_USDC, 200, 0.3e6, address(0)); // room for 1.5 squads
        _fillSquad(squadId, capped, 1e6, 5e18); // uses 0.2 each
        uint256 second = _newSquad(5);
        _fillSquad(second, capped, 0.5e6, 5e18); // only 0.1 left each
        assertEq(boost.bonusUsed(capped, u[0]), 0.3e6);
    }

    function test_fill_poolRunningLowScalesEveryoneDown() public {
        uint256 small = _fund(0.5e6, 200, 5e6, address(0)); // only $0.50 left, $1.00 wanted
        _fillSquad(squadId, small, 0.5e6, 5e18);
        assertEq(boost.unspent(small), 0);
        assertEq(boost.grantOf(small, squadId, u[0]).stockAmount, 1e18);
        assertEq(boost.bonusUsed(small, u[0]), 0.1e6);
    }

    function test_fill_gatedPoolOnlyPaysHolders() public {
        MockToken gateToken = new MockToken("MEME", 18);
        gateToken.mint(u[1], 1);
        gateToken.mint(u[3], 1);
        uint256 gated = _fund(POOL_USDC, 200, 5e6, address(gateToken));
        _fillSquad(squadId, gated, 0.4e6, 4e18);
        assertEq(boost.grantOf(gated, squadId, u[0]).stockAmount, 0);
        assertEq(boost.grantOf(gated, squadId, u[1]).stockAmount, 2e18);
        assertEq(boost.grantOf(gated, squadId, u[3]).stockAmount, 2e18);
        assertEq(boost.granteesOf(gated, squadId).length, 2);
    }

    function test_fill_noPoolStillWorks() public {
        _fillSquad(squadId, 0, 0, 0);
        assertEq(stock.balanceOf(u[2]), 20e18);
    }

    function test_fill_wrongStockPoolReverts() public {
        MockToken other = new MockToken("TSLAc", 18);
        vm.prank(sponsor);
        uint256 wrong = boost.fundPool(address(other), 10e6, 200, 5e6, address(0), uint64(block.timestamp + 30 days));
        for (uint256 i = 0; i < 5; i++) {
            vm.prank(u[i]);
            squad.takeSeat(squadId);
        }
        vm.prank(u[0]);
        vm.expectRevert(Boost.WrongStock.selector);
        squad.fill(
            squadId,
            abi.encodeCall(MockRouter.swap, (address(usdc), 5 * PRICE, address(stock), 100e18, address(squad))),
            1,
            wrong,
            "",
            1
        ,
            _dl(), _fillSig(address(squad), squadId, 1, wrong, 1));
    }

    function test_fill_closedPoolReverts() public {
        for (uint256 i = 0; i < 5; i++) {
            vm.prank(u[i]);
            squad.takeSeat(squadId);
        }
        vm.warp(block.timestamp + 31 days); // past the pool window (and the squad's deadline, but it is full)
        vm.prank(u[0]);
        vm.expectRevert(Boost.PoolClosed.selector);
        squad.fill(
            squadId,
            abi.encodeCall(MockRouter.swap, (address(usdc), 5 * PRICE, address(stock), 100e18, address(squad))),
            1,
            poolId,
            "",
            1
        ,
            _dl(), _fillSig(address(squad), squadId, 1, poolId, 1));
    }

    function test_claimFor_onlySquad() public {
        address[] memory members = new address[](1);
        members[0] = u[0];
        vm.expectRevert(Boost.OnlySquad.selector);
        boost.claimFor(poolId, 1, address(stock), members, PRICE, "", 1);
    }

    function test_bigSquadsFillWithoutBoost_butNotWithIt() public {
        uint256 big = _newSquad(33);
        for (uint256 i = 0; i < 33; i++) {
            address m = makeAddr(string.concat("big", vm.toString(i)));
            usdc.mint(m, PRICE);
            vm.startPrank(m);
            usdc.approve(address(squad), PRICE);
            squad.takeSeat(big);
            vm.stopPrank();
        }
        address first = squad.membersOf(big)[0];
        bytes memory main =
            abi.encodeCall(MockRouter.swap, (address(usdc), 33 * PRICE, address(stock), 100e18, address(squad)));
        vm.prank(first);
        vm.expectRevert(Squad.TooManySeatsForBoost.selector);
        squad.fill(big, main, 1, poolId, "", 1, _dl(), _fillSig(address(squad), big, 1, poolId, 1));
        vm.prank(first);
        squad.fill(big, main, 1, 0, "", 0, _dl(), _fillSig(address(squad), big, 1, 0, 0));
    }

    // ---------------------------------------------------------------- vest

    function test_vest_beforeSevenDaysReverts() public {
        _fillSquad(squadId, poolId, 1e6, 5e18);
        vm.warp(block.timestamp + 7 days - 1);
        vm.expectRevert(Boost.NotVestedYet.selector);
        boost.vest(poolId, squadId);
    }

    function test_vest_paysEveryHolder() public {
        _fillSquad(squadId, poolId, 1e6, 5e18);
        vm.warp(block.timestamp + 7 days);
        vm.expectEmit(true, true, true, true);
        emit Boost.BoostVested(poolId, squadId, u[2], 1e18);
        boost.vest(poolId, squadId);
        for (uint256 i = 0; i < 5; i++) {
            assertEq(stock.balanceOf(u[i]), 21e18);
            assertEq(uint8(boost.grantOf(poolId, squadId, u[i]).status), uint8(Boost.GrantStatus.Vested));
        }
        assertEq(stock.balanceOf(address(boost)), 0);
    }

    function test_vest_twiceReverts_nothingPaidTwice() public {
        _fillSquad(squadId, poolId, 1e6, 5e18);
        vm.warp(block.timestamp + 7 days);
        boost.vest(poolId, squadId);
        boost.vest(poolId, squadId); // no-op: nothing is still locked
        assertEq(stock.balanceOf(u[0]), 21e18);
    }

    // ---------------------------------------------------------------- forfeit

    function _sellAll(address who) internal {
        uint256 bal = stock.balanceOf(who);
        vm.prank(who);
        stock.transfer(makeAddr("market"), bal);
    }

    function test_forfeit_earlySellerLosesBonusToHolders() public {
        _fillSquad(squadId, poolId, 1e6, 5e18);
        _sellAll(u[0]);

        vm.expectEmit(true, true, true, true);
        emit Boost.BoostForfeited(poolId, squadId, u[0], 1e18);
        boost.forfeit(poolId, squadId, u[0]);

        assertEq(uint8(boost.grantOf(poolId, squadId, u[0]).status), uint8(Boost.GrantStatus.Forfeited));
        for (uint256 i = 1; i < 5; i++) {
            assertEq(boost.grantOf(poolId, squadId, u[i]).stockAmount, 1.25e18); // 1 + its quarter of 1
        }

        vm.warp(block.timestamp + 7 days);
        boost.vest(poolId, squadId);
        assertEq(stock.balanceOf(u[0]), 0); // sold everything, gets no bonus
        assertEq(stock.balanceOf(u[1]), 20e18 + 1.25e18);
        assertEq(stock.balanceOf(address(boost)), 0); // every bonus token went somewhere
    }

    function test_forfeit_cannotHitSomeoneWhoStillHolds() public {
        _fillSquad(squadId, poolId, 1e6, 5e18);
        vm.expectRevert(Boost.StillHolding.selector);
        boost.forfeit(poolId, squadId, u[0]);
    }

    function test_forfeit_partialSaleCounts() public {
        _fillSquad(squadId, poolId, 1e6, 5e18);
        vm.prank(u[0]);
        stock.transfer(makeAddr("market"), 1); // one wei under what the squad delivered
        boost.forfeit(poolId, squadId, u[0]);
        assertEq(uint8(boost.grantOf(poolId, squadId, u[0]).status), uint8(Boost.GrantStatus.Forfeited));
    }

    function test_forfeit_onlyOnce() public {
        _fillSquad(squadId, poolId, 1e6, 5e18);
        _sellAll(u[0]);
        boost.forfeit(poolId, squadId, u[0]);
        vm.expectRevert(Boost.NotLocked.selector);
        boost.forfeit(poolId, squadId, u[0]);
    }

    function test_vest_forfeitsSellersAutomatically() public {
        _fillSquad(squadId, poolId, 1e6, 5e18);
        _sellAll(u[0]);
        _sellAll(u[1]);
        vm.warp(block.timestamp + 7 days);
        boost.vest(poolId, squadId); // never reported, still settled correctly

        assertEq(stock.balanceOf(u[0]), 0);
        assertEq(stock.balanceOf(u[1]), 0);
        // three holders split five bonus tokens
        uint256 five = 5e18;
        uint256 each = 20e18 + five / 3;
        assertApproxEqAbs(stock.balanceOf(u[2]), each, 5);
        assertEq(stock.balanceOf(u[2]) + stock.balanceOf(u[3]) + stock.balanceOf(u[4]), 60e18 + 5e18);
        assertEq(stock.balanceOf(address(boost)), 0);
    }

    function test_forfeit_nobodyHolding_potGoesBackToSponsor() public {
        _fillSquad(squadId, poolId, 1e6, 5e18);
        for (uint256 i = 0; i < 5; i++) {
            _sellAll(u[i]);
        }
        vm.warp(block.timestamp + 7 days);
        boost.vest(poolId, squadId);
        assertEq(stock.balanceOf(sponsor), 5e18);
        assertEq(stock.balanceOf(address(boost)), 0);
    }

    // ---------------------------------------------------------------- sponsor withdraw

    function test_withdrawUnspent_afterWindowOnly_andOnlySponsor() public {
        _fillSquad(squadId, poolId, 1e6, 5e18);

        vm.prank(sponsor);
        vm.expectRevert(Boost.WindowStillOpen.selector);
        boost.withdrawUnspent(poolId);

        vm.warp(block.timestamp + 30 days + 1);
        vm.prank(u[0]);
        vm.expectRevert(Boost.NotSponsor.selector);
        boost.withdrawUnspent(poolId);

        uint256 before = usdc.balanceOf(sponsor);
        vm.prank(sponsor);
        boost.withdrawUnspent(poolId);
        assertEq(usdc.balanceOf(sponsor) - before, POOL_USDC - 1e6);
        assertEq(boost.unspent(poolId), 0);

        vm.prank(sponsor);
        vm.expectRevert(Boost.NothingToWithdraw.selector);
        boost.withdrawUnspent(poolId);
    }

    function test_withdraw_cannotTouchBonusAlreadyEarned() public {
        _fillSquad(squadId, poolId, 1e6, 5e18);
        vm.warp(block.timestamp + 30 days + 1);
        vm.prank(sponsor);
        boost.withdrawUnspent(poolId);
        // the locked stock is separate from pool USDC and still pays out
        boost.vest(poolId, squadId);
        assertEq(stock.balanceOf(u[0]), 21e18);
    }

    // ---------------------------------------------------------------- admin

    function test_squadCanOnlyBeSetOnce() public {
        vm.prank(owner);
        vm.expectRevert();
        boost.setSquad(address(1));
    }

    // ---------------------------------------------------------------- fuzz

    function testFuzz_lockedStockEqualsSwapOutput(uint96 out) public {
        out = uint96(bound(out, 5, 100e18));
        _fillSquad(squadId, poolId, 1e6, out);
        uint256 sum;
        for (uint256 i = 0; i < 5; i++) {
            sum += boost.grantOf(poolId, squadId, u[i]).stockAmount;
        }
        assertEq(sum, out);
        assertEq(stock.balanceOf(address(boost)), out);
    }
}
