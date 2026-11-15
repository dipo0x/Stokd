// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IBoost} from "./interfaces/IBoost.sol";
import {ISquad} from "./interfaces/ISquad.sol";
import {SwapBase} from "./SwapBase.sol";

/**
 * Boost: a sponsor funds a pool, and every seat in a qualifying squad earns bonus stock on top.
 *
 *   fundPool          sponsor deposits USDC and sets stock, bonus rate, cap per buyer, gate and window
 *   claimFor          called by Squad when a squad fills: buys the bonus stock and locks it per member
 *   vest              after seven days, pays each member their bonus (anyone can call)
 *   forfeit           if a member's wallet no longer holds the squad's stock, their locked bonus goes
 *                     to the squadmates who still do (anyone can call)
 *   withdrawUnspent   the sponsor takes back what was never spent, after the window closes
 *
 * "Still holding" means the member's wallet balance of that stock is at least what the squad
 * delivered to it. That is a balance check, not a ledger: it can be gamed by moving tokens out and
 * back around the moment it is checked, which is a known limit of doing this without custody.
 */
contract Boost is SwapBase, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum GrantStatus {
        None,
        Locked,
        Vested,
        Forfeited
    }

    struct Pool {
        address sponsor;
        address stock;
        address gate;
        uint16 rateBps;
        uint64 endsAt;
        uint256 capPerBuyer;
        uint256 deposited;
        uint256 spent;
        uint256 withdrawn;
    }

    struct Grant {
        uint256 usdcSpent;
        uint256 stockAmount;
        uint64 vestsAt;
        GrantStatus status;
    }

    uint64 public constant VEST_PERIOD = 7 days;
    uint64 public constant MAX_WINDOW = 90 days;
    uint16 public constant MAX_RATE_BPS = 2000;
    uint256 public constant BPS = 10_000;

    address public squad;
    uint256 public nextPoolId = 1;

    mapping(uint256 => Pool) private _pools;
    /// Bonus USDC already used by a member in a pool, for the per buyer cap.
    mapping(uint256 => mapping(address => uint256)) public bonusUsed;
    mapping(uint256 => mapping(uint256 => address[])) private _grantees;
    mapping(uint256 => mapping(uint256 => mapping(address => Grant))) private _grants;

    event PoolFunded(
        uint256 indexed poolId,
        address indexed sponsor,
        address indexed stock,
        uint256 amount,
        uint16 rateBps,
        uint256 capPerBuyer,
        address gate,
        uint64 endsAt
    );
    event BoostLocked(
        uint256 indexed poolId,
        uint256 indexed squadId,
        address indexed member,
        uint256 usdcSpent,
        uint256 stockAmount,
        uint64 vestsAt
    );
    event BoostVested(uint256 indexed poolId, uint256 indexed squadId, address indexed member, uint256 stockAmount);
    event BoostForfeited(uint256 indexed poolId, uint256 indexed squadId, address indexed member, uint256 stockAmount);
    event BoostRedistributed(
        uint256 indexed poolId, uint256 indexed squadId, address indexed member, uint256 stockAmount
    );
    event PoolWithdrawn(uint256 indexed poolId, uint256 amount);
    event SquadSet(address squad);

    error BadParams();
    error NoSuchPool();
    error OnlySquad();
    error PoolClosed();
    error WrongStock();
    error TooManyMembers();
    error NotSponsor();
    error WindowStillOpen();
    error NothingToWithdraw();
    error NotLocked();
    error StillHolding();
    error NotVestedYet();
    error NoGrants();

    uint256 public constant MAX_MEMBERS = 32;

    constructor(address router_, address usdc_, address owner_) SwapBase(router_, usdc_) Ownable(owner_) {}

    /// One-time link to the Squad contract. After this the owner has no powers over Boost at all.
    function setSquad(address squad_) external onlyOwner {
        require(squad == address(0) && squad_ != address(0), "squad already set");
        squad = squad_;
        emit SquadSet(squad_);
    }

    // ------------------------------------------------------------------ sponsor

    function fundPool(
        address stock,
        uint256 amount,
        uint16 rateBps,
        uint256 capPerBuyer,
        address gate,
        uint64 endsAt
    ) external nonReentrant returns (uint256 poolId) {
        if (
            amount == 0 || rateBps == 0 || rateBps > MAX_RATE_BPS || capPerBuyer == 0 || stock.code.length == 0
                || stock == address(usdc) || endsAt <= block.timestamp || endsAt > block.timestamp + MAX_WINDOW
        ) revert BadParams();

        poolId = nextPoolId++;
        _pools[poolId] = Pool({
            sponsor: msg.sender,
            stock: stock,
            gate: gate,
            rateBps: rateBps,
            endsAt: endsAt,
            capPerBuyer: capPerBuyer,
            deposited: amount,
            spent: 0,
            withdrawn: 0
        });
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        emit PoolFunded(poolId, msg.sender, stock, amount, rateBps, capPerBuyer, gate, endsAt);
    }

    function withdrawUnspent(uint256 poolId) external nonReentrant {
        Pool storage p = _pools[poolId];
        if (p.sponsor == address(0)) revert NoSuchPool();
        if (msg.sender != p.sponsor) revert NotSponsor();
        if (block.timestamp <= p.endsAt) revert WindowStillOpen();
        uint256 amount = p.deposited - p.spent - p.withdrawn;
        if (amount == 0) revert NothingToWithdraw();
        p.withdrawn += amount;
        usdc.safeTransfer(p.sponsor, amount);
        emit PoolWithdrawn(poolId, amount);
    }

    // ------------------------------------------------------------------ claim (from Squad)

    /**
     * Works out each member's bonus (rate of their seat, up to the per buyer cap, down to what the pool
     * has left), buys that much stock in one swap, and locks it for seven days.
     */
    function claimFor(
        uint256 poolId,
        uint256 squadId,
        address stock,
        address[] calldata members,
        uint256 seatAmount,
        bytes calldata swapData,
        uint256 minOut
    ) external nonReentrant {
        if (msg.sender != squad) revert OnlySquad();
        Pool storage p = _pools[poolId];
        if (p.sponsor == address(0)) revert NoSuchPool();
        if (block.timestamp > p.endsAt) revert PoolClosed();
        if (p.stock != stock) revert WrongStock();
        if (members.length > MAX_MEMBERS) revert TooManyMembers();

        (uint256[] memory bonus, uint256 total) = _bonuses(poolId, p, members, seatAmount);
        if (total == 0) revert BadParams();

        p.spent += total;
        for (uint256 i = 0; i < members.length; i++) {
            bonusUsed[poolId][members[i]] += bonus[i];
        }

        uint256 out = _swapUsdcFor(stock, total, minOut, swapData);
        _lock(poolId, squadId, members, seatAmount, bonus, total, out);
    }

    function _bonuses(uint256 poolId, Pool storage p, address[] calldata members, uint256 seatAmount)
        private
        view
        returns (uint256[] memory bonus, uint256 total)
    {
        bonus = new uint256[](members.length);
        uint256 base = (seatAmount * p.rateBps) / BPS;
        for (uint256 i = 0; i < members.length; i++) {
            if (p.gate != address(0) && IERC20(p.gate).balanceOf(members[i]) == 0) continue;
            uint256 room = p.capPerBuyer - bonusUsed[poolId][members[i]];
            bonus[i] = base < room ? base : room;
            total += bonus[i];
        }
        // The pool can't pay more than it has: scale everyone down together.
        uint256 left = p.deposited - p.spent - p.withdrawn;
        if (total > left) {
            uint256 scaled;
            for (uint256 i = 0; i < members.length; i++) {
                bonus[i] = (bonus[i] * left) / total;
                scaled += bonus[i];
            }
            total = scaled;
        }
    }

    function _lock(
        uint256 poolId,
        uint256 squadId,
        address[] calldata members,
        uint256 seatAmount,
        uint256[] memory bonus,
        uint256 total,
        uint256 out
    ) private {
        uint64 vestsAt = uint64(block.timestamp) + VEST_PERIOD;
        uint256 given;
        uint256 last = members.length;
        for (uint256 i = 0; i < members.length; i++) {
            if (bonus[i] > 0) last = i;
        }
        for (uint256 i = 0; i < members.length; i++) {
            if (bonus[i] == 0) continue;
            uint256 amount = i == last ? out - given : (out * bonus[i]) / total;
            given += amount;
            _grants[poolId][squadId][members[i]] =
                Grant({usdcSpent: seatAmount, stockAmount: amount, vestsAt: vestsAt, status: GrantStatus.Locked});
            _grantees[poolId][squadId].push(members[i]);
            emit BoostLocked(poolId, squadId, members[i], seatAmount, amount, vestsAt);
        }
    }

    // ------------------------------------------------------------------ vest and forfeit

    /// Is the member's wallet still holding what the squad delivered to it?
    function holding(uint256 squadId, address stock, address member) public view returns (bool) {
        return IERC20(stock).balanceOf(member) >= ISquad(squad).sharesOf(squadId, member);
    }

    /// Pays out a squad's bonus once seven days are up. Anyone who sold in the meantime forfeits first.
    function vest(uint256 poolId, uint256 squadId) external nonReentrant {
        Pool storage p = _pools[poolId];
        address[] storage list = _grantees[poolId][squadId];
        if (list.length == 0) revert NoGrants();
        if (block.timestamp < _grants[poolId][squadId][list[0]].vestsAt) revert NotVestedYet();

        for (uint256 i = 0; i < list.length; i++) {
            Grant storage g = _grants[poolId][squadId][list[i]];
            if (g.status == GrantStatus.Locked && !holding(squadId, p.stock, list[i])) {
                _forfeit(poolId, squadId, p.stock, list[i]);
            }
        }
        for (uint256 i = 0; i < list.length; i++) {
            Grant storage g = _grants[poolId][squadId][list[i]];
            if (g.status != GrantStatus.Locked) continue;
            g.status = GrantStatus.Vested;
            _push(p.stock, list[i], g.stockAmount);
            emit BoostVested(poolId, squadId, list[i], g.stockAmount);
        }
    }

    /// Anyone can report a member who sold early. If their wallet really holds less than the squad
    /// delivered, their locked bonus goes to the squadmates who still hold.
    function forfeit(uint256 poolId, uint256 squadId, address member) external nonReentrant {
        Pool storage p = _pools[poolId];
        if (p.sponsor == address(0)) revert NoSuchPool();
        if (_grants[poolId][squadId][member].status != GrantStatus.Locked) revert NotLocked();
        if (holding(squadId, p.stock, member)) revert StillHolding();
        _forfeit(poolId, squadId, p.stock, member);
    }

    function _forfeit(uint256 poolId, uint256 squadId, address stock, address member) private {
        Grant storage g = _grants[poolId][squadId][member];
        uint256 pot = g.stockAmount;
        g.status = GrantStatus.Forfeited;
        g.stockAmount = 0;
        emit BoostForfeited(poolId, squadId, member, pot);
        if (pot == 0) return;

        // Who gets it: locked grants whose wallets still hold, weighted by the stock they hold from the squad.
        (address[] memory to, uint256[] memory weight, uint256 weightSum) = _recipients(poolId, squadId, stock);
        if (to.length == 0) {
            _push(stock, _pools[poolId].sponsor, pot);
            return;
        }

        uint256 given;
        for (uint256 i = 0; i < to.length; i++) {
            uint256 share = i == to.length - 1
                ? pot - given
                : (weightSum == 0 ? pot / to.length : (pot * weight[i]) / weightSum);
            given += share;
            _grants[poolId][squadId][to[i]].stockAmount += share;
            emit BoostRedistributed(poolId, squadId, to[i], share);
        }
    }

    function _recipients(uint256 poolId, uint256 squadId, address stock)
        private
        view
        returns (address[] memory to, uint256[] memory weight, uint256 weightSum)
    {
        address[] storage list = _grantees[poolId][squadId];
        address[] memory tmp = new address[](list.length);
        uint256[] memory w = new uint256[](list.length);
        uint256 n;
        for (uint256 i = 0; i < list.length; i++) {
            if (!_eligible(poolId, squadId, stock, list[i])) continue;
            tmp[n] = list[i];
            w[n] = _weight(squadId, list[i]);
            weightSum += w[n];
            n++;
        }
        to = new address[](n);
        weight = new uint256[](n);
        for (uint256 i = 0; i < n; i++) {
            to[i] = tmp[i];
            weight[i] = w[i];
        }
    }

    function _eligible(uint256 poolId, uint256 squadId, address stock, address member) private view returns (bool) {
        return _grants[poolId][squadId][member].status == GrantStatus.Locked && holding(squadId, stock, member);
    }

    function _weight(uint256 squadId, address member) private view returns (uint256) {
        return ISquad(squad).sharesOf(squadId, member);
    }

    // ------------------------------------------------------------------ views

    function getPool(uint256 poolId) external view returns (Pool memory) {
        return _pools[poolId];
    }

    function grantOf(uint256 poolId, uint256 squadId, address member) external view returns (Grant memory) {
        return _grants[poolId][squadId][member];
    }

    function granteesOf(uint256 poolId, uint256 squadId) external view returns (address[] memory) {
        return _grantees[poolId][squadId];
    }

    function unspent(uint256 poolId) external view returns (uint256) {
        Pool storage p = _pools[poolId];
        return p.deposited - p.spent - p.withdrawn;
    }
}
