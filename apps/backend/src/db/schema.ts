/**
 * Postgres holds two kinds of data (PRD, "Data"):
 *   1. User profiles, which only exist off chain.
 *   2. A read model of Squad, Boost and Allowance events. The chain is the source of truth:
 *      `chain_events` keeps every raw log, and every other chain-derived table can be
 *      truncated and rebuilt by replaying it. No balances of record live here.
 *
 * Token amounts are stored as numeric(78,0) in base units (USDC = 6 decimals, stock
 * tokens = their own decimals) and come back from the driver as strings.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

/** uint256-safe amount, returned as a decimal string. */
const uint = customType<{ data: string; driverData: string }>({
  dataType: () => 'numeric(78, 0)',
});

/** Lowercased 0x address. */
const address = (name?: string) => (name ? text(name) : text());

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

// ---------------------------------------------------------------- users & auth

export const users = pgTable(
  'users',
  {
    id: uuid().primaryKey().defaultRandom(),
    address: address().notNull().unique(),
    handle: text().unique(),
    avatar: text(),
    /** ISO 3166-1 alpha-2. Used for the geogate (B20 stocks are Reg S, no US). */
    country: text(),
    /** Verified by a code Stokd emails. Lowercased. Null only for accounts made before email was required. */
    email: text(),
    /** Squad, receipt and digest email. Off after an unsubscribe. */
    emailOptIn: boolean().notNull().default(true),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('users_address_lower', sql`${t.address} = lower(${t.address})`),
    check('users_handle_format', sql`${t.handle} ~ '^[a-z0-9_]{3,15}$'`),
  ],
);

/** One-time SIWE nonces. Rows are consumed on verify and swept after expiry. */
export const authNonces = pgTable('auth_nonces', {
  nonce: text().primaryKey(),
  createdAt: createdAt(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
});

/** One pending email sign-in code per address. Only a hash is stored; the row is deleted once it is used. */
export const emailCodes = pgTable('email_codes', {
  email: text().primaryKey(),
  codeHash: text().notNull(),
  attempts: integer().notNull().default(0),
  sentAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
});

/**
 * Passkeys (WebAuthn credentials) a person made in the app. The private key never leaves their
 * iCloud Keychain / Google Password Manager; only the public key is kept to check sign-ins.
 */
export const passkeys = pgTable(
  'passkeys',
  {
    /** Credential id, base64url. */
    id: text().primaryKey(),
    address: address().notNull(),
    /** COSE public key, base64url. */
    publicKey: text().notNull(),
    counter: bigint({ mode: 'number' }).notNull().default(0),
    /** Comma separated authenticator transports (internal, hybrid, ...). */
    transports: text(),
    /** True when the passkey syncs (iCloud Keychain and the like). */
    backedUp: boolean().notNull().default(false),
    createdAt: createdAt(),
    lastUsedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index('passkeys_address_idx').on(t.address)],
);

/** One-time WebAuthn challenges. `address` is set for registration, null for sign-in. Consumed on verify. */
export const passkeyChallenges = pgTable('passkey_challenges', {
  challenge: text().primaryKey(),
  address: address(),
  createdAt: createdAt(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
});

export const pushPlatform = pgEnum('push_platform', ['ios', 'android', 'web']);

export const pushTokens = pgTable(
  'push_tokens',
  {
    token: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    platform: pushPlatform().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
);

// ---------------------------------------------------------------- price alerts

export const alertDirection = pgEnum('alert_direction', ['above', 'below']);

/** "Tell me when this stock's price reaches X". Fires once, then stays as history. */
export const priceAlerts = pgTable(
  'price_alerts',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Token address on the market chain (Base mainnet). */
    stock: address().notNull(),
    direction: alertDirection().notNull(),
    /** Dollars per share of NAV. */
    target: doublePrecision().notNull(),
    createdAt: createdAt(),
    triggeredAt: timestamp({ withTimezone: true }),
    triggeredPrice: doublePrecision(),
  },
  (t) => [index().on(t.userId), index().on(t.triggeredAt, t.stock)],
);

/**
 * People who opted in to Nearby. Only a coarse grid cell (about 500 m) is ever stored, never the
 * exact spot, and the row is deleted when they switch it off.
 */
export const nearbyPresence = pgTable(
  'nearby_presence',
  {
    userId: uuid()
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    lat: doublePrecision().notNull(),
    lng: doublePrecision().notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.updatedAt)],
);

// ---------------------------------------------------------------- reference data

export const stocks = pgTable(
  'stocks',
  {
    chainId: integer().notNull(),
    address: address().notNull(),
    symbol: text().notNull(),
    name: text().notNull(),
    decimals: integer().notNull(),
    /** Chainlink NAV feed. Freezes when the US market is closed. */
    priceFeed: address(),
    /** Company icon URL from Coinbase's Tokenized Stocks API, when it has one. */
    icon: text(),
    active: boolean().notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.address] })],
);

