import { isAddress, type Address } from 'viem';
import { z } from 'zod';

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
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),

  DATABASE_URL: z.string().url(),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  SIWE_DOMAIN: z.string().min(1),
  /** Other domains a wallet may put in the sign-in message it writes itself (comma separated). */
  SIWE_EXTRA_DOMAINS: z.string().default('keys.coinbase.com'),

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
  APP_URL: z.string().trim().default('https://www.stokdapp.xyz'),
  /** Public base of this API, for the one-click unsubscribe link. */
  API_PUBLIC_URL: z.string().trim().default('https://api-production-e68c2eb6.up.railway.app'),
  /** Privy server credentials, used only to read the verified email behind a wallet. */
  PRIVY_APP_ID: optionalString,
  PRIVY_APP_SECRET: optionalString,

  /** Anthropic API key for Ask Stokd. Without it the ask route answers 503 and nothing else changes. */
  ANTHROPIC_API_KEY: optionalString,
  /**
   * Private key of the address AI agents spend through (the "spender" in each person's Base Account spend
   * permission). It can only pull what each person signed for, up to their daily cap. Unset: agents can look
   * but not buy, and the limits page says so.
   */
  AGENT_SPENDER_KEY: optionalString,

  /** Enables POST /v1/auth/dev, a stand-in for passkey sign-in. Never in production. */
  DEV_AUTH: z.stringbool().default(false),
}).refine((e) => !(e.DEV_AUTH && e.NODE_ENV === 'production'), {
  message: 'DEV_AUTH must be off in production',
  path: ['DEV_AUTH'],
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment:\n' + z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;
