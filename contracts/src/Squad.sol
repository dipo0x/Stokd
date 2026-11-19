// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IBoost} from "./interfaces/IBoost.sol";
import {SwapBase} from "./SwapBase.sol";

/**
 * Squad: friends pool USDC to buy one tokenized stock in a single swap.
 *
 *   createSquad  record the stock, seats, price per seat, deadline and optional gate
 *   takeSeat     pull one seat's USDC into escrow (coverSeat: pay for a friend's seat)
 *   fill         once every seat is taken: one swap, then every member's stock goes to their own wallet
 *   refund       if it never fills, every seat is paid back, callable by anyone
 *
 * What this contract never does: let anyone, including its owner, move escrowed USDC or stock anywhere
 * but to the members who paid. The owner can only pause new squads and seats, set a ceiling on the seat
 * price while the contracts are young, and rotate the quote key (see SwapBase). Fill and refund can never
 * be paused.
 */
contract Squad is SwapBase, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        Open,
        Filled,
        Refunded
    }

    struct SquadData {
        address creator;
        address stock;
        address gate;
        uint64 deadline;
        uint64 fullAt;
        uint8 seats;
        uint8 taken;
        Status status;
        uint256 seatPrice;
        uint256 usdcIn;
        uint256 stockOut;
    }

    struct Seat {
        address payer;
        uint256 amount;
        bool taken;
    }

    /// Longest a squad can stay open.
    uint64 public constant MAX_DURATION = 30 days;
    /// After the last seat is taken, only members may fill for this long, so a stranger can't pick the
    /// swap's slippage for them. After it, anyone may fill so the squad can never get stuck.
    uint64 public constant MEMBER_FILL_WINDOW = 1 hours;
    /// A full squad that nobody filled can be refunded this long after its deadline.
    uint64 public constant STUCK_AFTER = 1 days;
    /// Squads this big can still fill, just without a boost pool (keeps boost loops bounded).
    uint8 public constant MAX_BOOST_SEATS = 32;

    IBoost public boost;
    bool public paused;
    /// Ceiling on one seat, in USDC base units, while the contracts are new. Owner can raise it.
    uint256 public maxSeatPrice = 250e6;
    uint256 public nextSquadId = 1;

    mapping(uint256 => SquadData) private _squads;
    mapping(uint256 => address[]) private _members;
    mapping(uint256 => mapping(address => Seat)) private _seat;
    /// Stock actually delivered to a member's wallet. Boost reads this to see who is still holding.
    mapping(uint256 => mapping(address => uint256)) public sharesOf;

    event SquadCreated(
        uint256 indexed squadId,
        address indexed creator,
        address indexed stock,
        uint8 seats,
        uint256 seatPrice,
        uint64 deadline,
        address gate
    );
    event SeatTaken(uint256 indexed squadId, address indexed member, address indexed payer, uint256 amount);
    event SquadFilled(uint256 indexed squadId, uint256 usdcIn, uint256 stockOut);
    event SharesSent(uint256 indexed squadId, address indexed member, uint256 shares);
    event SquadRefunded(uint256 indexed squadId);
    event PausedSet(bool paused);
    event MaxSeatPriceSet(uint256 maxSeatPrice);
    event BoostSet(address boost);

    error IsPaused();
    error BadParams();
    error NoSuchSquad();
    error NotOpen();
    error Expired();
    error SquadFull();
    error NotFull();
    error SeatAlreadyTaken();
    error NotGateHolder();
    error NotAMember();
    error TooEarly();
    error BoostNotSet();
    error TooManySeatsForBoost();

    /// What the quote key signs for a fill: the least stock the pot (and the boost) must buy, until `deadline`.
    bytes32 public constant FILL_TYPEHASH =
        keccak256("Fill(uint256 squadId,uint256 minStockOut,uint256 poolId,uint256 boostMinOut,uint64 deadline)");

    constructor(address router_, address usdc_, address owner_, address quoteSigner_)
        SwapBase(router_, usdc_)
        Ownable(owner_)
    {
        _setQuoteSigner(quoteSigner_);
    }

    // ------------------------------------------------------------------ admin (cannot touch funds)

    /// One-time link to the Boost contract.
    function setBoost(address boost_) external onlyOwner {
        require(address(boost) == address(0) && boost_ != address(0), "boost already set");
        boost = IBoost(boost_);
        emit BoostSet(boost_);
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedSet(paused_);
    }

    /// Replaces the quote key, for a key that leaked or was lost.
    function setQuoteSigner(address signer) external onlyOwner {
        _setQuoteSigner(signer);
    }

    function setMaxSeatPrice(uint256 value) external onlyOwner {
        maxSeatPrice = value;
        emit MaxSeatPriceSet(value);
    }

    // ------------------------------------------------------------------ create and join

    function createSquad(address stock, uint8 seats, uint256 seatPrice, uint64 deadline, address gate)
        external
        returns (uint256 squadId)
    {
        if (paused) revert IsPaused();
        if (
            seats == 0 || seatPrice == 0 || seatPrice > maxSeatPrice || stock.code.length == 0
                || stock == address(usdc) || deadline <= block.timestamp || deadline > block.timestamp + MAX_DURATION
        ) revert BadParams();

        squadId = nextSquadId++;
        _squads[squadId] = SquadData({
            creator: msg.sender,
            stock: stock,
            gate: gate,
            deadline: deadline,
            fullAt: 0,
            seats: seats,
            taken: 0,
            status: Status.Open,
            seatPrice: seatPrice,
            usdcIn: 0,
            stockOut: 0
        });
        emit SquadCreated(squadId, msg.sender, stock, seats, seatPrice, deadline, gate);
    }

    function takeSeat(uint256 squadId) external nonReentrant {
        _take(squadId, msg.sender, msg.sender);
    }

    /// Pays for `member`'s seat. The stock (or the refund, if it never fills) goes to `member` (payer).
    function coverSeat(uint256 squadId, address member) external nonReentrant {
        _take(squadId, member, msg.sender);
    }

    function _take(uint256 squadId, address member, address payer) private {
        if (paused) revert IsPaused();
        SquadData storage s = _squads[squadId];
        if (s.seats == 0) revert NoSuchSquad();
        if (s.status != Status.Open) revert NotOpen();
        if (block.timestamp >= s.deadline) revert Expired();
        if (s.taken >= s.seats) revert SquadFull();
        if (member == address(0)) revert BadParams();
        if (_seat[squadId][member].taken) revert SeatAlreadyTaken();
        if (s.gate != address(0) && IERC20(s.gate).balanceOf(member) == 0) revert NotGateHolder();

        _seat[squadId][member] = Seat({payer: payer, amount: s.seatPrice, taken: true});
        _members[squadId].push(member);
        s.taken += 1;
        if (s.taken == s.seats) s.fullAt = uint64(block.timestamp);

        usdc.safeTransferFrom(payer, address(this), s.seatPrice);
        emit SeatTaken(squadId, member, payer, s.seatPrice);
    }

    // ------------------------------------------------------------------ fill

    /**
     * Buys the stock with everyone's USDC in one swap and sends each member their share.
     *
     * @param swapData      Router calldata from Velora's API, with this contract as the beneficiary.
     * @param minStockOut   The swap must return at least this much: an honest quote less 1%, signed by the quote key.
     * @param poolId        A Boost pool to claim bonus stock from, or 0 for none.
     * @param boostSwapData Router calldata for the bonus buy (ignored when poolId is 0).
     * @param boostMinOut   Minimum bonus stock from that swap (signed with the rest).
     * @param deadline      When the signed quote stops being valid.
     * @param signature     The quote key's EIP-712 signature over Fill(squadId, minStockOut, poolId, boostMinOut, deadline).
     */
    function fill(
        uint256 squadId,
        bytes calldata swapData,
        uint256 minStockOut,
        uint256 poolId,
        bytes calldata boostSwapData,
        uint256 boostMinOut,
        uint64 deadline,
        bytes calldata signature
    ) external nonReentrant {
        _checkQuote(_fillHash(squadId, minStockOut, poolId, boostMinOut, deadline), deadline, signature);
        _fillMain(squadId, swapData, minStockOut);
        if (poolId != 0) _claimBoost(squadId, poolId, boostSwapData, boostMinOut);
    }

    function _fillHash(uint256 squadId, uint256 minStockOut, uint256 poolId, uint256 boostMinOut, uint64 deadline)
        private
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(FILL_TYPEHASH, squadId, minStockOut, poolId, boostMinOut, deadline));
    }

    function _fillMain(uint256 squadId, bytes calldata swapData, uint256 minStockOut) private {
        SquadData storage s = _squads[squadId];
        if (s.seats == 0) revert NoSuchSquad();
        if (s.status != Status.Open) revert NotOpen();
        if (s.taken != s.seats) revert NotFull();
        if (!_seat[squadId][msg.sender].taken && block.timestamp < s.fullAt + MEMBER_FILL_WINDOW) {
            revert NotAMember();
        }

        // Effects first: the squad is Filled before any external call.
        uint256 total = s.seatPrice * s.seats;
        s.status = Status.Filled;
        s.usdcIn = total;

        uint256 out = _swapUsdcFor(s.stock, total, minStockOut, swapData);
        s.stockOut = out;
        emit SquadFilled(squadId, total, out);

        _split(squadId, s.stock, out, total);
    }

    function _claimBoost(uint256 squadId, uint256 poolId, bytes calldata swapData, uint256 minOut) private {
        if (address(boost) == address(0)) revert BoostNotSet();
        SquadData storage s = _squads[squadId];
        if (s.seats > MAX_BOOST_SEATS) revert TooManySeatsForBoost();
        boost.claimFor(poolId, squadId, s.stock, _members[squadId], s.seatPrice, swapData, minOut);
    }

    /// Pro rata to what each member's seat cost; the last member takes the rounding dust.
    function _split(uint256 squadId, address stock, uint256 out, uint256 total) private {
        address[] storage members = _members[squadId];
        uint256 n = members.length;
        uint256 given;
        for (uint256 i = 0; i < n; i++) {
            address m = members[i];
            uint256 share = i == n - 1 ? out - given : (out * _seat[squadId][m].amount) / total;
            given += share;
            if (_push(stock, m, share)) {
                sharesOf[squadId][m] = share;
                emit SharesSent(squadId, m, share);
            }
        }
    }

    // ------------------------------------------------------------------ refund

    /**
     * Pays every seat back to whoever paid for it. Callable by anyone, by design: a squad that
     * doesn't fill can't trap money even if Stokd's backend is down.
     */
    function refund(uint256 squadId) external nonReentrant {
        SquadData storage s = _squads[squadId];
        if (s.seats == 0) revert NoSuchSquad();
        if (s.status != Status.Open) revert NotOpen();
        bool unfilled = s.taken < s.seats && block.timestamp > s.deadline;
        bool stuck = s.taken == s.seats && block.timestamp > s.deadline + STUCK_AFTER;
        if (!unfilled && !stuck) revert TooEarly();

        s.status = Status.Refunded;
        address[] storage members = _members[squadId];
        for (uint256 i = 0; i < members.length; i++) {
            Seat storage seat = _seat[squadId][members[i]];
            _push(address(usdc), seat.payer, seat.amount);
        }
        emit SquadRefunded(squadId);
    }

    // ------------------------------------------------------------------ views

    function getSquad(uint256 squadId) external view returns (SquadData memory) {
        return _squads[squadId];
    }

    function membersOf(uint256 squadId) external view returns (address[] memory) {
        return _members[squadId];
    }

    function seatOf(uint256 squadId, address member) external view returns (Seat memory) {
        return _seat[squadId][member];
    }
}