// ---------------------------------------------------------------- raw chain log

export const chainEvents = pgTable(
  'chain_events',
  {
    chainId: integer().notNull(),
    blockNumber: bigint({ mode: 'bigint' }).notNull(),
    blockTime: timestamp({ withTimezone: true }).notNull(),
    txHash: text().notNull(),
    logIndex: integer().notNull(),
    contract: address().notNull(),
    eventName: text().notNull(),
    args: jsonb().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.txHash, t.logIndex] }),
    index().on(t.chainId, t.blockNumber, t.logIndex),
  ],
);

/** Last fully processed block per indexer stream. */
export const indexerCursors = pgTable('indexer_cursors', {
  name: text().primaryKey(),
  chainId: integer().notNull(),
  lastBlock: bigint({ mode: 'bigint' }).notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------- squads

export const squadStatus = pgEnum('squad_status', ['open', 'filled', 'refunded']);

export const squads = pgTable(
  'squads',
  {
    chainId: integer().notNull(),
    squadId: uint().notNull(),
    creator: address().notNull(),
    stock: address().notNull(),
    seats: integer().notNull(),
    seatPrice: uint().notNull(),
    deadline: timestamp({ withTimezone: true }).notNull(),
    /** Token a member must hold to take a seat, if any. */
    gate: address(),
    status: squadStatus().notNull().default('open'),
    seatsTaken: integer().notNull().default(0),
    usdcIn: uint(),
    stockOut: uint(),
    createdTx: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull(),
    filledTx: text(),
    filledAt: timestamp({ withTimezone: true }),
    refundedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.squadId] }),
    index().on(t.status, t.deadline),
    index().on(t.creator),
    index().on(t.stock),
  ],
);

export const seats = pgTable(
  'seats',
  {
    chainId: integer().notNull(),
    squadId: uint().notNull(),
    member: address().notNull(),
    /** Differs from `member` when the seat was covered by a friend. */
    payer: address().notNull(),
    amount: uint().notNull(),
    /** Pro rata stock received on fill. */
    shares: uint(),
    refunded: boolean().notNull().default(false),
    txHash: text().notNull(),
    takenAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.squadId, t.member] }),
    index().on(t.member),
  ],
);

// ---------------------------------------------------------------- squad chat

/**
 * One shared thread per squad: members' messages and Stokd's replies. Readable and writable only by the
 * squad's creator and its seat holders (checked in routes/squadChat). `mix` has the shape POST /v1/ask
 * returns, already checked against the stocks that can be bought.
 */
export const squadMessages = pgTable(
  'squad_messages',
  {
    chainId: integer().notNull(),
    squadId: uint().notNull(),
    id: bigserial({ mode: 'bigint' }).primaryKey(),
    /** Lowercased wallet address; null for Stokd and system messages. */
    author: address(),
    kind: text().$type<'text' | 'stokd' | 'system'>().notNull(),
    body: text().notNull(),
    mix: jsonb().$type<Record<string, unknown>>(),
    /** The message Stokd is answering. */
    replyTo: bigint({ mode: 'bigint' }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.chainId, t.squadId, t.id)],
);

// ---------------------------------------------------------------- portfolio history

/**
 * A person's portfolio value at a moment, recorded by the worker and whenever their portfolio is
 * read. Only written when every holding had a live price, so a point is never a guess. Amounts are
 * USDC base units. The chart on the portfolio screen is these rows, nothing else.
 */
export const portfolioSnapshots = pgTable(
  'portfolio_snapshots',
  {
    userId: uuid().notNull().references(() => users.id, { onDelete: 'cascade' }),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    value: uint().notNull(),
    invested: uint().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.at] }), index().on(t.userId, t.at)],
);

// ---------------------------------------------------------------- boosts

export const boostPools = pgTable(
  'boost_pools',
  {
    chainId: integer().notNull(),
    poolId: uint().notNull(),
    sponsor: address().notNull(),
    stock: address().notNull(),
    /** Bonus as basis points of each seat. 200 = 2%. */
    rateBps: integer().notNull(),
    capPerBuyer: uint().notNull(),
    deposited: uint().notNull(),
    spent: uint().notNull().default('0'),
    withdrawn: uint().notNull().default('0'),
    gate: address(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    createdTx: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.poolId] }), index().on(t.sponsor), index().on(t.stock)],
);

export const boostGrantStatus = pgEnum('boost_grant_status', ['locked', 'vested', 'forfeited']);

