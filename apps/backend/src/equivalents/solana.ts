/** Read-only Solana RPC calls for the Ondo route, plus sending a transaction the person's own key signed. */
import { env } from '../env.js';
import { solanaRpc } from '../providers/alchemy.js';
import { HttpError } from '../http.js';
import { SOLANA_USDC } from './jupiter.js';

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(await solanaRpc(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(15_000),
  });
  const d = (await res.json().catch(() => null)) as { result?: T; error?: { message: string } } | null;
  if (!d || d.error || d.result === undefined) throw new HttpError(502, 'solana_rpc', d?.error?.message ?? `Solana RPC ${res.status}`);
  return d.result;
}

type Parsed = { value: { account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }[] };

/** Base units of `mint` held at `owner` across its token accounts. */
export async function tokenBalance(owner: string, mint = SOLANA_USDC): Promise<bigint> {
  const r = await rpc<Parsed>('getTokenAccountsByOwner', [owner, { mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
  return r.value.reduce((s, a) => s + BigInt(a.account.data.parsed.info.tokenAmount.amount), 0n);
}

/** Lamports at `owner`. */
export async function solBalance(owner: string): Promise<number> {
  return (await rpc<{ value: number }>('getBalance', [owner, { commitment: 'confirmed' }])).value;
}

export async function latestBlockhash(): Promise<string> {
  return (await rpc<{ value: { blockhash: string } }>('getLatestBlockhash', [{ commitment: 'finalized' }])).value.blockhash;
}

/** Sends a fully signed transaction (base64). Returns its signature. */
export async function sendTransaction(base64: string): Promise<string> {
  return rpc<string>('sendTransaction', [base64, { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 }]);
}

/** Whether a transaction signature landed: 'ok', 'failed', or null while unknown. */
export async function signatureStatus(signature: string): Promise<'ok' | 'failed' | null> {
  const r = await rpc<{ value: ({ err: unknown; confirmationStatus?: string } | null)[] }>('getSignatureStatuses', [[signature], { searchTransactionHistory: true }]);
  const s = r.value[0];
  if (!s) return null;
  if (s.err) return 'failed';
  return s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized' ? 'ok' : null;
}
