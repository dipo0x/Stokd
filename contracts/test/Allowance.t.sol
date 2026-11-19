// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

import {Quotes} from "./Quotes.sol";

import {Allowance} from "../src/Allowance.sol";
import {SwapBase} from "../src/SwapBase.sol";
import {MockRouter, MockToken} from "./Mocks.sol";

contract AllowanceTest is Quotes {
    uint256 salt;
    Allowance allowance;
    MockToken usdc;
    MockToken stock;
    MockToken other;
    MockRouter router;

    address owner = makeAddr("owner");
    address sponsor = makeAddr("sponsor");
    address member = makeAddr("member");
    address stranger = makeAddr("stranger");

    uint256 constant DEPOSIT = 100e6;
    uint256 constant WEEKLY = 50e6;
    uint256 constant PER_BUY = 25e6;
    address[] none;
    uint256 id;

    function setUp() public {
        usdc = new MockToken("USDC", 6);
        stock = new MockToken("NVDAc", 18);
        other = new MockToken("TSLAc", 18);
        router = new MockRouter();
        allowance = new Allowance(address(router), address(usdc), owner, _quoteSigner());
        stock.mint(address(router), 1_000_000e18);
        other.mint(address(router), 1_000_000e18);
        usdc.mint(sponsor, 1_000e6);
        vm.prank(sponsor);
        usdc.approve(address(allowance), type(uint256).max);

        address[] memory allowed = new address[](1);
        allowed[0] = address(stock);
        vm.prank(sponsor);
        id = allowance.open(member, DEPOSIT, WEEKLY, PER_BUY, allowed);
    }

    function _swap(address tokenOut, uint256 amountIn, uint256 amountOut)
        internal
        view
        returns (bytes memory)
    {
        return abi.encodeCall(
            MockRouter.swap, (address(usdc), amountIn, tokenOut, amountOut, address(allowance))
        );
    }

    function _buy(uint256 amount, uint256 out) internal {
        salt = _salt();
        vm.prank(member);
        allowance.buy(id, address(stock), amount, out, _swap(address(stock), amount, out), salt, _dl(), _buySig(address(allowance), id, address(stock), amount, out, salt));
    }

    // ---------------------------------------------------------------- open

    function test_open_withDeposit_pullsUsdc() public view {
        assertEq(usdc.balanceOf(address(allowance)), DEPOSIT);
        assertEq(usdc.balanceOf(sponsor), 1_000e6 - DEPOSIT);
        Allowance.Grant memory g = allowance.getGrant(id);
        assertEq(g.sponsor, sponsor);
        assertEq(g.member, member);
        assertEq(g.balance, DEPOSIT);
        assertEq(g.weeklyCap, WEEKLY);
        assertEq(g.perBuyCap, PER_BUY);
        assertEq(g.weekStart, uint64(block.timestamp));
        assertFalse(g.allowAll);
        assertFalse(g.closed);
        assertEq(allowance.nextGrantId(), 2);
    }

    function test_open_withoutDeposit_setsRulesOnly() public {
        vm.expectEmit(true, true, true, true);
        emit Allowance.GrantOpened(2, sponsor, member, 0, 0, 0, true);
        vm.prank(sponsor);
        uint256 g2 = allowance.open(member, 0, 0, 0, none);
        assertEq(allowance.getGrant(g2).balance, 0);
        assertEq(usdc.balanceOf(address(allowance)), DEPOSIT);
    }

    function test_open_emptyList_allowsAll() public {
        vm.prank(sponsor);
        uint256 g2 = allowance.open(member, 0, 0, 0, none);
        assertTrue(allowance.getGrant(g2).allowAll);
        assertTrue(allowance.isAllowed(g2, address(stock)));
        assertTrue(allowance.isAllowed(g2, address(other)));
        assertEq(allowance.remainingThisWeek(g2), type(uint256).max);
    }

    function test_open_allowedList_emitsAndRestricts() public {
        address[] memory allowed = new address[](2);
        allowed[0] = address(stock);
        allowed[1] = address(other);
        vm.expectEmit(true, true, true, true);
        emit Allowance.StockAllowed(2, address(stock), true);
        vm.expectEmit(true, true, true, true);
        emit Allowance.StockAllowed(2, address(other), true);
        vm.prank(sponsor);
        uint256 g2 = allowance.open(member, 0, 0, 0, allowed);
        assertTrue(allowance.isAllowed(g2, address(stock)));
        assertTrue(allowance.isAllowed(g2, address(other)));
        assertFalse(allowance.isAllowed(g2, address(usdc)));
        assertEq(allowance.allowedOf(g2).length, 2);
        assertFalse(allowance.isAllowed(id, address(other)));
    }

    function test_open_validates() public {
        vm.startPrank(sponsor);
        vm.expectRevert(Allowance.BadParams.selector);
        allowance.open(address(0), 0, 0, 0, none);
        address[] memory dup = new address[](2);
        dup[0] = address(stock);
        dup[1] = address(stock);
        vm.expectRevert(Allowance.BadParams.selector);
        allowance.open(member, 0, 0, 0, dup);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- topUp and setRules

    function test_topUp_sponsorOnly() public {
        vm.prank(sponsor);
        allowance.topUp(id, 10e6);
        assertEq(allowance.getGrant(id).balance, DEPOSIT + 10e6);
        vm.prank(stranger);
        vm.expectRevert(Allowance.NotSponsor.selector);
        allowance.topUp(id, 10e6);
        vm.prank(sponsor);
        vm.expectRevert(Allowance.NoSuchGrant.selector);
        allowance.topUp(99, 10e6);
    }

    function test_setRules_replacesAllowedSet() public {
        address[] memory allowed = new address[](1);
        allowed[0] = address(other);
        vm.expectEmit(true, true, true, true);
        emit Allowance.StockAllowed(id, address(other), true);
        vm.expectEmit(true, true, true, true);
        emit Allowance.StockAllowed(id, address(stock), false);
        vm.expectEmit(true, true, true, true);
        emit Allowance.RulesSet(id, 1e6, 2e6, false);
        vm.prank(sponsor);
        allowance.setRules(id, 1e6, 2e6, allowed, false);
        assertFalse(allowance.isAllowed(id, address(stock)));
        assertTrue(allowance.isAllowed(id, address(other)));
        Allowance.Grant memory g = allowance.getGrant(id);
        assertEq(g.weeklyCap, 1e6);
        assertEq(g.perBuyCap, 2e6);
        assertEq(allowance.allowedOf(id).length, 1);

        vm.prank(stranger);
        vm.expectRevert(Allowance.NotSponsor.selector);
        allowance.setRules(id, 0, 0, none, true);
    }

    // ---------------------------------------------------------------- buy

    function test_buy_insideRules_sendsStockToMember() public {
        vm.expectEmit(true, true, true, true);
        emit Allowance.Bought(id, member, address(stock), 20e6, 2e18, 0);
        _buy(20e6, 2e18);
        assertEq(stock.balanceOf(member), 2e18);
        assertEq(stock.balanceOf(address(allowance)), 0);
        assertEq(usdc.balanceOf(address(allowance)), DEPOSIT - 20e6);
        Allowance.Grant memory g = allowance.getGrant(id);
        assertEq(g.balance, DEPOSIT - 20e6);
        assertEq(g.spentThisWeek, 20e6);
        assertEq(allowance.remainingThisWeek(id), WEEKLY - 20e6);
    }

    function test_buy_overWeeklyCapReverts_thenResetsAfterSevenDays() public {
        _buy(25e6, 1e18);
        _buy(25e6, 1e18);
        assertEq(allowance.remainingThisWeek(id), 0);
        salt = _salt();
        vm.prank(member);
        vm.expectRevert(Allowance.OverWeeklyCap.selector);
        allowance.buy(id, address(stock), 1e6, 1, _swap(address(stock), 1e6, 1e17), salt, _dl(), _buySig(address(allowance), id, address(stock), 1e6, 1, salt));

        vm.warp(block.timestamp + 7 days);
        assertEq(allowance.remainingThisWeek(id), WEEKLY);
        _buy(25e6, 1e18);
        Allowance.Grant memory g = allowance.getGrant(id);
        assertEq(g.weekStart, uint64(block.timestamp));
        assertEq(g.spentThisWeek, 25e6);
        assertEq(g.balance, DEPOSIT - 75e6);
    }

    function test_buy_overBuyCapReverts() public {
        salt = _salt();
        vm.prank(member);
        vm.expectRevert(Allowance.OverBuyCap.selector);
        allowance.buy(id, address(stock), PER_BUY + 1, 1, _swap(address(stock), PER_BUY + 1, 1e18), salt, _dl(), _buySig(address(allowance), id, address(stock), PER_BUY + 1, 1, salt));
    }

    function test_buy_stockNotAllowedReverts() public {
        salt = _salt();
        vm.prank(member);
        vm.expectRevert(Allowance.StockNotAllowed.selector);
        allowance.buy(id, address(other), 10e6, 1, _swap(address(other), 10e6, 1e18), salt, _dl(), _buySig(address(allowance), id, address(other), 10e6, 1, salt));
    }

    function test_buy_insufficientBalanceReverts() public {
        vm.prank(sponsor);
        uint256 g2 = allowance.open(member, 5e6, 0, 0, none);
        salt = _salt();
        vm.prank(member);
        vm.expectRevert(Allowance.InsufficientBalance.selector);
        allowance.buy(g2, address(stock), 6e6, 1, _swap(address(stock), 6e6, 1e18), salt, _dl(), _buySig(address(allowance), g2, address(stock), 6e6, 1, salt));
    }

    function test_buy_zeroCapsMeanUnlimited() public {
        vm.prank(sponsor);
        uint256 g2 = allowance.open(member, 500e6, 0, 0, none);
        salt = _salt();
        vm.prank(member);
        allowance.buy(g2, address(other), 500e6, 1, _swap(address(other), 500e6, 50e18), salt, _dl(), _buySig(address(allowance), g2, address(other), 500e6, 1, salt));
        assertEq(other.balanceOf(member), 50e18);
        assertEq(allowance.getGrant(g2).balance, 0);
    }

    function test_buy_validatesCallerAndStock() public {
        salt = _salt();
        vm.prank(stranger);
        vm.expectRevert(Allowance.NotMember.selector);
        allowance.buy(id, address(stock), 1e6, 1, "", salt, _dl(), _buySig(address(allowance), id, address(stock), 1e6, 1, salt));
        salt = _salt();
        vm.startPrank(member);
        vm.expectRevert(Allowance.NoSuchGrant.selector);
        allowance.buy(99, address(stock), 1e6, 1, "", salt, _dl(), _buySig(address(allowance), 99, address(stock), 1e6, 1, salt));
        salt = _salt();
        vm.expectRevert(Allowance.BadParams.selector);
        allowance.buy(id, address(0xBEEF), 1e6, 1, "", salt, _dl(), _buySig(address(allowance), id, address(0xBEEF), 1e6, 1, salt)); // not a contract
        salt = _salt();
        vm.expectRevert(Allowance.BadParams.selector);
        allowance.buy(id, address(usdc), 1e6, 1, "", salt, _dl(), _buySig(address(allowance), id, address(usdc), 1e6, 1, salt)); // can't buy USDC with USDC
        salt = _salt();
        vm.expectRevert(Allowance.BadParams.selector);
        allowance.buy(id, address(stock), 0, 1, "", salt, _dl(), _buySig(address(allowance), id, address(stock), 0, 1, salt));
        vm.stopPrank();
    }

    function test_buy_swapGuards() public {
        salt = _salt();
        vm.startPrank(member);
        vm.expectRevert(SwapBase.SwapTooLittleOut.selector);
        allowance.buy(id, address(stock), 10e6, 0, _swap(address(stock), 10e6, 1e18), salt, _dl(), _buySig(address(allowance), id, address(stock), 10e6, 0, salt));
        salt = _salt();
        vm.expectRevert(SwapBase.SwapTooLittleOut.selector);
        allowance.buy(id, address(stock), 10e6, 2e18, _swap(address(stock), 10e6, 1e18), salt, _dl(), _buySig(address(allowance), id, address(stock), 10e6, 2e18, salt));
        salt = _salt();
        vm.expectRevert(SwapBase.SwapSpentWrongAmount.selector);
        allowance.buy(id, address(stock), 10e6, 1, _swap(address(stock), 9e6, 1e18), salt, _dl(), _buySig(address(allowance), id, address(stock), 10e6, 1, salt));
        bytes memory thief =
            abi.encodeCall(MockRouter.swap, (address(usdc), 10e6, address(stock), 1e18, makeAddr("thief")));
        salt = _salt();
        vm.expectRevert(SwapBase.SwapTooLittleOut.selector);
        allowance.buy(id, address(stock), 10e6, 1, thief, salt, _dl(), _buySig(address(allowance), id, address(stock), 10e6, 1, salt));
        vm.stopPrank();
        // nothing half done
        assertEq(allowance.getGrant(id).balance, DEPOSIT);
        assertEq(allowance.getGrant(id).spentThisWeek, 0);
    }

    function test_buy_stockRefusingMember_parks_thenClaimOwed() public {
        stock.setBlocked(member, true);
        _buy(10e6, 1e18);
        assertEq(stock.balanceOf(member), 0);
        assertEq(allowance.owed(address(stock), member), 1e18);
        assertEq(allowance.getGrant(id).balance, DEPOSIT - 10e6);

        stock.setBlocked(member, false);
        vm.prank(member);
        allowance.claimOwed(address(stock));
        assertEq(stock.balanceOf(member), 1e18);
    }

    // ---------------------------------------------------------------- request, approve, decline, cancel

    function test_request_storesPending() public {
        vm.expectEmit(true, true, true, true);
        emit Allowance.Requested(1, id, member, address(other), 60e6);
        vm.prank(member);
        uint256 rid = allowance.request(id, address(other), 60e6);
        assertEq(rid, 1);
        Allowance.Request memory r = allowance.getRequest(rid);
        assertEq(r.grantId, id);
        assertEq(r.stock, address(other));
        assertEq(r.amount, 60e6);
        assertEq(r.status, 0);
        assertEq(allowance.nextRequestId(), 2);

        vm.prank(stranger);
        vm.expectRevert(Allowance.NotMember.selector);
        allowance.request(id, address(other), 1e6);
    }

    function test_approve_executesBuyBypassingCaps_andEmits() public {
        // over the weekly cap, the per-buy cap and off the allowed list; approval runs it anyway
        vm.prank(member);
        uint256 rid = allowance.request(id, address(other), 60e6);

        vm.expectEmit(true, true, true, true);
        emit Allowance.RequestResolved(rid, id, 1);
        vm.expectEmit(true, true, true, true);
        emit Allowance.Bought(id, member, address(other), 60e6, 6e18, rid);
        vm.prank(sponsor);
        allowance.approve(rid, 6e18, _swap(address(other), 60e6, 6e18));

        assertEq(other.balanceOf(member), 6e18);
        assertEq(allowance.getRequest(rid).status, 1);
        Allowance.Grant memory g = allowance.getGrant(id);
        assertEq(g.balance, DEPOSIT - 60e6);
        assertEq(g.spentThisWeek, 0); // approved buys don't count against the week
    }

    function test_approve_nonSponsorReverts() public {
        vm.prank(member);
        uint256 rid = allowance.request(id, address(other), 10e6);
        vm.prank(member);
        vm.expectRevert(Allowance.NotSponsor.selector);
        allowance.approve(rid, 1, _swap(address(other), 10e6, 1e18));
        vm.prank(stranger);
        vm.expectRevert(Allowance.NotSponsor.selector);
        allowance.approve(rid, 1, _swap(address(other), 10e6, 1e18));
    }

    function test_approve_checksBalance_andPending() public {
        vm.prank(member);
        uint256 rid = allowance.request(id, address(other), DEPOSIT + 1);
        vm.prank(sponsor);
        vm.expectRevert(Allowance.InsufficientBalance.selector);
        allowance.approve(rid, 1, _swap(address(other), DEPOSIT + 1, 1e18));

        vm.prank(member);
        uint256 rid2 = allowance.request(id, address(other), 10e6);
        vm.prank(sponsor);
        allowance.approve(rid2, 1, _swap(address(other), 10e6, 1e18));
        vm.prank(sponsor);
        vm.expectRevert(Allowance.NotPending.selector);
        allowance.approve(rid2, 1, _swap(address(other), 10e6, 1e18));

        vm.prank(sponsor);
        vm.expectRevert(Allowance.NoSuchRequest.selector);
        allowance.approve(99, 1, "");
    }

    function test_decline_setsStatus2() public {
        vm.prank(member);
        uint256 rid = allowance.request(id, address(other), 10e6);
        vm.prank(stranger);
        vm.expectRevert(Allowance.NotSponsor.selector);
        allowance.decline(rid);

        vm.expectEmit(true, true, true, true);
        emit Allowance.RequestResolved(rid, id, 2);
        vm.prank(sponsor);
        allowance.decline(rid);
        assertEq(allowance.getRequest(rid).status, 2);

        vm.prank(sponsor);
        vm.expectRevert(Allowance.NotPending.selector);
        allowance.approve(rid, 1, _swap(address(other), 10e6, 1e18));
        vm.prank(member);
        vm.expectRevert(Allowance.NotPending.selector);
        allowance.cancel(rid);
    }

    function test_cancel_setsStatus3() public {
        vm.prank(member);
        uint256 rid = allowance.request(id, address(other), 10e6);
        vm.prank(sponsor);
        vm.expectRevert(Allowance.NotMember.selector);
        allowance.cancel(rid);

        vm.expectEmit(true, true, true, true);
        emit Allowance.RequestResolved(rid, id, 3);
        vm.prank(member);
        allowance.cancel(rid);
        assertEq(allowance.getRequest(rid).status, 3);

        vm.prank(sponsor);
        vm.expectRevert(Allowance.NotPending.selector);
        allowance.approve(rid, 1, _swap(address(other), 10e6, 1e18));
    }

    // ---------------------------------------------------------------- withdraw and close

    function test_withdraw_returnsUsdcToSponsorOnly() public {
        vm.prank(stranger);
        vm.expectRevert(Allowance.NotSponsor.selector);
        allowance.withdraw(id, 10e6);
        vm.prank(member);
        vm.expectRevert(Allowance.NotSponsor.selector);
        allowance.withdraw(id, 10e6);

        vm.expectEmit(true, true, true, true);
        emit Allowance.GrantWithdrawn(id, 30e6);
        vm.prank(sponsor);
        allowance.withdraw(id, 30e6);
        assertEq(usdc.balanceOf(sponsor), 1_000e6 - DEPOSIT + 30e6);
        assertEq(allowance.getGrant(id).balance, DEPOSIT - 30e6);

        vm.prank(sponsor);
        vm.expectRevert(Allowance.InsufficientBalance.selector);
        allowance.withdraw(id, DEPOSIT);
    }

    function test_close_returnsBalance_andEndsGrant() public {
        vm.prank(member);
        uint256 rid = allowance.request(id, address(other), 10e6);

        vm.expectEmit(true, true, true, true);
        emit Allowance.GrantWithdrawn(id, DEPOSIT);
        vm.expectEmit(true, true, true, true);
        emit Allowance.GrantClosed(id);
        vm.prank(sponsor);
        allowance.close(id);
        assertEq(usdc.balanceOf(sponsor), 1_000e6);
        assertEq(usdc.balanceOf(address(allowance)), 0);
        Allowance.Grant memory g = allowance.getGrant(id);
        assertTrue(g.closed);
        assertEq(g.balance, 0);

        // closed: no buy, no approve, no top-up, no second close
        salt = _salt();
        vm.prank(member);
        vm.expectRevert(Allowance.GrantIsClosed.selector);
        allowance.buy(id, address(stock), 1e6, 1, _swap(address(stock), 1e6, 1e17), salt, _dl(), _buySig(address(allowance), id, address(stock), 1e6, 1, salt));
        vm.prank(member);
        vm.expectRevert(Allowance.GrantIsClosed.selector);
        allowance.request(id, address(stock), 1e6);
        vm.startPrank(sponsor);
        vm.expectRevert(Allowance.GrantIsClosed.selector);
        allowance.approve(rid, 1, _swap(address(other), 10e6, 1e18));
        vm.expectRevert(Allowance.GrantIsClosed.selector);
        allowance.topUp(id, 1e6);
        vm.expectRevert(Allowance.GrantIsClosed.selector);
        allowance.close(id);
        // the sponsor can still decline what is left pending
        allowance.decline(rid);
        vm.stopPrank();
        assertEq(allowance.getRequest(rid).status, 2);
    }

    function test_close_nonSponsorReverts() public {
        vm.prank(member);
        vm.expectRevert(Allowance.NotSponsor.selector);
        allowance.close(id);
    }

    // ---------------------------------------------------------------- admin can't touch money

    function test_pause_gatesOpenTopUpBuyRequestApprove_notTheRest() public {
        vm.prank(member);
        uint256 rid = allowance.request(id, address(other), 10e6);
        vm.prank(member);
        uint256 rid2 = allowance.request(id, address(other), 10e6);

        vm.prank(owner);
        allowance.setPaused(true);

        vm.startPrank(sponsor);
        vm.expectRevert(Allowance.IsPaused.selector);
        allowance.open(member, 0, 0, 0, none);
        vm.expectRevert(Allowance.IsPaused.selector);
        allowance.topUp(id, 1e6);
        vm.expectRevert(Allowance.IsPaused.selector);
        allowance.approve(rid, 1, _swap(address(other), 10e6, 1e18));
        vm.stopPrank();
        salt = _salt();
        vm.startPrank(member);
        vm.expectRevert(Allowance.IsPaused.selector);
        allowance.buy(id, address(stock), 1e6, 1, _swap(address(stock), 1e6, 1e17), salt, _dl(), _buySig(address(allowance), id, address(stock), 1e6, 1, salt));
        vm.expectRevert(Allowance.IsPaused.selector);
        allowance.request(id, address(stock), 1e6);
        vm.stopPrank();

        // never paused: decline, cancel, setRules, withdraw, close, claimOwed
        vm.prank(sponsor);
        allowance.decline(rid);
        vm.prank(member);
        allowance.cancel(rid2);
        vm.prank(sponsor);
        allowance.setRules(id, 0, 0, none, true);
        vm.prank(sponsor);
        allowance.withdraw(id, 10e6);
        vm.prank(sponsor);
        allowance.close(id);
        assertEq(usdc.balanceOf(sponsor), 1_000e6);
    }

    function test_onlyOwnerPauses() public {
        vm.prank(sponsor);
        vm.expectRevert();
        allowance.setPaused(true);
    }

    // ---------------------------------------------------------------- fuzz

    function testFuzz_buy_neverSpendsMoreThanBalanceOrCaps(uint96 amount) public {
        amount = uint96(bound(amount, 1, DEPOSIT));
        vm.prank(member);
        if (amount > PER_BUY) {
            vm.expectRevert(Allowance.OverBuyCap.selector);
        }
        salt = _salt();
        allowance.buy(id, address(stock), amount, 1, _swap(address(stock), amount, 1e18), salt, _dl(), _buySig(address(allowance), id, address(stock), amount, 1, salt));
        Allowance.Grant memory g = allowance.getGrant(id);
        assertEq(g.balance + g.spentThisWeek, DEPOSIT);
        assertLe(g.spentThisWeek, WEEKLY);
    }

    // ---------------------------------------------------------------- signed price floor

    /// The member spends the sponsor's money, so they can't set the price: a buy with a floor the quote key
    /// didn't sign is refused.
    function test_buy_memberCannotPickTheirOwnFloor() public {
        salt = _salt();
        bytes memory honest = _buySig(address(allowance), id, address(stock), 10e6, 1e18, salt);
        uint64 dl = _dl();
        vm.prank(member);
        vm.expectRevert(SwapBase.BadQuote.selector);
        allowance.buy(id, address(stock), 10e6, 1, _swap(address(stock), 10e6, 1), salt, dl, honest);
    }

    function test_buy_quoteWorksOnce() public {
        salt = _salt();
        bytes memory sig = _buySig(address(allowance), id, address(stock), 1e6, 1, salt);
        uint64 dl = _dl();
        vm.prank(member);
        allowance.buy(id, address(stock), 1e6, 1, _swap(address(stock), 1e6, 1e17), salt, dl, sig);
        vm.prank(member);
        vm.expectRevert(Allowance.QuoteUsed.selector);
        allowance.buy(id, address(stock), 1e6, 1, _swap(address(stock), 1e6, 1e17), salt, dl, sig);
    }
}