export const boostGrants = pgTable(
  'boost_grants',
  {
    chainId: integer().notNull(),
    poolId: uint().notNull(),
    squadId: uint().notNull(),
    member: address().notNull(),
    usdcSpent: uint().notNull(),
    /** Bonus stock locked for this member. Grows when squadmates forfeit. */
    stockAmount: uint().notNull(),
    vestsAt: timestamp({ withTimezone: true }).notNull(),
    status: boostGrantStatus().notNull().default('locked'),
    lockedTx: text().notNull(),
    settledTx: text(),
    settledAt: timestamp({ withTimezone: true }),
    /** Set once the "your boost unlocked" push has gone out. */
    unlockNotifiedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.poolId, t.squadId, t.member] }),
    index().on(t.member),
    index().on(t.status, t.vestsAt),
  ],
);

// ---------------------------------------------------------------- allowances (sponsored squads)

/** One sponsor funding one member, read from the Allowance contract. Balance and week window mirror the chain. */
export const allowances = pgTable(
  'allowances',
  {
    chainId: integer().notNull(),
    grantId: uint().notNull(),
    sponsor: address().notNull(),
    member: address().notNull(),
    /** USDC still held for this grant. */
    balance: uint().notNull().default('0'),
    /** 0 = no limit. */
    weeklyCap: uint().notNull().default('0'),
    /** 0 = no limit. */
    perBuyCap: uint().notNull().default('0'),
    allowAll: boolean().notNull().default(false),
    closed: boolean().notNull().default(false),
    /** Start of the current rolling 7-day window. */
    weekStart: timestamp({ withTimezone: true }).notNull(),
    spentThisWeek: uint().notNull().default('0'),
    createdTx: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.grantId] }), index().on(t.sponsor), index().on(t.member)],
);

/** The allowed-stock set per grant. `allowed = false` rows are stocks that were later removed. */
export const allowanceStocks = pgTable(
  'allowance_stocks',
  {
    chainId: integer().notNull(),
    grantId: uint().notNull(),
    stock: address().notNull(),
    allowed: boolean().notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.grantId, t.stock] })],
);

export const allowanceRequestStatus = pgEnum('allowance_request_status', ['pending', 'approved', 'declined', 'cancelled']);

/** A buy outside the rules, waiting for the sponsor. */
export const allowanceRequests = pgTable(
  'allowance_requests',
  {
    chainId: integer().notNull(),
    requestId: uint().notNull(),
    grantId: uint().notNull(),
    member: address().notNull(),
    stock: address().notNull(),
    /** USDC base units. */
    amount: uint().notNull(),
    status: allowanceRequestStatus().notNull().default('pending'),
    createdTx: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull(),
    resolvedTx: text(),
    resolvedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.requestId] }),
    index().on(t.chainId, t.grantId, t.status),
    index().on(t.member),
  ],
);

/** Every buy made through a grant, direct or approved. */
export const allowanceBuys = pgTable(
  'allowance_buys',
  {
    chainId: integer().notNull(),
    tx: text().notNull(),
    logIndex: integer().notNull(),
    grantId: uint().notNull(),
    member: address().notNull(),
    stock: address().notNull(),
    usdcIn: uint().notNull(),
    stockOut: uint().notNull(),
    /** Null for a direct buy (the contract emits requestId 0). */
    requestId: uint(),
    at: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.tx, t.logIndex] }), index().on(t.chainId, t.grantId, t.at)],
);

// ---------------------------------------------------------------- notifications

/** Dedupe key for one-off pushes, so a re-indexed event never notifies twice. */
export const notificationsSent = pgTable(
  'notifications_sent',
  {
    key: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sentAt: createdAt(),
  },
  (t) => [unique().on(t.key, t.userId)],
);

// ---------------------------------------------------------------- agents (AI apps connected over MCP)

/** AI apps that registered themselves (OAuth dynamic client registration). Public clients: no secret. */
export const oauthClients = pgTable('oauth_clients', {
  id: text().primaryKey(),
  name: text().notNull(),
  redirectUris: jsonb().$type<string[]>().notNull(),
  createdAt: createdAt(),
});

/** One-time authorization codes, hashed, valid for a few minutes. */
export const oauthCodes = pgTable('oauth_codes', {
  codeHash: text().primaryKey(),
  clientId: text().notNull(),
  address: address().notNull(),
  redirectUri: text().notNull(),
  codeChallenge: text().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
});

/** A person's AI app linked to their Stokd account. Revoking it kills its tokens on the next call. */
export const agentConnections = pgTable(
  'agent_connections',
  {
    id: uuid().primaryKey().defaultRandom(),
    address: address().notNull(),
    clientId: text().notNull(),
    clientName: text().notNull(),
    refreshHash: text().notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.address)],
);

/**
 * What an agent may spend for a person: a per-buy cap Stokd enforces, and a daily cap the person signed
 * as a Base Account spend permission (enforced on chain). `permission` is the signed permission as the
 * wallet returned it.
 */
export const agentLimits = pgTable('agent_limits', {
  address: address().primaryKey(),
  perTrade: uint().notNull(),
  daily: uint().notNull(),
  chainId: integer().notNull(),
  permission: jsonb().$type<Record<string, unknown>>().notNull(),
  permissionHash: text(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
