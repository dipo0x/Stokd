/**
 * Event and function ABIs for the Squad and Boost contracts, written to match contracts/src
 * (contracts/src/Squad.sol and Boost.sol). If a signature there changes, change it here too. The
 * indexer reads the events; the paymaster and the app build calls from the functions.
 */
import { parseAbi } from 'viem';

export const squadAbi = parseAbi([
  // events
  'event SquadCreated(uint256 indexed squadId, address indexed creator, address indexed stock, uint8 seats, uint256 seatPrice, uint64 deadline, address gate)',
  'event SeatTaken(uint256 indexed squadId, address indexed member, address indexed payer, uint256 amount)',
  'event SquadFilled(uint256 indexed squadId, uint256 usdcIn, uint256 stockOut)',
  'event SharesSent(uint256 indexed squadId, address indexed member, uint256 shares)',
  'event SquadRefunded(uint256 indexed squadId)',
  // functions the paymaster will sponsor
  'function createSquad(address stock, uint8 seats, uint256 seatPrice, uint64 deadline, address gate) returns (uint256)',
  'function takeSeat(uint256 squadId)',
  'function coverSeat(uint256 squadId, address member)',
  'function fill(uint256 squadId, bytes swapData, uint256 minStockOut, uint256 poolId, bytes boostSwapData, uint256 boostMinOut, uint64 deadline, bytes signature)',
  'function refund(uint256 squadId)',
  'function claimOwed(address token)',
  'function sharesOf(uint256 squadId, address member) view returns (uint256)',
]);

export const boostAbi = parseAbi([
  // events
  'event PoolFunded(uint256 indexed poolId, address indexed sponsor, address indexed stock, uint256 amount, uint16 rateBps, uint256 capPerBuyer, address gate, uint64 endsAt)',
  'event BoostLocked(uint256 indexed poolId, uint256 indexed squadId, address indexed member, uint256 usdcSpent, uint256 stockAmount, uint64 vestsAt)',
  'event BoostVested(uint256 indexed poolId, uint256 indexed squadId, address indexed member, uint256 stockAmount)',
  'event BoostForfeited(uint256 indexed poolId, uint256 indexed squadId, address indexed member, uint256 stockAmount)',
  'event BoostRedistributed(uint256 indexed poolId, uint256 indexed squadId, address indexed member, uint256 stockAmount)',
  'event PoolWithdrawn(uint256 indexed poolId, uint256 amount)',
  // functions the paymaster will sponsor
  'function fundPool(address stock, uint256 amount, uint16 rateBps, uint256 capPerBuyer, address gate, uint64 endsAt) returns (uint256)',
  'function vest(uint256 poolId, uint256 squadId)',
  'function forfeit(uint256 poolId, uint256 squadId, address member)',
  'function withdrawUnspent(uint256 poolId)',
  'function claimOwed(address token)',
]);

export const erc20Abi = parseAbi(['function approve(address spender, uint256 amount) returns (bool)']);

/** Coinbase Smart Wallet / Base Account entry points, for inspecting sponsored user ops. */
export const smartAccountAbi = parseAbi([
  'function execute(address target, uint256 value, bytes data)',
  'struct Call { address target; uint256 value; bytes data; }',
  'function executeBatch(Call[] calls)',
]);

/** Allowance (sponsored squads), written to match contracts/src/Allowance.sol and docs/sponsored-squads.md. */
export const allowanceAbi = parseAbi([
  // events
  'event GrantOpened(uint256 indexed grantId, address indexed sponsor, address indexed member, uint256 deposit, uint256 weeklyCap, uint256 perBuyCap, bool allowAll)',
  'event GrantToppedUp(uint256 indexed grantId, uint256 amount)',
  'event RulesSet(uint256 indexed grantId, uint256 weeklyCap, uint256 perBuyCap, bool allowAll)',
  'event StockAllowed(uint256 indexed grantId, address indexed stock, bool allowed)',
  'event Bought(uint256 indexed grantId, address indexed member, address indexed stock, uint256 usdcIn, uint256 stockOut, uint256 requestId)',
  'event Requested(uint256 indexed requestId, uint256 indexed grantId, address indexed member, address stock, uint256 amount)',
  'event RequestResolved(uint256 indexed requestId, uint256 indexed grantId, uint8 status)',
  'event GrantWithdrawn(uint256 indexed grantId, uint256 amount)',
  'event GrantClosed(uint256 indexed grantId)',
  'event PausedSet(bool paused)',
  // sponsor
  'function open(address member, uint256 deposit, uint256 weeklyCap, uint256 perBuyCap, address[] allowed) returns (uint256 grantId)',
  'function topUp(uint256 grantId, uint256 amount)',
  'function setRules(uint256 grantId, uint256 weeklyCap, uint256 perBuyCap, address[] allowed, bool allowAll)',
  'function approve(uint256 requestId, uint256 minOut, bytes swapData)',
  'function decline(uint256 requestId)',
  'function withdraw(uint256 grantId, uint256 amount)',
  'function close(uint256 grantId)',
  // member
  'function buy(uint256 grantId, address stock, uint256 amount, uint256 minOut, bytes swapData, uint256 salt, uint64 deadline, bytes signature)',
  'function request(uint256 grantId, address stock, uint256 amount) returns (uint256 requestId)',
  'function cancel(uint256 requestId)',
  'function claimOwed(address token)',
  // views
  'struct Grant { address sponsor; address member; uint256 balance; uint256 weeklyCap; uint256 perBuyCap; uint64 weekStart; uint256 spentThisWeek; bool allowAll; bool closed; }',
  'struct Request { uint256 grantId; address stock; uint256 amount; uint8 status; }',
  'function getGrant(uint256 grantId) view returns (Grant)',
  'function getRequest(uint256 requestId) view returns (Request)',
  'function isAllowed(uint256 grantId, address stock) view returns (bool)',
  'function remainingThisWeek(uint256 grantId) view returns (uint256)',
  'function nextGrantId() view returns (uint256)',
  'function nextRequestId() view returns (uint256)',
]);
