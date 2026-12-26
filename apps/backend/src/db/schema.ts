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
  foreignKey,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** `col >= 0` for a uint column. numeric(78,0) itself accepts negatives; the chain never emits them. */
const nonNegative = (name: string, col: unknown) => check(name, sql`${col} >= 0`);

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
    /**
     * Session JWTs issued before this instant are rejected (sign out everywhere, account deletion).
     * Null: every unexpired session is valid. Read through a ~60s cache in auth/session.ts.
     */
    sessionsValidAfter: timestamp({ withTimezone: true }),
    /** Push kinds this person wants (Settings > Squad alerts / Boost alerts). Enforced server side in push/expo.ts. */
    pushSquads: boolean().notNull().default(true),
    pushBoosts: boolean().notNull().default(true),
    /** The person's own Solana address, where xStocks (stocks not on Base) are delivered. Proven by a signature. */
    solanaAddress: text().unique(),
    /**
     * When this person confirmed they are not a US person (Reg S). Trading endpoints refuse until it is set,
     * alongside the declared country and the connection's country (geo/eligibility.ts).
     */
    notUsPersonAt: timestamp({ withTimezone: true }),
    /**
     * The 4-digit PIN that opens the app, kept with the account so a new phone or a reinstall doesn't lose it.
     * "salt:hash" (scrypt, peppered), never the digits. Null: no PIN yet. Wrong tries are counted here too,
     * so deleting the app doesn't reset them. See auth/pin.ts.
     */
    pinHash: text(),
    pinTries: integer().notNull().default(0),
    /** When wrong PIN tries were last cleared without the PIN (Face ID on the phone). Allowed once a day. */
    pinResetAt: timestamp({ withTimezone: true }),
    /** Whether others see this person's holdings, amounts and performance. They always see their own. */
    portfolioPublic: boolean().notNull().default(true),
    /** Shown at the top of every email Stokd sends this person (email/send.ts). An email without it did not come from Stokd. */
    antiPhishingCode: text(),
    /** Where the profile was first created: the website or the iOS / Android app. Set once, never changed. Null: before this was recorded. */
    signupSource: text(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('users_address_lower', sql`${t.address} = lower(${t.address})`),
    check('users_handle_format', sql`${t.handle} ~ '^[a-z0-9_]{3,15}$'`),
    // One account per email. Emails are lowercased before they are stored, so a plain unique index is
    // case-insensitive in practice and is the one `email = $1` lookups can use.
    check('users_signup_source_valid', sql`${t.signupSource} IN ('web', 'ios', 'android')`),
    check('users_email_lower', sql`${t.email} = lower(${t.email})`),
    check('users_anti_phishing_code_format', sql`${t.antiPhishingCode} ~ '^[A-Za-z0-9]{4,20}$'`),
    uniqueIndex('users_email_unique').on(t.email),
    // Handle prefix search (`handle LIKE 'abc%'`). Handles are lowercase by the format check, so the
    // search needs no ILIKE; text_pattern_ops lets a prefix LIKE use the index under any collation.
    index('users_handle_prefix_index').using('btree', t.handle.op('text_pattern_ops')),
  ],
);

/**
 * Session cutoffs for wallets whose `users` row was erased (account deletion). The cutoff on `users`
 * goes with the row, so it is kept here: session JWTs for this wallet issued before `revoked_at` are
 * rejected by `requireAuth`; a fresh sign-in afterwards is valid. Holds only a public address and a time.
 */
export const revokedWallets = pgTable(
  'revoked_wallets',
  {
    address: address().primaryKey(),
    revokedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('revoked_wallets_address_lower', sql`${t.address} = lower(${t.address})`)],
);

/**
 * Refresh tokens (auth/refreshTokens.ts). Only a SHA-256 of each token is stored. Every sign-in starts a
 * family; each refresh marks the presented token used and adds the next one to the same family. A used
 * token presented again means it was copied, so the whole family is revoked.
 */
