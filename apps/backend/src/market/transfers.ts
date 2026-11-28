/**
 * A wallet's ERC-20 transfers on Base, from whichever source is answering.
 *
 * Providers are tried in order, each behind its own circuit breaker:
 *   1. Blockscout (public, free). It sits behind a Cloudflare bot check that answers servers with 403, so it can
 *      go from working to blocked without warning.
 *   2. Alchemy (alchemy_getAssetTransfers), when ALCHEMY_API_KEY is set. The free plan is enough for this.
 *   3. Moralis (wallet ERC-20 transfers), when MORALIS_API_KEY is set. A different company on different servers, so
 *      it is still there when the other two are not.
 *
 * After FAIL_THRESHOLD failures in a row a provider is skipped for OPEN_MS, so a blocked one costs nothing while the
 * next takes over; after that one call is let through to see whether it is back. Null means every provider failed.
 * (Blockscout PRO is not used: it is a paid plan.)
 */
import { env, log as rootLog } from '../env.js';

const log = rootLog.child({ mod: 'transfers' });

export type Network = 'mainnet' | 'testnet';

/** One ERC-20 transfer, the same whichever provider it came from. Addresses are lowercase. */
export type Erc20Transfer = {
  token: string;
  from: string;
  to: string;
  /** Raw token units. */
  raw: bigint;
  decimals: number;
  hash: string;
  logIndex: number;
  /** ISO time. */
  at: string;
};

const TIMEOUT_MS = 8_000;
const MAX_ITEMS = 100;
const FAIL_THRESHOLD = 2;
const OPEN_MS = 60_000;

// ---------------------------------------------------------------- circuit breaker (per provider)

const breakers = new Map<string, { fails: number; openUntil: number }>();

const isOpen = (name: string) => (breakers.get(name)?.openUntil ?? 0) > Date.now();
const markOk = (name: string) => {
  if (breakers.has(name)) log.info({ provider: name }, 'transfers provider back');
  breakers.delete(name);
};
function markFailed(name: string, why: string) {
  const b = breakers.get(name) ?? { fails: 0, openUntil: 0 };
  b.fails++;
  if (b.fails >= FAIL_THRESHOLD) {
    b.openUntil = Date.now() + OPEN_MS;
    b.fails = FAIL_THRESHOLD - 1; // one more failure after the pause re-opens it
    log.warn({ provider: name, why, openForMs: OPEN_MS }, 'transfers circuit open');
  } else {
    log.warn({ provider: name, why }, 'transfers provider failed');
  }
  breakers.set(name, b);
}

/** For tests: forget every breaker. */
export function resetTransferBreakers() {
  breakers.clear();
}

// ---------------------------------------------------------------- providers

type Provider = { name: string; enabled: () => boolean; run: (network: Network, address: string) => Promise<Erc20Transfer[]> };

const BLOCKSCOUT = {
  mainnet: 'https://base.blockscout.com',
  testnet: 'https://base-sepolia.blockscout.com',
} as const;

const blockscout: Provider = {
  name: 'blockscout',
  enabled: () => true,
  async run(network, address) {
    const res = await fetch(`${BLOCKSCOUT[network]}/api/v2/addresses/${address}/token-transfers?type=ERC-20`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json' },
    });
    // Any non-200, including the 403 bot-check page, is a failure of this provider (unlike an ordinary 4xx).
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`blockscout returned ${res.status}`);
    }
    const json = (await res.json()) as { items?: Record<string, any>[] };
    const out: Erc20Transfer[] = [];
    for (const t of json.items ?? []) {
      out.push({
        token: String(t.token?.address_hash ?? t.token?.address ?? '').toLowerCase(),
        from: String(t.from?.hash ?? '').toLowerCase(),
        to: String(t.to?.hash ?? '').toLowerCase(),
        raw: BigInt(t.total?.value ?? '0'),
        decimals: Number(t.total?.decimals ?? t.token?.decimals ?? 18),
        hash: String(t.transaction_hash ?? t.tx_hash ?? ''),
        logIndex: Number(t.log_index ?? 0),
        at: new Date(t.timestamp ?? Date.now()).toISOString(),
      });
    }
    return out;
  },
};

const ALCHEMY_HOST = { mainnet: 'base-mainnet', testnet: 'base-sepolia' } as const;

type AlchemyTransfer = {
  hash?: string;
  uniqueId?: string;
  from?: string;
  to?: string | null;
  rawContract?: { value?: string | null; address?: string | null; decimal?: string | null };
  metadata?: { blockTimestamp?: string };
};

/** "0xabc…:log:592" -> 592 (Alchemy's unique id ends with the log index in decimal). */
const logIndexOf = (uniqueId: string | undefined) => {
  const index = uniqueId?.split(':log:')[1];
  return index ? Number.parseInt(index, 10) || 0 : 0;
};

