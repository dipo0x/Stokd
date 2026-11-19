// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {SwapBase} from "./SwapBase.sol";

/**
 * Allowance: one person funds another with USDC and sets the rules for spending it on tokenized stock.
 *
 *   open       the sponsor deposits USDC for a member and sets a weekly cap, a per-buy cap and an allowed list
 *   buy        inside the rules the member swaps USDC for stock on their own; the stock goes to their wallet
 *   request    outside the rules the member asks; approve (sponsor) runs the buy, decline turns it down
 *   withdraw   the sponsor takes USDC back; close takes it all back and ends the grant
 *
 * What this contract never does: send stock to anyone but the member, or USDC to anyone but the sponsor.
 * The owner can only pause new grants, top-ups, buys, requests and approvals. Withdrawals, closing,
 * declining, cancelling and claiming parked payouts can never be paused.
 */
contract Allowance is SwapBase, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Grant {
        address sponsor;
        address member;
        uint256 balance;
        uint256 weeklyCap;
        uint256 perBuyCap;
        uint64 weekStart;
        uint256 spentThisWeek;
        bool allowAll;
        bool closed;
    }

    struct Request {
        uint256 grantId;
        address stock;
        uint256 amount;
        uint8 status;
    }

    uint64 public constant WEEK = 7 days;

    uint8 public constant PENDING = 0;
    uint8 public constant APPROVED = 1;
    uint8 public constant DECLINED = 2;
    uint8 public constant CANCELLED = 3;

    bool public paused;
    uint256 public nextGrantId = 1;
    uint256 public nextRequestId = 1;

    mapping(uint256 => Grant) private _grants;
    mapping(uint256 => Request) private _requests;
    mapping(uint256 => address[]) private _allowedList;
    mapping(uint256 => mapping(address => bool)) private _allowed;

    event GrantOpened(
        uint256 indexed grantId,
        address indexed sponsor,
        address indexed member,
        uint256 deposit,
        uint256 weeklyCap,
        uint256 perBuyCap,
        bool allowAll
    );
    event GrantToppedUp(uint256 indexed grantId, uint256 amount);
    event RulesSet(uint256 indexed grantId, uint256 weeklyCap, uint256 perBuyCap, bool allowAll);
    event StockAllowed(uint256 indexed grantId, address indexed stock, bool allowed);
    event Bought(
        uint256 indexed grantId,
        address indexed member,
        address indexed stock,
        uint256 usdcIn,
        uint256 stockOut,
        uint256 requestId
    );
    event Requested(
        uint256 indexed requestId,
        uint256 indexed grantId,
        address indexed member,
        address stock,
        uint256 amount
    );
    event RequestResolved(uint256 indexed requestId, uint256 indexed grantId, uint8 status);
    event GrantWithdrawn(uint256 indexed grantId, uint256 amount);
    event GrantClosed(uint256 indexed grantId);
    event PausedSet(bool paused);

    error IsPaused();
    error BadParams();
    error NoSuchGrant();
    error NotSponsor();
    error NotMember();
    error GrantIsClosed();
    error InsufficientBalance();
    error OverWeeklyCap();
    error OverBuyCap();
    error StockNotAllowed();
    error NoSuchRequest();
    error NotPending();
    error QuoteUsed();

    /// What the quote key signs for a member's buy: this grant, this stock, this amount, at least `minOut`.
    bytes32 public constant BUY_TYPEHASH =
        keccak256("Buy(uint256 grantId,address stock,uint256 amount,uint256 minOut,uint256 salt,uint64 deadline)");
    /// Each signed buy quote works once.
    mapping(bytes32 => bool) public quoteUsed;

    constructor(address router_, address usdc_, address owner_, address quoteSigner_)
        SwapBase(router_, usdc_)
        Ownable(owner_)
    {
        _setQuoteSigner(quoteSigner_);
    }

    /// Replaces the quote key, for a key that leaked or was lost.
    function setQuoteSigner(address signer) external onlyOwner {
        _setQuoteSigner(signer);
    }

    // ------------------------------------------------------------------ admin (cannot touch funds)

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedSet(paused_);
    }

    // ------------------------------------------------------------------ sponsor

    /// Opens a grant for `member`. An empty `allowed` list means any stock passes. `deposit` may be 0.
    function open(
        address member,
        uint256 deposit,
        uint256 weeklyCap,
        uint256 perBuyCap,
        address[] calldata allowed
    ) external nonReentrant returns (uint256 grantId) {
        if (paused) revert IsPaused();
        if (member == address(0)) revert BadParams();

        grantId = nextGrantId++;
        bool allowAll = allowed.length == 0;
        _grants[grantId] = Grant({
            sponsor: msg.sender,
            member: member,
            balance: deposit,
            weeklyCap: weeklyCap,
            perBuyCap: perBuyCap,
            weekStart: uint64(block.timestamp),
            spentThisWeek: 0,
            allowAll: allowAll,
            closed: false
        });
        _addAllowed(grantId, allowed, new address[](0));

        if (deposit > 0) usdc.safeTransferFrom(msg.sender, address(this), deposit);
        emit GrantOpened(grantId, msg.sender, member, deposit, weeklyCap, perBuyCap, allowAll);
    }

    function topUp(uint256 grantId, uint256 amount) external nonReentrant {
        if (paused) revert IsPaused();
        Grant storage g = _sponsorGrant(grantId);
        if (g.closed) revert GrantIsClosed();
        if (amount == 0) revert BadParams();

        g.balance += amount;
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        emit GrantToppedUp(grantId, amount);
    }

    /// Replaces the rules and the allowed set. Emits StockAllowed(…, false) for every stock dropped and
    /// (…, true) for every stock added; stocks kept get no event.
    function setRules(
        uint256 grantId,
        uint256 weeklyCap,
        uint256 perBuyCap,
        address[] calldata allowed,
        bool allowAll
    ) external {
        Grant storage g = _sponsorGrant(grantId);
        if (g.closed) revert GrantIsClosed();

        g.weeklyCap = weeklyCap;
        g.perBuyCap = perBuyCap;
        g.allowAll = allowAll;

        address[] memory old = _allowedList[grantId];
        for (uint256 i = 0; i < old.length; i++) {
            _allowed[grantId][old[i]] = false;
        }
        delete _allowedList[grantId];
        _addAllowed(grantId, allowed, old);
        for (uint256 i = 0; i < old.length; i++) {
            if (!_allowed[grantId][old[i]]) emit StockAllowed(grantId, old[i], false);
        }
        emit RulesSet(grantId, weeklyCap, perBuyCap, allowAll);
    }

    function _addAllowed(uint256 grantId, address[] calldata allowed, address[] memory old) private {
        for (uint256 i = 0; i < allowed.length; i++) {
            address stock = allowed[i];
            if (stock == address(0) || _allowed[grantId][stock]) revert BadParams();
            _allowed[grantId][stock] = true;
            _allowedList[grantId].push(stock);
            if (!_contains(old, stock)) emit StockAllowed(grantId, stock, true);
        }
    }

    function _contains(address[] memory list, address who) private pure returns (bool) {
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i] == who) return true;
        }
        return false;
    }

    /// Runs the buy a member asked for. Skips the caps, never the balance.
    function approve(uint256 requestId, uint256 minOut, bytes calldata swapData) external nonReentrant {
        if (paused) revert IsPaused();
        Request storage r = _requests[requestId];
        if (r.grantId == 0) revert NoSuchRequest();
        Grant storage g = _grants[r.grantId];
        if (msg.sender != g.sponsor) revert NotSponsor();
        if (r.status != PENDING) revert NotPending();
        if (g.closed) revert GrantIsClosed();
        if (g.balance < r.amount) revert InsufficientBalance();

        // Effects first: the request is approved and the balance spent before any external call.
        r.status = APPROVED;
        g.balance -= r.amount;
        emit RequestResolved(requestId, r.grantId, APPROVED);

        uint256 out = _swapUsdcFor(r.stock, r.amount, minOut, swapData);
        _push(r.stock, g.member, out);
        emit Bought(r.grantId, g.member, r.stock, r.amount, out, requestId);
    }

    function decline(uint256 requestId) external {
        Request storage r = _requests[requestId];
        if (r.grantId == 0) revert NoSuchRequest();
        if (msg.sender != _grants[r.grantId].sponsor) revert NotSponsor();
        if (r.status != PENDING) revert NotPending();
        r.status = DECLINED;
        emit RequestResolved(requestId, r.grantId, DECLINED);
    }

    function withdraw(uint256 grantId, uint256 amount) external nonReentrant {
        Grant storage g = _sponsorGrant(grantId);
        if (amount == 0) revert BadParams();
        if (g.balance < amount) revert InsufficientBalance();
        g.balance -= amount;
        usdc.safeTransfer(g.sponsor, amount);
        emit GrantWithdrawn(grantId, amount);
    }

    /// Returns the whole balance to the sponsor and ends the grant. Pending requests can no longer be
    /// approved; they stay pending on-chain until the member cancels or the sponsor declines them.
    function close(uint256 grantId) external nonReentrant {
        Grant storage g = _sponsorGrant(grantId);
        if (g.closed) revert GrantIsClosed();
        uint256 amount = g.balance;
        g.closed = true;
        g.balance = 0;
        if (amount > 0) {
            usdc.safeTransfer(g.sponsor, amount);
            emit GrantWithdrawn(grantId, amount);
        }
        emit GrantClosed(grantId);
    }

    // ------------------------------------------------------------------ member

    /**
     * Buys `amount` USDC of `stock` inside the rules and sends it to the member's wallet.
     *
     * @param swapData  Router calldata from Velora's API, with this contract as the beneficiary.
     * @param minOut    The swap must return at least this much: an honest quote less 1%, signed by the quote key.
     *                  The member spends the sponsor's money, so they don't get to set the price.
     * @param salt      Random per quote, so two identical buys in the same second are still two quotes.
     * @param deadline  When the signed quote stops being valid.
     * @param signature The quote key's EIP-712 signature over Buy(grantId, stock, amount, minOut, salt, deadline).
     */
    function buy(
        uint256 grantId,
        address stock,
        uint256 amount,
        uint256 minOut,
        bytes calldata swapData,
        uint256 salt,
        uint64 deadline,
        bytes calldata signature
    ) external nonReentrant {
        if (paused) revert IsPaused();
        _useBuyQuote(keccak256(abi.encode(BUY_TYPEHASH, grantId, stock, amount, minOut, salt, deadline)), deadline, signature);
        Grant storage g = _memberGrant(grantId);
        if (g.closed) revert GrantIsClosed();
        _checkStock(stock, amount);
        if (!g.allowAll && !_allowed[grantId][stock]) revert StockNotAllowed();
        if (g.balance < amount) revert InsufficientBalance();
        if (g.perBuyCap != 0 && amount > g.perBuyCap) revert OverBuyCap();

        if (block.timestamp >= g.weekStart + WEEK) {
            g.weekStart = uint64(block.timestamp);
            g.spentThisWeek = 0;
        }
        if (g.weeklyCap != 0 && g.spentThisWeek + amount > g.weeklyCap) revert OverWeeklyCap();

        // Effects first: the balance and the week's spend move before any external call.
        g.balance -= amount;
        g.spentThisWeek += amount;

        uint256 out = _swapUsdcFor(stock, amount, minOut, swapData);
        _push(stock, g.member, out);
        emit Bought(grantId, g.member, stock, amount, out, 0);
    }

    /// Checks the quote key signed this buy and spends the quote, so it can't be used twice.
    function _useBuyQuote(bytes32 structHash, uint64 deadline, bytes calldata signature) private {
        bytes32 digest = _checkQuote(structHash, deadline, signature);
        if (quoteUsed[digest]) revert QuoteUsed();
        quoteUsed[digest] = true;
    }

    /// Asks the sponsor for a buy outside the rules. Nothing moves until they approve.
    function request(uint256 grantId, address stock, uint256 amount) external returns (uint256 requestId) {
        if (paused) revert IsPaused();
        Grant storage g = _memberGrant(grantId);
        if (g.closed) revert GrantIsClosed();
        _checkStock(stock, amount);

        requestId = nextRequestId++;
        _requests[requestId] = Request({grantId: grantId, stock: stock, amount: amount, status: PENDING});
        emit Requested(requestId, grantId, g.member, stock, amount);
    }

    function cancel(uint256 requestId) external {
        Request storage r = _requests[requestId];
        if (r.grantId == 0) revert NoSuchRequest();
        if (msg.sender != _grants[r.grantId].member) revert NotMember();
        if (r.status != PENDING) revert NotPending();
        r.status = CANCELLED;
        emit RequestResolved(requestId, r.grantId, CANCELLED);
    }

    // ------------------------------------------------------------------ internals

    function _sponsorGrant(uint256 grantId) private view returns (Grant storage g) {
        g = _grants[grantId];
        if (g.sponsor == address(0)) revert NoSuchGrant();
        if (msg.sender != g.sponsor) revert NotSponsor();
    }

    function _memberGrant(uint256 grantId) private view returns (Grant storage g) {
        g = _grants[grantId];
        if (g.sponsor == address(0)) revert NoSuchGrant();
        if (msg.sender != g.member) revert NotMember();
    }

    function _checkStock(address stock, uint256 amount) private view {
        if (amount == 0 || stock.code.length == 0 || stock == address(usdc)) revert BadParams();
    }

    // ------------------------------------------------------------------ views

    function getGrant(uint256 grantId) external view returns (Grant memory) {
        return _grants[grantId];
    }

    function getRequest(uint256 requestId) external view returns (Request memory) {
        return _requests[requestId];
    }

    function allowedOf(uint256 grantId) external view returns (address[] memory) {
        return _allowedList[grantId];
    }

    function isAllowed(uint256 grantId, address stock) external view returns (bool) {
        Grant storage g = _grants[grantId];
        return g.allowAll || _allowed[grantId][stock];
    }

    /// USDC the member may still spend this week without approval, with the 7-day reset applied.
    function remainingThisWeek(uint256 grantId) external view returns (uint256) {
        Grant storage g = _grants[grantId];
        if (g.weeklyCap == 0) return type(uint256).max;
        if (block.timestamp >= g.weekStart + WEEK) return g.weeklyCap;
        return g.spentThisWeek >= g.weeklyCap ? 0 : g.weeklyCap - g.spentThisWeek;
    }
}