export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid().primaryKey().defaultRandom(),
    familyId: uuid().notNull(),
    address: address().notNull(),
    tokenHash: text().notNull().unique(),
    createdAt: createdAt(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    /** What the sign-in was made on ("iPhone app", "Chrome on Mac"), copied onto every token of the family. */
    device: text(),
    /** ISO country of the connection that signed in, copied onto every token of the family. */
    country: text(),
    /** When the family's sign-in happened (its first token), copied onto every token of the family. */
    signedInAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index().on(t.familyId),
    index().on(t.address),
    index().on(t.expiresAt),
    check('refresh_tokens_address_lower', sql`${t.address} = lower(${t.address})`),
    check('refresh_tokens_device_length', sql`char_length(${t.device}) <= 80`),
    check('refresh_tokens_country_format', sql`${t.country} ~ '^[A-Z]{2}$'`),
  ],
);

/**
 * The account activity log (Settings > Security): sign-ins, sign-outs, PIN, delivery-address, AI-app and privacy
 * changes, each with the device and country it came from. Append-only: a trigger refuses every UPDATE. Rows go
 * with the account (account/erase.ts) or by age (security/events.ts). Keyed by wallet, so a sign-in made before
 * the profile exists is kept too.
 */
export const securityEvents = pgTable(
  'security_events',
  {
    id: uuid().primaryKey().defaultRandom(),
    address: address().notNull(),
    kind: text().notNull(),
    device: text(),
    country: text(),
    /** A short, non-secret note (the AI app's name, the new delivery address). */
    detail: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.address, t.createdAt),
    check('security_events_address_lower', sql`${t.address} = lower(${t.address})`),
    check('security_events_kind_format', sql`${t.kind} ~ '^[a-z_]{3,40}$'`),
    check('security_events_country_format', sql`${t.country} ~ '^[A-Z]{2}$'`),
    check('security_events_device_length', sql`char_length(${t.device}) <= 80`),
    check('security_events_detail_length', sql`char_length(${t.detail}) <= 200`),
  ],
);

/** One-time SIWE nonces. Rows are consumed on verify and swept after expiry. */
export const authNonces = pgTable(
  'auth_nonces',
  {
    nonce: text().primaryKey(),
    createdAt: createdAt(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  // The sweep on every nonce request deletes by expiry.
  (t) => [index().on(t.expiresAt)],
);

/** One pending email sign-in code per address. Only a hash is stored; the row is deleted once it is used. */
export const emailCodes = pgTable(
  'email_codes',
  {
    email: text().primaryKey(),
    codeHash: text().notNull(),
    attempts: integer().notNull().default(0),
    sentAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [check('email_codes_attempts_non_negative', sql`${t.attempts} >= 0`), index().on(t.expiresAt)],
);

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
    /** Dollars per share of NAV. Exact decimal in the database; a JS number in code. */
    target: numeric({ precision: 24, scale: 8, mode: 'number' }).notNull(),
    createdAt: createdAt(),
    triggeredAt: timestamp({ withTimezone: true }),
    triggeredPrice: numeric({ precision: 24, scale: 8, mode: 'number' }),
  },
  (t) => [
    index().on(t.userId),
    index().on(t.triggeredAt, t.stock),
    check('price_alerts_target_positive', sql`${t.target} > 0`),
  ],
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
    /** Tokens in existence, from Coinbase's list (whole tokens, decimal string). 0 = never minted: nothing to buy. */
    totalSupply: numeric({ precision: 40, scale: 18 }),
    /** Shares per token (reinvested dividends etc.): fair token value = share price x multiplier. */
    multiplier: doublePrecision().notNull().default(1),
    /** The security's ISIN: how an equivalent from another issuer is matched, never by ticker alone. */
    isin: text(),
    firstMintAt: timestamp({ withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.address] })],
);

/** Total supply of each stock token over time (from Coinbase's list): net tokens created or redeemed between snapshots. */
export const stockSupply = pgTable(
  'stock_supply',
  {
    chainId: integer().notNull(),
    address: address().notNull(),
    at: timestamp({ withTimezone: true }).notNull(),
    supply: numeric({ precision: 40, scale: 18 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.address, t.at] })],
);

