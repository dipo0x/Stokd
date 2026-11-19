// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

import {Quotes} from "./Quotes.sol";

import {Squad} from "../src/Squad.sol";
import {SwapBase} from "../src/SwapBase.sol";
import {MockRouter, MockToken} from "./Mocks.sol";

contract SquadTest is Quotes {
    Squad squad;
    MockToken usdc;
    MockToken stock;
    MockRouter router;

    address owner = makeAddr("owner");
    address[5] u;
    uint256 constant PRICE = 10e6;
    uint256 id;

    function setUp() public {
        usdc = new MockToken("USDC", 6);
        stock = new MockToken("NVDAc", 18);
        router = new MockRouter();
        squad = new Squad(address(router), address(usdc), owner, _quoteSigner());
        stock.mint(address(router), 1_000_000e18);
        for (uint256 i = 0; i < 5; i++) {
            u[i] = makeAddr(string.concat("user", vm.toString(i)));
            usdc.mint(u[i], 1_000e6);
            vm.prank(u[i]);
            usdc.approve(address(squad), type(uint256).max);
        }
        vm.prank(u[0]);
        id = squad.createSquad(address(stock), 5, PRICE, uint64(block.timestamp + 1 days), address(0));
    }

    function _swap(uint256 amountIn, uint256 amountOut) internal view returns (bytes memory) {
        return abi.encodeCall(MockRouter.swap, (address(usdc), amountIn, address(stock), amountOut, address(squad)));
    }

    function _fillUp() internal {
        for (uint256 i = 0; i < 5; i++) {
            vm.prank(u[i]);
            squad.takeSeat(id);
        }
    }

    function _fill(address who, uint256 out, uint256 minOut) internal {
        vm.prank(who);
        squad.fill(id, _swap(5 * PRICE, out), minOut, 0, "", 0, _dl(), _fillSig(address(squad), id, minOut, 0, 0));
    }

    // ---------------------------------------------------------------- create

    function test_create_validates() public {
        uint64 dl = uint64(block.timestamp + 1 days);
        vm.expectRevert(Squad.BadParams.selector);
        squad.createSquad(address(stock), 0, PRICE, dl, address(0));
        vm.expectRevert(Squad.BadParams.selector);
        squad.createSquad(address(stock), 5, 0, dl, address(0));
        vm.expectRevert(Squad.BadParams.selector);
        squad.createSquad(address(stock), 5, 251e6, dl, address(0)); // over the seat ceiling
        vm.expectRevert(Squad.BadParams.selector);
        squad.createSquad(address(0xBEEF), 5, PRICE, dl, address(0)); // not a contract
        vm.expectRevert(Squad.BadParams.selector);
        squad.createSquad(address(usdc), 5, PRICE, dl, address(0)); // can't buy USDC with USDC
        vm.expectRevert(Squad.BadParams.selector);
        squad.createSquad(address(stock), 5, PRICE, uint64(block.timestamp), address(0));
        vm.expectRevert(Squad.BadParams.selector);
        squad.createSquad(address(stock), 5, PRICE, uint64(block.timestamp + 31 days), address(0));
    }

    function test_create_emitsEvent() public {
        uint64 dl = uint64(block.timestamp + 2 days);
        vm.expectEmit(true, true, true, true);
        emit Squad.SquadCreated(2, u[1], address(stock), 3, PRICE, dl, address(0));
        vm.prank(u[1]);
        assertEq(squad.createSquad(address(stock), 3, PRICE, dl, address(0)), 2);
    }

    // ---------------------------------------------------------------- seats

    function test_takeSeat_escrowsUsdc() public {
        vm.expectEmit(true, true, true, true);
        emit Squad.SeatTaken(id, u[1], u[1], PRICE);
        vm.prank(u[1]);
        squad.takeSeat(id);
        assertEq(usdc.balanceOf(address(squad)), PRICE);
        assertEq(usdc.balanceOf(u[1]), 1_000e6 - PRICE);
        assertEq(squad.getSquad(id).taken, 1);
    }

    function test_takeSeat_twiceReverts() public {
        vm.startPrank(u[1]);
        squad.takeSeat(id);
        vm.expectRevert(Squad.SeatAlreadyTaken.selector);
        squad.takeSeat(id);
        vm.stopPrank();
    }

    function test_takeSeat_fullAndExpiredRevert() public {
        _fillUp();
        address extra = makeAddr("extra");
        usdc.mint(extra, PRICE);
        vm.startPrank(extra);
        usdc.approve(address(squad), PRICE);
        vm.expectRevert(Squad.SquadFull.selector);
        squad.takeSeat(id);
        vm.stopPrank();

        vm.prank(u[0]);
        uint256 id2 = squad.createSquad(address(stock), 5, PRICE, uint64(block.timestamp + 1 hours), address(0));
        vm.warp(block.timestamp + 1 hours);
        vm.prank(u[1]);
        vm.expectRevert(Squad.Expired.selector);
        squad.takeSeat(id2);
    }

    function test_coverSeat_payerPaysMemberHoldsSeat() public {
        address friend = makeAddr("friend");
        vm.expectEmit(true, true, true, true);
        emit Squad.SeatTaken(id, friend, u[1], PRICE);
        vm.prank(u[1]);
        squad.coverSeat(id, friend);
        assertEq(squad.seatOf(id, friend).payer, u[1]);
        assertEq(usdc.balanceOf(u[1]), 1_000e6 - PRICE);
    }

    function test_gate_requiresHoldingToken() public {
        MockToken gate = new MockToken("MEME", 18);
        vm.prank(u[0]);
        uint256 gated = squad.createSquad(address(stock), 2, PRICE, uint64(block.timestamp + 1 days), address(gate));
        vm.prank(u[1]);
        vm.expectRevert(Squad.NotGateHolder.selector);
        squad.takeSeat(gated);
        gate.mint(u[1], 1);
        vm.prank(u[1]);
        squad.takeSeat(gated);
    }

    // ---------------------------------------------------------------- fill

    function test_fill_splitsProRata_toMemberWallets() public {
        _fillUp();
        _fill(u[2], 100e18, 99e18);
        for (uint256 i = 0; i < 5; i++) {
            assertEq(stock.balanceOf(u[i]), 20e18);
            assertEq(squad.sharesOf(id, u[i]), 20e18);
        }
        assertEq(stock.balanceOf(address(squad)), 0);
        assertEq(usdc.balanceOf(address(squad)), 0);
        assertEq(uint8(squad.getSquad(id).status), uint8(Squad.Status.Filled));
        assertEq(squad.getSquad(id).stockOut, 100e18);
    }

    function test_fill_roundingDustGoesToLastMember() public {
        _fillUp();
        _fill(u[0], 100e18 + 3, 1);
        uint256 sum;
        for (uint256 i = 0; i < 5; i++) {
            sum += stock.balanceOf(u[i]);
        }
        assertEq(sum, 100e18 + 3);
        assertEq(stock.balanceOf(address(squad)), 0);
    }

    function test_fill_splitFollowsWhoPaid() public {
        // two seats: a member covers a friend, shares still follow seat amounts (equal), to the member wallets
        vm.prank(u[0]);
        uint256 two = squad.createSquad(address(stock), 2, PRICE, uint64(block.timestamp + 1 days), address(0));
        address friend = makeAddr("friend");
        vm.prank(u[1]);
        squad.coverSeat(two, friend);
        vm.prank(u[1]);
        squad.takeSeat(two);
        vm.prank(u[1]);
        squad.fill(two, _swap(2 * PRICE, 10e18), 10e18, 0, "", 0, _dl(), _fillSig(address(squad), two, 10e18, 0, 0));
        assertEq(stock.balanceOf(friend), 5e18);
        assertEq(stock.balanceOf(u[1]), 5e18);
    }

    function test_fill_revertsBelowMinOut() public {
        _fillUp();
        vm.prank(u[0]);
        vm.expectRevert(SwapBase.SwapTooLittleOut.selector);
        squad.fill(id, _swap(5 * PRICE, 90e18), 99e18, 0, "", 0, _dl(), _fillSig(address(squad), id, 99e18, 0, 0));
    }

    function test_fill_revertsOnZeroMinOut() public {
        _fillUp();
        vm.prank(u[0]);
        vm.expectRevert(SwapBase.SwapTooLittleOut.selector);
        squad.fill(id, _swap(5 * PRICE, 100e18), 0, 0, "", 0, _dl(), _fillSig(address(squad), id, 0, 0, 0));
    }

    function test_fill_revertsIfSwapSpendsWrongAmount() public {
        _fillUp();
        vm.prank(u[0]);
        vm.expectRevert(SwapBase.SwapSpentWrongAmount.selector);
        squad.fill(id, _swap(4 * PRICE, 100e18), 1, 0, "", 0, _dl(), _fillSig(address(squad), id, 1, 0, 0));
    }

    function test_fill_revertsIfOutputGoesElsewhere() public {
        _fillUp();
        bytes memory bad =
            abi.encodeCall(MockRouter.swap, (address(usdc), 5 * PRICE, address(stock), 100e18, makeAddr("thief")));
        vm.prank(u[0]);
        vm.expectRevert(SwapBase.SwapTooLittleOut.selector);
        squad.fill(id, bad, 1, 0, "", 0, _dl(), _fillSig(address(squad), id, 1, 0, 0));
        // and the failed fill left nothing half done
        assertEq(uint8(squad.getSquad(id).status), uint8(Squad.Status.Open));
        assertEq(usdc.balanceOf(address(squad)), 5 * PRICE);
    }

    function test_fill_onlyMembersFirst_thenAnyone() public {
        _fillUp();
        address stranger = makeAddr("stranger");
        vm.prank(stranger);
        vm.expectRevert(Squad.NotAMember.selector);
        squad.fill(id, _swap(5 * PRICE, 100e18), 1, 0, "", 0, _dl(), _fillSig(address(squad), id, 1, 0, 0));

        vm.warp(block.timestamp + 1 hours);
        vm.prank(stranger);
        squad.fill(id, _swap(5 * PRICE, 100e18), 1, 0, "", 0, _dl(), _fillSig(address(squad), id, 1, 0, 0));
        assertEq(stock.balanceOf(u[0]), 20e18);
    }

    function test_fill_notFullReverts() public {
        vm.prank(u[1]);
        squad.takeSeat(id);
        vm.prank(u[1]);
        vm.expectRevert(Squad.NotFull.selector);
        squad.fill(id, _swap(PRICE, 1e18), 1, 0, "", 0, _dl(), _fillSig(address(squad), id, 1, 0, 0));
    }

    function test_fill_twiceReverts() public {
        _fillUp();
        _fill(u[0], 100e18, 1);
        vm.prank(u[0]);
        vm.expectRevert(Squad.NotOpen.selector);
        squad.fill(id, _swap(5 * PRICE, 100e18), 1, 0, "", 0, _dl(), _fillSig(address(squad), id, 1, 0, 0));
    }

    function test_fill_stockRefusingAWallet_parksShare_andOthersStillPaid() public {
        _fillUp();
        stock.setBlocked(u[3], true);
        _fill(u[0], 100e18, 1);
        assertEq(stock.balanceOf(u[3]), 0);
        assertEq(squad.owed(address(stock), u[3]), 20e18);
        assertEq(stock.balanceOf(u[4]), 20e18);

        stock.setBlocked(u[3], false);
        vm.prank(u[3]);
        squad.claimOwed(address(stock));
        assertEq(stock.balanceOf(u[3]), 20e18);
    }

    function test_solo_isASquadOfOne() public {
        vm.prank(u[0]);
        uint256 solo = squad.createSquad(address(stock), 1, PRICE, uint64(block.timestamp + 1 days), address(0));
        vm.startPrank(u[0]);
        squad.takeSeat(solo);
        squad.fill(solo, _swap(PRICE, 1e18), 1e18, 0, "", 0, _dl(), _fillSig(address(squad), solo, 1e18, 0, 0));
        vm.stopPrank();
        assertEq(stock.balanceOf(u[0]), 1e18);
    }

    // ---------------------------------------------------------------- signed price floor

    /// The attack this guards against: the member who fills picks a 1-wei floor and routes the pot through a
    /// pool they control. Without the quote key's signature on that floor, the fill doesn't run.
    function test_fill_memberCannotPickTheirOwnFloor() public {
        _fillUp();
        bytes memory honest = _fillSig(address(squad), id, 99e18, 0, 0);
        uint64 dl = _dl();
        vm.prank(u[4]);
        vm.expectRevert(SwapBase.BadQuote.selector);
        squad.fill(id, _swap(5 * PRICE, 1), 1, 0, "", 0, dl, honest);
        assertEq(usdc.balanceOf(address(squad)), 5 * PRICE);
    }

    function test_fill_signedFloorIsEnforced() public {
        _fillUp();
        bytes memory sig = _fillSig(address(squad), id, 99e18, 0, 0);
        uint64 dl = _dl();
        vm.prank(u[0]);
        vm.expectRevert(SwapBase.SwapTooLittleOut.selector);
        squad.fill(id, _swap(5 * PRICE, 50e18), 99e18, 0, "", 0, dl, sig);
    }

    function test_fill_rejectsAStrangersKey() public {
        _fillUp();
        uint64 dl = _dl();
        bytes memory forged = _signWith(
            0xBAD, address(squad), keccak256(abi.encode(FILL_TYPEHASH, id, uint256(1), uint256(0), uint256(0), dl))
        );
        vm.prank(u[0]);
        vm.expectRevert(SwapBase.BadQuote.selector);
        squad.fill(id, _swap(5 * PRICE, 100e18), 1, 0, "", 0, dl, forged);
    }

    function test_fill_quoteForAnotherSquadDoesNotWork() public {
        _fillUp();
        bytes memory other = _fillSig(address(squad), id + 1, 1, 0, 0);
        uint64 dl = _dl();
        vm.prank(u[0]);
        vm.expectRevert(SwapBase.BadQuote.selector);
        squad.fill(id, _swap(5 * PRICE, 100e18), 1, 0, "", 0, dl, other);
    }

    function test_fill_expiredOrOverlongQuotesFail() public {
        _fillUp();
        bytes memory sig = _fillSig(address(squad), id, 1, 0, 0);
        uint64 dl = _dl();
        vm.warp(block.timestamp + 6 minutes);
        vm.prank(u[0]);
        vm.expectRevert(SwapBase.QuoteExpired.selector);
        squad.fill(id, _swap(5 * PRICE, 100e18), 1, 0, "", 0, dl, sig);

        // A deadline further out than MAX_QUOTE_LIFE is refused even with a good signature.
        uint64 far = uint64(block.timestamp + 1 days);
        bytes memory long = _signWith(
            QUOTE_KEY, address(squad), keccak256(abi.encode(FILL_TYPEHASH, id, uint256(1), uint256(0), uint256(0), far))
        );
        vm.prank(u[0]);
        vm.expectRevert(SwapBase.QuoteExpired.selector);
        squad.fill(id, _swap(5 * PRICE, 100e18), 1, 0, "", 0, far, long);
    }

    function test_quoteSigner_onlyOwnerRotates_andOldKeyStopsWorking() public {
        vm.prank(u[0]);
        vm.expectRevert();
        squad.setQuoteSigner(u[0]);

        _fillUp();
        bytes memory oldSig = _fillSig(address(squad), id, 1, 0, 0);
        uint64 dl = _dl();
        vm.prank(owner);
        squad.setQuoteSigner(vm.addr(0xC0FFEE));
        vm.prank(u[0]);
        vm.expectRevert(SwapBase.BadQuote.selector);
        squad.fill(id, _swap(5 * PRICE, 100e18), 1, 0, "", 0, dl, oldSig);
    }

    function test_refund_stillWorksWithNoQuoteKeyAvailable() public {
        _fillUp();
        // Nobody can get a quote signed: the full squad still pays everyone back once stuck.
        vm.warp(block.timestamp + 1 days + 1 days + 1);
        squad.refund(id);
        assertEq(usdc.balanceOf(u[0]), 1_000e6);
    }

    // ---------------------------------------------------------------- refund

    function test_refund_afterDeadline_paysEveryPayerBack() public {
        vm.prank(u[1]);
        squad.takeSeat(id);
        address friend = makeAddr("friend");
        vm.prank(u[2]);
        squad.coverSeat(id, friend);

        vm.warp(block.timestamp + 1 days + 1);
        address anyone = makeAddr("anyone");
        vm.prank(anyone);
        squad.refund(id);

        assertEq(usdc.balanceOf(u[1]), 1_000e6);
        assertEq(usdc.balanceOf(u[2]), 1_000e6); // the payer, not the friend, gets it back
        assertEq(usdc.balanceOf(friend), 0);
        assertEq(usdc.balanceOf(address(squad)), 0);
        assertEq(uint8(squad.getSquad(id).status), uint8(Squad.Status.Refunded));
    }

    function test_refund_tooEarlyReverts() public {
        vm.prank(u[1]);
        squad.takeSeat(id);
        vm.expectRevert(Squad.TooEarly.selector);
        squad.refund(id);
    }

    function test_refund_fullSquadOnlyAfterStuckWindow() public {
        _fillUp();
        vm.warp(block.timestamp + 1 days + 1);
        vm.expectRevert(Squad.TooEarly.selector);
        squad.refund(id);
        vm.warp(block.timestamp + 1 days + 1);
        squad.refund(id);
        assertEq(usdc.balanceOf(u[0]), 1_000e6);
    }

    function test_refund_cannotRunTwice_orAfterFill() public {
        vm.warp(block.timestamp + 1 days + 1);
        squad.refund(id);
        vm.expectRevert(Squad.NotOpen.selector);
        squad.refund(id);
    }

    function test_refund_blockedPayer_parksAndOthersStillRefunded() public {
        vm.prank(u[1]);
        squad.takeSeat(id);
        vm.prank(u[2]);
        squad.takeSeat(id);
        usdc.setBlocked(u[1], true); // e.g. a USDC blacklist
        vm.warp(block.timestamp + 1 days + 1);
        squad.refund(id);
        assertEq(usdc.balanceOf(u[2]), 1_000e6);
        assertEq(squad.owed(address(usdc), u[1]), PRICE);
        usdc.setBlocked(u[1], false);
        vm.prank(u[1]);
        squad.claimOwed(address(usdc));
        assertEq(usdc.balanceOf(u[1]), 1_000e6);
    }

    // ---------------------------------------------------------------- admin can't touch money

    function test_pause_stopsNewSquadsAndSeats_notFillOrRefund() public {
        _fillUp();
        vm.prank(owner);
        squad.setPaused(true);

        vm.expectRevert(Squad.IsPaused.selector);
        squad.createSquad(address(stock), 5, PRICE, uint64(block.timestamp + 1 days), address(0));
        _fill(u[0], 100e18, 1); // fill still works while paused
        assertEq(stock.balanceOf(u[0]), 20e18);
    }

    function test_onlyOwnerAdmin() public {
        vm.expectRevert();
        squad.setPaused(true);
        vm.expectRevert();
        squad.setMaxSeatPrice(1);
        vm.expectRevert();
        squad.setBoost(address(1));
    }

    function test_boostCanOnlyBeSetOnce() public {
        vm.startPrank(owner);
        squad.setBoost(address(1));
        vm.expectRevert();
        squad.setBoost(address(2));
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- fuzz

    function testFuzz_splitConservesStock(uint96 out) public {
        out = uint96(bound(out, 5, 1_000_000e18));
        _fillUp();
        _fill(u[0], out, 1);
        uint256 sum;
        for (uint256 i = 0; i < 5; i++) {
            sum += stock.balanceOf(u[i]);
        }
        assertEq(sum, out);
        assertEq(stock.balanceOf(address(squad)), 0);
    }
}
