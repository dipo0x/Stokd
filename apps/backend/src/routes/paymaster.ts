/**
 * ERC-7677 paymaster proxy.
 *
 * The app passes `${API_URL}/v1/paymaster` as the `paymasterService` capability to
 * Base Account. We check that the user operation only touches Stokd contracts,
 * then forward it to the CDP paymaster, whose URL (and key) never leaves the server.
 * Configure the same contract allowlist in the CDP portal as a second line of defence.
 */
import type { FastifyInstance } from 'fastify';
import { decodeFunctionData, type Address, type Hex } from 'viem';
import { z } from 'zod';

import { boostAbi, erc20Abi, smartAccountAbi, squadAbi } from '../chain/abi.js';
import { env } from '../env.js';
import { HttpError, keyedLimit } from '../http.js';
import { declaredReason } from '../geo/eligibility.js';
import { alchemyGasOn, alchemyRpcUrl } from '../providers/alchemy.js';

const METHODS = new Set(['pm_getPaymasterStubData', 'pm_getPaymasterData']);
/** Sponsored operations one account can get an hour, and all accounts together a day. */
export const SPONSORED_PER_SENDER_HOUR = 30;
export const SPONSORED_PER_DAY = 3_000;

const rpcBody = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.number(), z.string()]),
  method: z.string().max(64),
  params: z.tuple([
    z.object({ sender: z.string(), callData: z.string() }).loose(), // user op
    z.string(), // entry point
    z.string(), // chain id, hex
  ]).rest(z.unknown()),
});

/** What the app sends to each contract. Anything else on them (owner functions, reads, unknown selectors) is not sponsored. */
const SQUAD_CALLS = new Set<string>(['createSquad', 'takeSeat', 'coverSeat', 'fill', 'refund', 'claimOwed']);
const BOOST_CALLS = new Set<string>(['fundPool', 'vest', 'forfeit', 'withdrawUnspent', 'claimOwed']);
/**
 * The calls that buy stock or put money toward a buy. Gas for these is only sponsored for an account whose
 * owner has declared a country they may trade from and that they are not a US person (geo/eligibility.ts).
 * Refunds, claims and withdrawals stay sponsored for everyone: getting money back is never blocked.
 */
const TRADE_CALLS = new Set<string>(['createSquad', 'takeSeat', 'coverSeat', 'fill', 'fundPool']);

type Call = { target: Address; value: bigint; data: Hex };

function decodeCalls(callData: Hex): Call[] | null {
  try {
    const { functionName, args } = decodeFunctionData({ abi: smartAccountAbi, data: callData });
    if (functionName === 'execute') {
      const [target, value, data] = args;
      return [{ target, value, data }];
    }
    return [...args[0]];
  } catch {
    return null;
  }
}

/** Returns a reason the call is not sponsorable, or null if it is. */
function rejectCall(call: Call): string | null {
  const target = call.target.toLowerCase();
  if (call.value !== 0n) return 'calls that send ETH are not sponsored';
  // Only the functions the app actually calls, decoded against the contract's own ABI: a call that merely
  // points at a Stokd contract (empty data, an unknown selector, an owner function) is not sponsored.
  if (target === env.SQUAD_ADDRESS || target === env.BOOST_ADDRESS) {
    const isSquad = target === env.SQUAD_ADDRESS;
    try {
      const { functionName } = decodeFunctionData({ abi: isSquad ? squadAbi : boostAbi, data: call.data });
      if ((isSquad ? SQUAD_CALLS : BOOST_CALLS).has(functionName)) return null;
    } catch {
      /* fall through */
    }
    return 'not a Stokd function the app uses';
  }
  if (target === env.USDC_ADDRESS) {
    try {
      const { functionName, args } = decodeFunctionData({ abi: erc20Abi, data: call.data });
      const spender = args[0].toLowerCase();
      if (functionName === 'approve' && (spender === env.SQUAD_ADDRESS || spender === env.BOOST_ADDRESS)) return null;
    } catch {
      /* fall through */
    }
    return 'only USDC approvals to Stokd contracts are sponsored';
  }
  return `target ${call.target} is not a Stokd contract`;
}

function isTradeCall(call: Call): boolean {
  const target = call.target.toLowerCase();
  if (target !== env.SQUAD_ADDRESS && target !== env.BOOST_ADDRESS) return false;
  try {
    const { functionName } = decodeFunctionData({ abi: target === env.SQUAD_ADDRESS ? squadAbi : boostAbi, data: call.data });
    return TRADE_CALLS.has(functionName);
  } catch {
    return false;
  }
}