/** Each creation (mint) and redemption (burn) of a stock token, read from Transfer logs from/to the zero address. */
export const stockFlows = pgTable(
  'stock_flows',
  {
    chainId: integer().notNull(),
    txHash: text().notNull(),
    logIndex: integer().notNull(),
    address: address().notNull(),
    /** created | redeemed */
    kind: text().notNull(),
    /** Who received the new tokens, or whose tokens were burned. */
    wallet: address().notNull(),
    /** Token base units. */
    amount: uint().notNull(),
    blockNumber: bigint({ mode: 'bigint' }).notNull(),
    blockTime: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.txHash, t.logIndex] }), index().on(t.address, t.blockTime)],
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
    // GET /v1/squads (non-open feeds): chain_id = $1 [AND created_at < cursor] ORDER BY created_at DESC.
    index().on(t.chainId, t.createdAt, t.squadId),
    // The contract enforces these; here they stop a bad replay from writing nonsense.
    check('squads_seats_positive', sql`${t.seats} > 0`),
    check('squads_seats_taken_range', sql`${t.seatsTaken} >= 0 and ${t.seatsTaken} <= ${t.seats}`),
    nonNegative('squads_seat_price_non_negative', t.seatPrice),
    nonNegative('squads_usdc_in_non_negative', t.usdcIn),
    nonNegative('squads_stock_out_non_negative', t.stockOut),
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
    // One seat per member per squad: matches the contract's SeatAlreadyTaken rule.
    primaryKey({ columns: [t.chainId, t.squadId, t.member] }),
    index().on(t.member),
    // Activity reads `member = $1 OR payer = $1`; without this the payer arm scans the table.
    index().on(t.payer),
    nonNegative('seats_amount_non_negative', t.amount),
    nonNegative('seats_shares_non_negative', t.shares),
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
  (t) => [
    index().on(t.chainId, t.squadId, t.id),
    foreignKey({ name: 'squad_messages_reply_to_fk', columns: [t.replyTo], foreignColumns: [t.id] }).onDelete('set null'),
    check('squad_messages_kind', sql`${t.kind} in ('text', 'stokd', 'system')`),
    check('squad_messages_body_length', sql`char_length(${t.body}) between 1 and 4000`),
    check('squad_messages_author_lower', sql`${t.author} = lower(${t.author})`),
    // Members write as themselves; only Stokd and system notes have no author.
    check('squad_messages_author_kind', sql`(${t.kind} = 'text') = (${t.author} is not null)`),
  ],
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
  // The primary key (user_id, at) already serves every read; a second index on the same columns only
  // cost writes, so it is dropped.
  (t) => [
    primaryKey({ columns: [t.userId, t.at] }),
    nonNegative('portfolio_snapshots_value_non_negative', t.value),
    nonNegative('portfolio_snapshots_invested_non_negative', t.invested),
  ],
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
  (t) => [
    primaryKey({ columns: [t.chainId, t.poolId] }),
    index().on(t.sponsor),
    index().on(t.stock),
    check('boost_pools_rate_bps_range', sql`${t.rateBps} >= 0 and ${t.rateBps} <= 10000`),
    nonNegative('boost_pools_cap_per_buyer_non_negative', t.capPerBuyer),
    nonNegative('boost_pools_deposited_non_negative', t.deposited),
    nonNegative('boost_pools_spent_non_negative', t.spent),
    nonNegative('boost_pools_withdrawn_non_negative', t.withdrawn),
  ],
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
    nonNegative('boost_grants_usdc_spent_non_negative', t.usdcSpent),
    nonNegative('boost_grants_stock_amount_non_negative', t.stockAmount),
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
  (t) => [
    primaryKey({ columns: [t.chainId, t.grantId] }),
    index().on(t.sponsor),
    index().on(t.member),
    nonNegative('allowances_balance_non_negative', t.balance),
    nonNegative('allowances_weekly_cap_non_negative', t.weeklyCap),
    nonNegative('allowances_per_buy_cap_non_negative', t.perBuyCap),
    nonNegative('allowances_spent_this_week_non_negative', t.spentThisWeek),
  ],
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
    nonNegative('allowance_requests_amount_non_negative', t.amount),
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
  (t) => [
    primaryKey({ columns: [t.chainId, t.tx, t.logIndex] }),
    index().on(t.chainId, t.grantId, t.at),
    nonNegative('allowance_buys_usdc_in_non_negative', t.usdcIn),
    nonNegative('allowance_buys_stock_out_non_negative', t.stockOut),
  ],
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
  (t) => [
    unique().on(t.key, t.userId),
    // Squad chat's push throttle: user_id IN (...) AND sent_at > now() - 2 min. The (key, user_id) unique
    // index cannot serve that (its leading column is matched with LIKE 'prefix%').
    index().on(t.userId, t.sentAt),
  ],
);

