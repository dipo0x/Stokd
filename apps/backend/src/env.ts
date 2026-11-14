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

  CHAIN_ID: z.coerce.number().int().refine((v) => v === 8453 || v === 84532, 'must be 8453 or 84532'),
  RPC_URL: z.string().url(),
  /** Base mainnet RPC used only to read stock prices (Chainlink feeds live on mainnet), whatever CHAIN_ID is. */
  MARKET_RPC_URL: z.string().url().default('https://mainnet.base.org'),
  SQUAD_ADDRESS: optionalAddress,
  BOOST_ADDRESS: optionalAddress,
  USDC_ADDRESS: optionalAddress,
  INDEXER_START_BLOCK: z.coerce.bigint().default(0n),
  INDEXER_CONFIRMATIONS: z.coerce.bigint().default(2n),

  /** Shared cache (stock list, prices, charts, squads). Without it each process caches in memory. */
  REDIS_URL: optionalString,

  CDP_PAYMASTER_URL: optionalString,
  EXPO_ACCESS_TOKEN: optionalString,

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
