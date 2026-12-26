import pino from 'pino';
import { isAddress, type Address } from 'viem';
import { z } from 'zod';

import { scrubbing } from './logScrub.js';

const optionalAddress = z
  .string()
  .trim()
  .transform((v) => (v === '' ? undefined : v))
  .optional()
  .refine((v) => v === undefined || isAddress(v), 'must be a 0x address')
  .transform((v) => v?.toLowerCase() as Address | undefined);

const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  /**
   * Comma-separated browser origins allowed to call the API with credentials (the website's session cookies),
   * e.g. `https://www.stokdapp.xyz,https://stokdapp.xyz`. Exact origins only: a wildcard would let every site
   * it matches make signed-in requests, so an entry with `*` stops the boot. The CSRF check (auth/csrf.ts)
   * compares the Origin header against this same list.
   */
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    )
    .refine((list) => list.every((o) => !o.includes('*')), 'CORS_ORIGINS takes exact origins only, no wildcards')
    .refine((list) => list.every((o) => /^https?:\/\/[^/\s]+$/.test(o)), 'each CORS_ORIGINS entry is scheme://host[:port], no path'),

  DATABASE_URL: z.string().url(),

  /** Signs session tokens, and nothing else (auth/keys.ts gives every other job its own key). */
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  /**
   * Peppers account PINs (auth/pin.ts). Set it, and keep it: four digits are only safe while this stays secret,
   * and a PIN can't be re-hashed without the digits, so changing it stops every PIN hashed with it. Unset, a key
   * derived from JWT_SECRET is used, which ties the PINs to JWT_SECRET.
   */
  PIN_PEPPER: optionalString.refine((v) => v === undefined || v.length >= 32, 'PIN_PEPPER must be at least 32 characters'),
  /** Signs the access tokens agents (MCP clients) get. Unset: a key derived from JWT_SECRET. Changing it signs agents out for at most an hour. */
  AGENT_TOKEN_SECRET: optionalString.refine((v) => v === undefined || v.length >= 32, 'AGENT_TOKEN_SECRET must be at least 32 characters'),
  /**
   * Whether the old 30-day session tokens still work. On by default: app builds from before refresh tokens
   * (and a website tab opened before the switch) send no X-Stokd-Client header and only know that token.
   * Turn it off once those builds are gone; every session is then a 15-minute access token plus a refresh token.
   */
  LEGACY_SESSIONS: z.stringbool().default(true),
  SIWE_DOMAIN: z.string().min(1),
  /**
   * Other domains a wallet may put in a sign-in message it writes itself (comma separated). Empty by default:
   * both apps sign the message this server writes. A wallet's own domain here (keys.coinbase.com, say) would
   * let any other app ask that wallet for a sign-in around one of our nonces and replay it to us.
   */
  SIWE_EXTRA_DOMAINS: z.string().default(''),

  /**
   * Passkey relying party: the domain the app's passkeys belong to. It must serve
   * /.well-known/apple-app-site-association (webcredentials) and match ios.associatedDomains in the app.
   */
  PASSKEY_RP_ID: z.string().trim().default('www.stokdapp.xyz'),
  /**
   * Origins a passkey response may come from (comma separated). iOS reports https://<rp id>; Android
   * reports android:apk-key-hash:<hash of the signing cert>, so add that when Android passkeys go live.
   */
  PASSKEY_ORIGINS: z
    .string()
    .default('https://www.stokdapp.xyz')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),

  /** Stokd runs on Base mainnet only. Any other value (an old deploy setting, say) is read as 8453. */
  CHAIN_ID: z.coerce.number().int().default(8453).transform((): 8453 => 8453),
  /** Chain the Squad and Boost contracts live on: 8453 (Base mainnet) or 84532 (Base Sepolia, for testing squads). */
  SQUAD_CHAIN_ID: z.coerce.number().int().refine((v) => v === 8453 || v === 84532, 'must be 8453 or 84532').default(8453),
  /** RPC for SQUAD_CHAIN_ID. */
  RPC_URL: z.string().url().default('https://mainnet.base.org'),
  /** Base mainnet RPC used to read stock prices (Chainlink feeds). */
  MARKET_RPC_URL: z.string().url().default('https://mainnet.base.org'),
  /**
   * Alchemy API key (free plan). Optional; everything it does has a fallback. Puts Alchemy's Base and Solana RPC ahead
   * of the public ones, backs up transfer history, balances and prices. See providers/alchemy.ts.
   */
  ALCHEMY_API_KEY: optionalString,
  /** Alchemy Notify: the Address Activity webhook's id, its signing key, and the account auth token that edits it. */
  ALCHEMY_WEBHOOK_ID: optionalString,
  ALCHEMY_WEBHOOK_SIGNING_KEY: optionalString,
  ALCHEMY_AUTH_TOKEN: optionalString,
  /** Alchemy Gas Manager policy, the backup paymaster when the CDP one fails. Needs ALCHEMY_API_KEY. */
  ALCHEMY_GAS_POLICY_ID: optionalString,
  /** Moralis API key (free plan). Optional. Backup transfers and balances, plus cost and profit. See providers/moralis.ts. */
  MORALIS_API_KEY: optionalString,
  /** Moralis Streams: the stream's id and the account's streams secret (it signs each delivery). */
  MORALIS_STREAM_ID: optionalString,
  MORALIS_STREAM_SECRET: optionalString,
  /** Testnet only: JSON map of stock symbol to the test token standing in for it, e.g. {"NVDAc":"0x..."}. */
  TESTNET_STOCKS: optionalString,
  SQUAD_ADDRESS: optionalAddress,
  BOOST_ADDRESS: optionalAddress,
  /** Allowance (sponsored squads) contract. Optional; the indexer and the allowance routes idle without it. */
  ALLOWANCE_ADDRESS: optionalAddress,
  USDC_ADDRESS: optionalAddress,
  INDEXER_START_BLOCK: z.coerce.bigint().default(0n),
  INDEXER_CONFIRMATIONS: z.coerce.bigint().default(2n),

  /** Shared cache (stock list, prices, charts, squads). Without it each process caches in memory. */
  REDIS_URL: optionalString,
  /** Postgres pool size (read by db/client.ts; validated here so a typo fails the boot). */
  DB_POOL_MAX: z.coerce.number().int().min(1).max(200).optional(),
  /** Tags Postgres connections (application_name) so the API and worker are told apart. Read by db/client.ts. */
  STOKD_PROCESS: z.string().trim().regex(/^[a-z0-9_-]{1,32}$/, 'lowercase letters, digits, - or _').optional(),
  /**
   * Reverse proxies in front of the API whose X-Forwarded-For entries are trusted (Render's edge = 1; verify in the logs).
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(1),
  /** Header the edge sets to the real client IP, e.g. true-client-ip behind Cloudflare. See clientIp.ts before setting it. */
  CLIENT_IP_HEADER: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{1,64}$/, 'a header name')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  /** Postgres timeouts, read by db/client.ts (validated here so a typo fails the boot). */
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(100).optional(),
  DB_IDLE_TX_TIMEOUT_MS: z.coerce.number().int().min(100).optional(),
  DB_LOCK_TIMEOUT_MS: z.coerce.number().int().min(100).optional(),
  /** How long SIGTERM waits for in-flight requests, the indexer batch and the jobs before exiting anyway. */
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).default(20_000),

  /** Onramper (bank transfer and card top-ups). Both must be set to turn top-ups on. */
  ONRAMPER_API_KEY: optionalString,
  /** Ed25519 private key (PEM) registered with Onramper for signing checkout links. \n is allowed. */
  ONRAMPER_SIGNING_KEY: optionalString,

  CDP_PAYMASTER_URL: optionalString,
  EXPO_ACCESS_TOKEN: optionalString,

  /** Resend API key. With no key, email is switched off: nothing is sent and nothing breaks. */
  RESEND_API_KEY: optionalString,
  /** Sender. The domain must be verified in Resend (DKIM/SPF) before real mail leaves. */
  EMAIL_FROM: z.string().trim().default('Stokd <hello@stokdapp.xyz>'),
  /** Where emails link to. */
  APP_URL: z.string().trim().url().default('https://www.stokdapp.xyz'),
  /** Public base of this API, for the one-click unsubscribe link. */
  API_PUBLIC_URL: z.string().trim().url().default('https://api.stokdapp.xyz'),
  /** Privy server credentials, used only to read the verified email behind a wallet. */
  PRIVY_APP_ID: optionalString,
  PRIVY_APP_SECRET: optionalString,

  /** Anthropic API key for Ask Stokd. Without it the ask route answers 503 and nothing else changes. */
  ANTHROPIC_API_KEY: optionalString,
  /**
   * Who may open the admin dashboard (/admin on the website): wallet addresses and/or account emails, comma separated.
   * An admin signs in the ordinary way; the API then checks the session's wallet, or that wallet's verified email,
   * against these lists. Both empty: nobody is an admin and every /v1/admin route answers 403.
   */
  ADMIN_ADDRESSES: z
    .string()
    .default('')
    .transform((v) => new Set(v.split(',').map((s) => s.trim().toLowerCase()).filter((s) => /^0x[0-9a-f]{40}$/.test(s)))),
  ADMIN_EMAILS: z
    .string()
    .default('')
    .transform((v) => new Set(v.split(',').map((s) => s.trim().toLowerCase()).filter((s) => s.includes('@')))),
  /**
   * Private key of the address AI agents spend through (the "spender" in each person's Base Account spend
   * permission). It can only pull what each person signed for, up to their daily cap. Unset: agents can look
   * but not buy, and the limits page says so.
   */
  AGENT_SPENDER_KEY: optionalString,

  /** Solana RPC for reading xStock balances (stocks not on Base). The public endpoint works but is rate limited. */
  SOLANA_RPC_URL: z.string().url().default('https://api.mainnet-beta.solana.com'),
  /** Relay API key (optional): lifts Relay's rate limit for cross-chain xStock buys. */
  RELAY_API_KEY: optionalString,
  /** Jupiter API key (optional, free at developers.jup.ag/portal): lifts the keyless 0.5 req/s limit on Ondo orders. */
  JUPITER_API_KEY: optionalString,

  /**
   * Private key of Stokd's quote key (chain/quotes.ts): signs the price floor for squad fills and grant buys.
   * Its address is the `quoteSigner` the Squad and Allowance contracts are deployed with. Holds no funds.
   * Unset: fills and grant buys are refused.
   */
  QUOTE_SIGNER_KEY: optionalString.refine((v) => v === undefined || /^0x[0-9a-fA-F]{64}$/.test(v), 'must be a 0x private key'),

  /**
   * Receipts on Base (receipts/worker.ts): private key of Stokd's EAS attester. It writes one attestation per
   * purchase delivered on Solana and pays its gas (well under a cent each), so it holds a little ETH on Base and
   * nothing else. Unset (or EAS_SCHEMA_UID unset): receipts are off and nothing else changes.
   */
  EAS_ATTESTER_KEY: optionalString.refine((v) => v === undefined || /^0x[0-9a-fA-F]{64}$/.test(v), 'must be a 0x private key'),
  /** UID of the receipt schema on Base, printed by scripts/register-receipt-schema.ts. */
  EAS_SCHEMA_UID: optionalString.refine((v) => v === undefined || /^0x[0-9a-fA-F]{64}$/.test(v), 'must be a 0x schema UID (32 bytes)'),

  /** Enables POST /v1/auth/dev, a stand-in for passkey sign-in. Never in production. */
  DEV_AUTH: z.stringbool().default(false),
})
  .refine((e) => !(e.DEV_AUTH && e.NODE_ENV === 'production'), {
    message: 'DEV_AUTH must be off in production',
    path: ['DEV_AUTH'],
  })
  // Production talks to the outside world over TLS only.
  .refine((e) => e.NODE_ENV !== 'production' || [e.RPC_URL, e.MARKET_RPC_URL, e.APP_URL, e.API_PUBLIC_URL].every((u) => u.startsWith('https://')), {
    message: 'RPC_URL, MARKET_RPC_URL, APP_URL and API_PUBLIC_URL must be https:// in production',
    path: ['NODE_ENV'],
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Zod's pretty error names the variable and the rule it broke; it never echoes the value, so no secret is printed.
  console.error(JSON.stringify({ level: 'fatal', msg: 'Invalid environment', issues: z.prettifyError(parsed.error) }));
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;

/**
 * Structured JSON logger for code outside a request (cache, market sources, indexer, jobs). Request
 * logs come from Fastify's own pino instance, which carries the request id. Secret-shaped fields are
 * redacted wherever they appear, so a logged error or config object can't leak a key.
 */
export const log = pino({
  level: env.LOG_LEVEL,
  base: { service: 'stokd-backend', pid: process.pid },
  // Secrets inside text too (an RPC error quoting a keyed URL): logScrub.ts.
  ...scrubbing,
  redact: {
    paths: [
      'authorization',
      '*.authorization',
      'headers.authorization',
      '*.headers.authorization',
      'token',
      '*.token',
      'cookie',
      '*.cookie',
      'headers.cookie',
      '*.headers.cookie',
      'refreshToken',
      '*.refreshToken',
      'accessToken',
      '*.accessToken',
      'apiKey',
      '*.apiKey',
      'privateKey',
      '*.privateKey',
      'secret',
      '*.secret',
      'password',
      '*.password',
    ],
    censor: '[redacted]',
  },
});