/**
 * Pushes claimed for sending and not yet delivered. A row is written before the send (so two senders
 * never both send it), deleted once Expo accepts the push for at least one of the user's devices (the
 * (key, user) pair then moves to `notifications_sent`), and retried after a transient failure until
 * `attempts` reaches the cap. Rows at the cap are dead: kept a while so a re-indexed event can't resend.
 */
export const pushOutbox = pgTable(
  'push_outbox',
  {
    key: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    body: text().notNull(),
    data: jsonb().$type<Record<string, unknown>>(),
    /** Failed sends so far. */
    attempts: integer().notNull().default(0),
    /** Not picked up for a retry before this (also the lease while a send is in flight). */
    nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastError: text(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.key, t.userId] }),
    check('push_outbox_attempts_non_negative', sql`${t.attempts} >= 0`),
    // The retry pass: attempts < cap AND next_attempt_at <= now().
    index().on(t.nextAttemptAt),
    index().on(t.userId),
  ],
);

/**
 * Expo push tickets waiting for their receipt. Expo only says whether a push reached Apple / Google
 * about 15 minutes after the send (the second stage); the worker reads the receipts then, deletes
 * tokens that come back DeviceNotRegistered, and drops the row. Rows older than a day are swept.
 */
export const pushReceipts = pgTable(
  'push_receipts',
  {
    ticketId: text().primaryKey(),
    token: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    pushKey: text().notNull(),
    createdAt: createdAt(),
  },
  // The receipt pass: created_at <= now() - 15 min, oldest first.
  (t) => [index().on(t.createdAt), index().on(t.userId)],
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
export const oauthCodes = pgTable(
  'oauth_codes',
  {
    codeHash: text().primaryKey(),
    clientId: text()
      .notNull()
      .references(() => oauthClients.id, { onDelete: 'cascade' }),
    address: address().notNull(),
    redirectUri: text().notNull(),
    codeChallenge: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  // Swept by expiry on every approval.
  (t) => [index().on(t.expiresAt)],
);

/** A person's AI app linked to their Stokd account. Revoking it kills its tokens on the next call. */
export const agentConnections = pgTable(
  'agent_connections',
  {
    id: uuid().primaryKey().defaultRandom(),
    address: address().notNull(),
    clientId: text()
      .notNull()
      .references(() => oauthClients.id, { onDelete: 'cascade' }),
    clientName: text().notNull(),
    refreshHash: text().notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index().on(t.address),
    // Every token refresh looks the connection up by this hash; unique also makes a collision impossible.
    uniqueIndex().on(t.refreshHash),
    check('agent_connections_address_lower', sql`${t.address} = lower(${t.address})`),
  ],
);

/**
 * What an agent may spend for a person: a per-buy cap Stokd enforces, and a daily cap the person signed
 * as a Base Account spend permission (enforced on chain). `permission` is the signed permission as the
 * wallet returned it.
 */
export const agentLimits = pgTable(
  'agent_limits',
  {
    address: address().primaryKey(),
    perTrade: uint().notNull(),
    daily: uint().notNull(),
    chainId: integer().notNull(),
    permission: jsonb().$type<Record<string, unknown>>().notNull(),
    permissionHash: text(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  // Same rule PUT /v1/me/agent-limits checks: above zero and no more than the daily cap.
  (t) => [check('agent_limits_caps', sql`${t.perTrade} > 0 and ${t.perTrade} <= ${t.daily}`)],
);

/**
 * Every Relay buy this server built, and for whom. An order is recorded (xstock_orders) only for a request id
 * found here under the same user: a request id is public on chain, so otherwise anyone could file someone
 * else's purchase as their own and get Stokd's receipt for it. The amount is the one the server quoted.
 */
export const relayIntents = pgTable(
  'relay_intents',
  {
    requestId: text().primaryKey(),
    userId: uuid().notNull().references(() => users.id, { onDelete: 'cascade' }),
    mint: text().notNull(),
    amountIn: uint().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.createdAt),
    check('relay_intents_request_id_format', sql`${t.requestId} ~ '^0x[0-9a-f]{64}$'`),
    check('relay_intents_amount_in_nonneg', sql`${t.amountIn} >= 0`),
  ],
);

/**
 * A buy of a stock that isn't on Base: USDC paid on Base, the xStock delivered on Solana by Relay. Both
 * transactions are kept so the buy can be proven on each chain.
 */
export const xstockOrders = pgTable(
  'xstock_orders',
  {
    /** Relay's request id (0x + 64 hex). */
    requestId: text().primaryKey(),
    userId: uuid().notNull().references(() => users.id, { onDelete: 'cascade' }),
    side: text().notNull().default('buy'),
    symbol: text().notNull(),
    mint: text().notNull(),
    /** USDC base units paid on Base. */
    amountIn: uint().notNull(),
    /** xStock base units expected at quote time; the delivered amount once filled. */
    amountOut: uint(),
    /** pending | success | failure | refund */
    status: text().notNull().default('pending'),
    baseTx: text(),
    solanaTx: text(),
    /** relay: one Base signature, Relay delivers the token. ondo: Relay delivers USDC to Solana, then a Jupiter order the Solana key signs. */
    route: text().notNull().default('relay'),
    /** Whose token was bought: xstocks | backpack | ondo. */
    issuer: text().notNull().default('xstocks'),
    /** Ondo orders only: bridging | awaiting_signature | swapping | done | failed, and returning | returned when the USDC is brought back to Base (equivalents/ondo.ts). */
    stage: text(),
    /** Where the order was started: phone | web. A web Ondo order waits for the linked phone to sign the Solana step. */
    origin: text().notNull().default('phone'),
    /** Jupiter leg of an Ondo order: { requestId, inAmount, outAmount, signature }. */
    jupiter: jsonb(),
    /** EAS attestation on Base recording the delivery (base.easscan.org). */
    attestationUid: text(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId, t.createdAt), index().on(t.stage)],
);

/**
 * Signing in on the web with the phone: the website shows a QR for `id`, the signed-in app approves it,
 * and the website (which alone holds the secret behind `secretHash`) collects one session for that address.
 */
export const devicePairings = pgTable(
  'device_pairings',
  {
    id: text().primaryKey(),
    /** sha256 of the secret only the website knows, base64url. */
    secretHash: text().notNull(),
    /** Short "Chrome on Mac" description, shown on the phone before approving. */
    device: text().notNull(),
    /** Set by the phone that approved. */
    address: address(),
    approvedAt: timestamp({ withTimezone: true }),
    declinedAt: timestamp({ withTimezone: true }),
    /** Set once the website has taken its session, so it can never be taken twice. */
    claimedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.expiresAt)],
);

/**
 * The Base receipt (EAS attestation) for an xstock_orders row, while it's being written: receipts/worker.ts.
 * The signed transaction is saved before it's broadcast, so a crash or a failed write never leads to a second
 * attestation: the next pass re-sends the same bytes or reads their receipt. The finished UID is also copied to
 * xstock_orders.attestation_uid, which is what the apps read.
 */
export const orderReceipts = pgTable('order_receipts', {
  requestId: text()
    .primaryKey()
    .references(() => xstockOrders.requestId, { onDelete: 'cascade' }),
  /** Raw signed EAS.attest transaction of the current attempt (0x hex). */
  signedTx: text(),
  txHash: text(),
  signedAt: timestamp({ withTimezone: true }),
  tries: integer().notNull().default(0),
  /** Not before: the claim lease and the retry backoff. */
  nextAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastError: text(),
  /** The attestation UID once it's on Base. */
  uid: text(),
  /** The buyer's Solana token account the delivery went to (read from the delivery transaction): their balance. */
  tokenAccount: text(),
  createdAt: createdAt(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