export async function paymasterRoutes(app: FastifyInstance) {
  // Every pm_getPaymasterData answer can be spent as Stokd's gas, and the IP cap alone doesn't stop a script that
  // spreads over many IPs. So also per account (a person sends a handful of operations an hour) and across all
  // accounts per day (a new account costs nothing to make). Stub data is only an estimate and isn't counted.
  // The CDP portal's own per-user and global caps are the backstop for both.
  const perSender = keyedLimit(app, 'paymaster-sender', { max: SPONSORED_PER_SENDER_HOUR, timeWindow: '1 hour' });
  const perDay = keyedLimit(app, 'paymaster-day', { max: SPONSORED_PER_DAY, timeWindow: '1 day' });

  // Unauthenticated by design (the wallet calls it), so cap it per IP: every accepted call spends Stokd's gas budget.
  app.post('/v1/paymaster', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const rpcError = (id: unknown, code: number, message: string) =>
      reply.send({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

    if (upstreams().length === 0 || !env.SQUAD_ADDRESS) {
      return rpcError(null, -32603, 'Paymaster is not configured');
    }

    const parsed = rpcBody.safeParse(req.body);
    if (!parsed.success) return rpcError((req.body as { id?: unknown })?.id, -32602, 'Invalid params');
    const { id, method, params } = parsed.data;

    if (!METHODS.has(method)) return rpcError(id, -32601, `Method ${method} not supported`);
    if (Number(params[2]) !== env.SQUAD_CHAIN_ID) return rpcError(id, -32602, 'Wrong chain');

    const sender = params[0].sender;
    if (!/^0x[0-9a-fA-F]{40}$/.test(sender)) return rpcError(id, -32602, 'Invalid params');

    const calls = decodeCalls(params[0].callData as Hex);
    if (!calls || calls.length === 0) return rpcError(id, -32602, 'Unrecognised account call data');
    // The app sends at most an approval and one or two contract calls in a batch.
    if (calls.length > 4) return rpcError(id, -32602, 'Not sponsored: too many calls in one operation');
    for (const call of calls) {
      const reason = rejectCall(call);
      if (reason) {
        req.log.info({ sender: params[0].sender, target: call.target }, 'paymaster rejected call');
        return rpcError(id, -32602, `Not sponsored: ${reason}`);
      }
    }
    // The wallet calls this, not the app, so there is no session and the caller's IP is not the person's:
    // the check is the sender's own declaration. The sender is the account the operation runs as.
    if (calls.some(isTradeCall)) {
      let blocked: string | null;
      try {
        blocked = await declaredReason(sender, 'squads');
      } catch (err) {
        req.log.warn({ err: (err as Error).name }, 'paymaster eligibility check failed');
        return rpcError(id, -32603, 'Paymaster unavailable');
      }
      if (blocked) {
        req.log.info({ sender: params[0].sender, reason: blocked }, 'paymaster refused: not eligible to trade');
        return rpcError(id, -32602, 'Not sponsored: trading is not available for this account');
      }
    }

    if (method === 'pm_getPaymasterData') {
      try {
        await perSender.hit(req, sender.toLowerCase());
        await perDay.hit(req, 'all');
      } catch (err) {
        if (!(err instanceof HttpError) || err.status !== 429) throw err;
        req.log.warn({ sender }, 'paymaster refused: sponsorship limit reached');
        return rpcError(id, -32602, 'Not sponsored: too many sponsored operations. Try again later.');
      }
    }

    // CDP first; Alchemy's Gas Manager (when set up) if CDP can't be reached or errors. Both speak ERC-7677. A
    // stub and its final data must come from the same paymaster, and they do: the wallet asks again for each.
    const list = upstreams();
    for (const [i, upstream] of list.entries()) {
      const body = upstream.name === 'alchemy' ? { ...parsed.data, params: [params[0], params[1], params[2], { policyId: env.ALCHEMY_GAS_POLICY_ID }] } : parsed.data;
      let res: Response;
      try {
        res = await fetch(upstream.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (err) {
        // Never echo the upstream URL (it carries the key) or its error back to the caller.
        req.log.warn({ err: (err as Error).name, upstream: upstream.name }, 'paymaster upstream unreachable');
        continue;
      }
      const text = await res.text();
      const failed = res.status >= 500 || (res.ok && /"error"\s*:/.test(text) && !/"result"\s*:/.test(text));
      if (failed && i < list.length - 1) {
        req.log.warn({ status: res.status, upstream: upstream.name }, 'paymaster upstream failed, trying the next');
        continue;
      }
      return reply.code(res.status).header('content-type', 'application/json').send(text);
    }
    return rpcError(id, -32603, 'Paymaster unavailable');
  });
}

/** The paymasters to ask, in order. */
function upstreams(): { name: 'cdp' | 'alchemy'; url: string }[] {
  const out: { name: 'cdp' | 'alchemy'; url: string }[] = [];
  if (env.CDP_PAYMASTER_URL) out.push({ name: 'cdp', url: env.CDP_PAYMASTER_URL });
  const alchemy = alchemyGasOn() ? alchemyRpcUrl(env.SQUAD_CHAIN_ID) : null;
  if (alchemy) out.push({ name: 'alchemy', url: alchemy });
  return out;
}
