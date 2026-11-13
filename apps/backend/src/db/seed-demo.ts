/**
 * Fills a LOCAL dev database with demo stocks, people and squads so the app has something to show
 * before the indexer has seen real chain activity. Rows are invented: addresses are made up and
 * no transaction exists for them. Refuses to run against Base mainnet.
 *
 *   pnpm --filter @stokd/backend db:seed-demo
 */
import { env } from '../env.js';
import { db, schema, sqlClient } from './client.js';

if (env.CHAIN_ID === 8453) throw new Error('Refusing to seed demo data on Base mainnet');

const chainId = env.CHAIN_ID;
const addr = (n: number) => `0x${n.toString(16).padStart(40, 'd')}`;
const usdc = (dollars: number) => (BigInt(dollars) * 1_000_000n).toString();
const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000);

const stocks = [
  { symbol: 'NVDAc', name: 'NVIDIA', address: addr(0xa1) },
  { symbol: 'TSLAc', name: 'Tesla', address: addr(0xa2) },
  { symbol: 'METAc', name: 'Meta Platforms', address: addr(0xa3) },
  { symbol: 'AAPLc', name: 'Apple', address: addr(0xa4) },
  { symbol: 'AMZNc', name: 'Amazon', address: addr(0xa5) },
];

const people = [
  { handle: 'lagosbull', avatar: 'pfp-01', country: 'NG' },
  { handle: 'yabatech', avatar: 'pfp-02', country: 'NG' },
  { handle: 'zainab', avatar: 'pfp-03', country: 'NG' },
  { handle: 'kofi_stacks', avatar: 'pfp-04', country: 'GH' },
  { handle: 'thandi', avatar: 'pfp-05', country: 'ZA' },
  { handle: 'amara', avatar: 'pfp-06', country: 'NG' },
  { handle: 'nnamdi', avatar: 'pfp-07', country: 'NG' },
  { handle: 'wanjiru', avatar: 'pfp-01', country: 'KE' },
].map((p, i) => ({ ...p, address: addr(0x100 + i) }));

await db.insert(schema.stocks).values(stocks.map((s) => ({ ...s, chainId, decimals: 18 }))).onConflictDoNothing();
await db.insert(schema.users).values(people).onConflictDoNothing();

// [squad id, stock index, seats, price $, open|filled, hours to deadline, member indexes]
const plan: [number, number, number, number, 'open' | 'filled', number, number[]][] = [
  [9001, 0, 5, 10, 'open', 7, [0, 1, 2, 3]],
  [9002, 4, 5, 25, 'open', 2, [4, 5, 6]],
  [9003, 1, 5, 10, 'open', 20, [0, 7]],
  [9004, 2, 4, 50, 'open', 30, [1, 2, 3]],
  [9005, 3, 5, 10, 'open', 40, [5]],
  [9006, 0, 5, 10, 'filled', -5, [0, 1, 2, 4, 5]],
  [9007, 1, 5, 25, 'filled', -30, [0, 2, 3, 6, 7]],
];

const person = (i: number) => people[i]!;

for (const [id, stockIdx, seatCount, price, status, hours, members] of plan) {
  const stock = stocks[stockIdx]!;
  const filled = status === 'filled';
  const pooled = BigInt(price) * BigInt(members.length);
  await db
    .insert(schema.squads)
    .values({
      chainId,
      squadId: String(id),
      creator: person(members[0]!).address,
      stock: stock.address,
      seats: seatCount,
      seatPrice: usdc(price),
      deadline: hoursFromNow(hours),
      status,
      seatsTaken: members.length,
      usdcIn: filled ? usdc(Number(pooled)) : null,
      stockOut: filled ? (pooled * 5_000_000_000_000_000n).toString() : null,
      createdTx: `0xdemo${id}`,
      createdAt: new Date(Date.now() - 48 * 3_600_000),
      filledTx: filled ? `0xdemofill${id}` : null,
      filledAt: filled ? hoursFromNow(hours) : null,
    })
    .onConflictDoNothing();

  await db
    .insert(schema.seats)
    .values(
      members.map((m, i) => ({
        chainId,
        squadId: String(id),
        member: person(m).address,
        payer: person(m).address,
        amount: usdc(price),
        shares: filled ? (BigInt(price) * 5_000_000_000_000_000n).toString() : null,
        txHash: `0xdemoseat${id}${i}`,
        takenAt: new Date(Date.now() - (40 - i) * 3_600_000),
      })),
    )
    .onConflictDoNothing();
}

console.log(`demo data ready on chain ${chainId}: ${stocks.length} stocks, ${people.length} people, ${plan.length} squads`);
await sqlClient.end();