const alchemy: Provider = {
  name: 'alchemy',
  enabled: () => Boolean(env.ALCHEMY_API_KEY),
  async run(network, address) {
    const key = env.ALCHEMY_API_KEY;
    if (!key) throw new Error('alchemy is not configured');
    const call = async (side: 'fromAddress' | 'toAddress') => {
      const res = await fetch(`https://${ALCHEMY_HOST[network]}.g.alchemy.com/v2/${key}`, {
        method: 'POST',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'alchemy_getAssetTransfers',
          params: [{ [side]: address, category: ['erc20'], order: 'desc', maxCount: `0x${MAX_ITEMS.toString(16)}`, withMetadata: true, excludeZeroValue: true }],
        }),
      });
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        throw new Error(`alchemy returned ${res.status}`);
      }
      const json = (await res.json()) as { result?: { transfers?: AlchemyTransfer[] }; error?: { message?: string } };
      if (json.error) throw new Error(`alchemy: ${json.error.message ?? 'error'}`);
      return json.result?.transfers ?? [];
    };
    // The API filters on one side at a time: money out of the wallet, then money in.
    const [sent, received] = await Promise.all([call('fromAddress'), call('toAddress')]);
    const out: Erc20Transfer[] = [];
    for (const t of [...sent, ...received]) {
      const token = t.rawContract?.address;
      const value = t.rawContract?.value;
      if (!token || !value || !t.from || !t.to) continue;
      out.push({
        token: token.toLowerCase(),
        from: t.from.toLowerCase(),
        to: t.to.toLowerCase(),
        raw: BigInt(value),
        decimals: t.rawContract?.decimal ? Number.parseInt(t.rawContract.decimal, 16) : 18,
        hash: t.hash ?? '',
        logIndex: logIndexOf(t.uniqueId),
        at: new Date(t.metadata?.blockTimestamp ?? Date.now()).toISOString(),
      });
    }
    // A transfer from the wallet to itself would appear on both sides.
    const seen = new Set<string>();
    return out
      .filter((t) => {
        const id = `${t.hash}-${t.logIndex}`;
        return seen.has(id) ? false : (seen.add(id), true);
      })
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, MAX_ITEMS);
  },
};

type MoralisTransfer = {
  address?: string;
  from_address?: string;
  to_address?: string | null;
  value?: string;
  token_decimals?: string | number | null;
  transaction_hash?: string;
  log_index?: number | string;
  block_timestamp?: string;
};

const MORALIS_CHAIN = { mainnet: 'base', testnet: 'base sepolia' } as const;

const moralis: Provider = {
  name: 'moralis',
  enabled: () => Boolean(env.MORALIS_API_KEY),
  async run(network, address) {
    const key = env.MORALIS_API_KEY;
    if (!key) throw new Error('moralis is not configured');
    const query = new URLSearchParams({ chain: MORALIS_CHAIN[network], limit: String(MAX_ITEMS), order: 'DESC' });
    const res = await fetch(`https://deep-index.moralis.io/api/v2.2/${address}/erc20/transfers?${query}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json', 'x-api-key': key },
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`moralis returned ${res.status}`);
    }
    const json = (await res.json()) as { result?: MoralisTransfer[] };
    const out: Erc20Transfer[] = [];
    // One call covers both directions of the wallet.
    for (const t of json.result ?? []) {
      if (!t.address || !t.value || !t.from_address || !t.to_address) continue;
      out.push({
        token: t.address.toLowerCase(),
        from: t.from_address.toLowerCase(),
        to: t.to_address.toLowerCase(),
        raw: BigInt(t.value),
        decimals: Number(t.token_decimals ?? 18),
        hash: t.transaction_hash ?? '',
        logIndex: Number(t.log_index ?? 0),
        at: new Date(t.block_timestamp ?? Date.now()).toISOString(),
      });
    }
    return out;
  },
};

/** In order of preference. A backup only takes part once its key is set. */
function providers(): Provider[] {
  return [blockscout, alchemy, moralis].filter((p) => p.enabled());
}

/**
 * This wallet's recent ERC-20 transfers from the first provider that answers; null if none does.
 */
export async function erc20Transfers(network: Network, address: string): Promise<Erc20Transfer[] | null> {
  const wallet = address.toLowerCase();
  let skipped = 0;
  for (const p of providers()) {
    if (isOpen(p.name)) {
      skipped++;
      continue;
    }
    try {
      const out = await p.run(network, wallet);
      markOk(p.name);
      return out;
    } catch (err) {
      markFailed(p.name, (err as Error).message);
    }
  }
  if (skipped > 0) log.warn({ skipped }, 'transfers: providers paused and the rest failed');
  return null;
}
