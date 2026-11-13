/**
 * DRAFT event + function ABIs for the Squad and Boost contracts.
 *
 * These are written from the PRD's function tables, not from compiled contracts.
 * When the Foundry project lands, replace this file with the real ABIs from
 * `out/Squad.sol/Squad.json` and `out/Boost.sol/Boost.json` (or a shared package),
 * then fix whatever the indexer handlers no longer type-check against.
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
  'function refund(uint256 squadId)',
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
  'function vest(uint256 poolId, uint256 squadId)',
  'function forfeit(uint256 poolId, uint256 squadId)',
]);

export const erc20Abi = parseAbi(['function approve(address spender, uint256 amount) returns (bool)']);

/** Coinbase Smart Wallet / Base Account entry points, for inspecting sponsored user ops. */
export const smartAccountAbi = parseAbi([
  'function execute(address target, uint256 value, bytes data)',
  'struct Call { address target; uint256 value; bytes data; }',
  'function executeBatch(Call[] calls)',
]);
