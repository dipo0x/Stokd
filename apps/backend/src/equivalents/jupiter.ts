/**
 * Jupiter's swap API on Solana, for the Ondo leg: Ondo Stocks are priced only by market makers through
 * Jupiter's RFQ system (JupiterZ); no AMM or bridge reaches them.
 *
 * Endpoint: Swap API V2 (`GET /swap/v2/order`, `POST /swap/v2/execute`), which replaced Ultra and routes
 * JupiterZ with Metis, Dflow and OKX. Checked live on 22-23 Nov 2026: it answers without a key (0.5 requests a
 * second on api.jup.ag); JUPITER_API_KEY (free from developers.jup.ag/portal) only lifts the rate limit.
 * Price checks use lite-api.jup.ag so they don't spend the budget people's orders need.
 */
import { env, log as rootLog } from '../env.js';
import { HttpError } from '../http.js';

const log = rootLog.child({ mod: 'jupiter' });

const SWAP = 'https://api.jup.ag/swap/v2';
const SWAP_LITE = 'https://lite-api.jup.ag/swap/v2';
export const SOLANA_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export type JupOrder = {
  requestId: string;
  inAmount: string;
  outAmount: string;
  router: string;
  /** Base64 unsigned transaction; null without a taker, "" when it couldn't be built (see errorCode). */
  transaction: string | null;
  errorCode?: number;
  errorMessage?: string;
  gasless?: boolean;
  feeBps?: number;
  signatureFeePayer?: string | null;
  /** RFQ quote expiry (JupiterZ), ISO or epoch, as Jupiter gives it. */
  expireAt?: string | number | null;
  lastValidBlockHeight?: string | null;
  priceImpact?: number | null;
};

export type JupExecute = {
  status: 'Success' | 'Failed';
  signature?: string;
  code: number;
  totalInputAmount?: string;
  totalOutputAmount?: string;
  error?: string;
};

/** Jupiter's answer when Ondo isn't trading: "Trading is not available outside of market hours." */
export const isClosedMessage = (message: string | undefined) => !!message && /outside of market hours|market (is )?closed/i.test(message);

export class JupiterError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly closed: boolean,
  ) {
    super(message);
  }
}

const headers = () => ({ accept: 'application/json', ...(env.JUPITER_API_KEY && { 'x-api-key': env.JUPITER_API_KEY }) });

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...init, headers: { ...headers(), ...init?.headers }, signal: AbortSignal.timeout(20_000) });
    const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (res.ok && body) return body;
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 2_500 * (attempt + 1)));
      continue;
    }
    const message = body?.error ?? `Jupiter ${res.status}`;
    if (!isClosedMessage(message)) log.warn({ status: res.status, message }, 'jupiter refused');
    throw new JupiterError(res.status, message, isClosedMessage(message));
  }
}

/**
 * An order: with `taker`, a transaction for that Solana address to sign; without, a price only.
 * `lite` sends price checks to the keyless lite host.
 */
export function jupiterOrder(p: { inputMint: string; outputMint: string; amount: string; taker?: string; lite?: boolean }) {
  const q = new URLSearchParams({ inputMint: p.inputMint, outputMint: p.outputMint, amount: p.amount, ...(p.taker && { taker: p.taker }) });
  return call<JupOrder>(`${p.lite && !env.JUPITER_API_KEY ? SWAP_LITE : SWAP}/order?${q}`);
}

/** Lands a signed order. Jupiter co-signs with the market maker (JupiterZ) and broadcasts. */
export function jupiterExecute(signedTransaction: string, requestId: string) {
  return call<JupExecute>(`${SWAP}/execute`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ signedTransaction, requestId }),
  });
}

/** What an /execute code means for the person. RFQ quotes expire in seconds, so -2003 just means "ask again". */
export function executeOutcome(r: JupExecute): 'done' | 'expired' | 'failed' {
  if (r.status === 'Success' && r.code === 0) return 'done';
  if (r.code === -2003 || r.code === -1005 || r.code === -1004 || r.code === -1) return 'expired';
  return 'failed';
}

/** Turns a Jupiter refusal into the API's error, keeping "market closed" distinct. */
export function asHttp(err: unknown): never {
  if (err instanceof JupiterError) {
    if (err.closed) throw new HttpError(409, 'market_closed', 'Ondo stocks trade Sunday 8pm to Friday 8pm New York time. Try again when the market opens.');
    throw new HttpError(502, 'upstream', err.message);
  }
  throw err;
}
