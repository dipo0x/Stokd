import {
  fetchActivity,
  fetchAllowance,
  fetchMyAllowances,
  fetchBalance,
  fetchBuying,
  fetchBoosts,
  fetchWalletBoosts,
  fetchStockMarket,
  fetchWallet,
  fetchMe,
  fetchOpenSquads,
  fetchMySquads,
  fetchPortfolio,
  fetchPositions,
  fetchPortfolioHistory,
  type HistoryRange,
  fetchSquad,
  fetchHolders,
  fetchStockChart,
  fetchStockFlows,
  fetchStockDetail,
  fetchStocks,
  fetchXStocks,
  fetchXHoldings,
  fetchEquivalentOrders,
  fetchEquivalent,
  fetchEquivalentHoldings,
  fetchStockSquads,
  recommendedUsers,
  type ChartRange,
} from './api';
import { fetchConfig } from './api';
import type { Query } from './cache';
import { squadUsdcBalance } from './squadChain';
import { accountAddress } from './wallet';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** Every cached read in the app, by key. Screens and the preloader both go through these. */
export const queries = {
  me: () => ({ key: 'me', staleMs: 5 * MINUTE, fetch: (priority, signal) => fetchMe({ priority, signal }) }) satisfies Query<unknown>,
  balance: () =>
    ({ key: 'me:balance', staleMs: 30 * SECOND, fetch: (priority, signal) => fetchBalance({ priority, signal }) }) satisfies Query<unknown>,
  /** Whether buying is open right now. Same for everyone; checked before any quote so a paused stock isn't priced. */
  buying: () => ({ key: 'buying', staleMs: MINUTE, fetch: (priority, signal) => fetchBuying({ priority, signal }) }) satisfies Query<unknown>,
  /**
   * The wallet's test-network USDC (base units, as a string), read straight from Base Sepolia. Cached and
   * saved like every other query, so Home opens with the last balance instead of $0 while the chain is read.
   */
  testBalance: () =>
    ({
      key: 'me:balance:testnet',
      staleMs: 30 * SECOND,
      fetch: async () => {
        const [cfg, address] = await Promise.all([fetchConfig(), accountAddress()]);
        return (await squadUsdcBalance(cfg, address)).toString();
      },
    }) satisfies Query<unknown>,
  activity: (network: 'mainnet' | 'testnet') =>
    ({ key: `me:activity:${network}`, staleMs: 20 * SECOND, fetch: (priority, signal) => fetchActivity(network, { priority, signal }) }) satisfies Query<unknown>,
  stocks: () =>
    ({ key: 'stocks', staleMs: MINUTE, fetch: (priority, signal) => fetchStocks({ priority, signal }) }) satisfies Query<unknown>,
  /** Every xStock (stocks bought on Solana), with its own decimals for the buy sheet. */
  xstocks: () => ({ key: 'xstocks', staleMs: MINUTE, fetch: () => fetchXStocks() }) satisfies Query<unknown>,
  xholdings: () => ({ key: 'me:xholdings', staleMs: 30 * SECOND, fetch: () => fetchXHoldings() }) satisfies Query<unknown>,
  /** Ondo orders waiting for this phone to approve the Solana step (some may have been started on the website). */
  pendingOndo: () => ({ key: 'me:ondo-pending', staleMs: 20 * SECOND, fetch: () => fetchEquivalentOrders(true) }) satisfies Query<unknown>,
  /** Every order bought as another issuer's token on Solana (xStocks, Backpack, Ondo), newest first, for Activity. */
  equivalentOrders: () => ({ key: 'me:eq-orders', staleMs: 30 * SECOND, fetch: () => fetchEquivalentOrders() }) satisfies Query<unknown>,
  /** One equivalent (another issuer's token on Solana) by mint, with whether it can be bought right now. */
  equivalent: (mint: string) => ({ key: `equivalent:${mint}`, staleMs: MINUTE, fetch: () => fetchEquivalent(mint) }) satisfies Query<unknown>,
  eqholdings: () => ({ key: 'me:eqholdings', staleMs: 30 * SECOND, fetch: () => fetchEquivalentHoldings() }) satisfies Query<unknown>,
  mySquads: (address: string, status: 'open' | 'filled' | 'refunded') =>
    ({
      key: `squads:mine:${address.toLowerCase()}:${status}`,
      staleMs: 30 * SECOND,
      fetch: (priority, signal) => fetchMySquads(address, status, { priority, signal }),
    }) satisfies Query<unknown>,
  openSquads: () =>
    ({
      key: 'squads:open',
      staleMs: 30 * SECOND,
      fetch: (priority, signal) => fetchOpenSquads(50, { priority, signal }),
    }) satisfies Query<unknown>,
  recommended: () =>
    ({
      key: 'users:recommended',
      staleMs: 5 * MINUTE,
      fetch: (priority, signal) => recommendedUsers({ priority, signal }),
    }) satisfies Query<unknown>,
  portfolio: (handle: string) =>
    ({
      key: `portfolio:${handle.toLowerCase()}`,
      staleMs: MINUTE,
      fetch: (priority, signal) => fetchPortfolio(handle, { priority, signal }),
    }) satisfies Query<unknown>,
  /** Stock tokens actually in the wallet on Base. Keyed by wallet so a sign-out never shows the last person's. */
  positions: (address: string) =>
    ({ key: `me:positions:${address.toLowerCase()}`, staleMs: 30 * SECOND, fetch: (priority, signal) => fetchPositions({ priority, signal }) }) satisfies Query<unknown>,
  portfolioHistory: (handle: string, range: HistoryRange) =>
    ({
      key: `portfolio:${handle.toLowerCase()}:history:${range}`,
      staleMs: 2 * MINUTE,
      fetch: (priority, signal) => fetchPortfolioHistory(handle, range, { priority, signal }),
    }) satisfies Query<unknown>,
  squad: (id: string) =>
    ({ key: `squad:${id}`, staleMs: 30 * SECOND, fetch: (priority, signal) => fetchSquad(id, { priority, signal }) }) satisfies Query<unknown>,
  stockDetail: (address: string) =>
    ({
      key: `stock:v2:${address}`,
      staleMs: 5 * MINUTE,
      fetch: (priority, signal) => fetchStockDetail(address, { priority, signal }),
    }) satisfies Query<unknown>,
  stockSquads: (address: string) =>
    ({
      key: `stock:${address}:squads`,
      staleMs: 30 * SECOND,
      fetch: (priority, signal) => fetchStockSquads(address, { priority, signal }),
    }) satisfies Query<unknown>,
  boosts: (stock?: string) =>
    ({
      key: `boosts:${stock ?? 'all'}`,
      staleMs: 30 * SECOND,
      fetch: (priority, signal) => fetchBoosts(stock, { priority, signal }),
    }) satisfies Query<unknown>,
  walletBoosts: (address: string) =>
    ({
      key: `wallet:${address}:boosts`,
      staleMs: 30 * SECOND,
      fetch: (priority, signal) => fetchWalletBoosts(address, { priority, signal }),
    }) satisfies Query<unknown>,
  stockHolders: (address: string) =>
    ({
      key: `stock:${address}:holders`,
      staleMs: 60 * SECOND,
      fetch: (priority, signal) => fetchHolders(address, { priority, signal }),
    }) satisfies Query<unknown>,
  /** Where this stock can be bought on Base (null: nowhere yet). */
  stockMarket: (address: string) =>
    ({ key: `stock:${address}:market`, staleMs: MINUTE, fetch: (priority, signal) => fetchStockMarket(address, { priority, signal }) }) satisfies Query<unknown>,
  /** The wallet's USDC and its holding of one stock, live from Base. */
  wallet: (stock: string) =>
    ({ key: `me:wallet:${stock}`, staleMs: 15 * SECOND, fetch: (priority, signal) => fetchWallet(stock, { priority, signal }) }) satisfies Query<unknown>,
  /** Grants the signed-in wallet funds or receives. */
  myAllowances: () =>
    ({ key: 'me:allowances', staleMs: 30 * SECOND, fetch: (priority, signal) => fetchMyAllowances({ priority, signal }) }) satisfies Query<unknown>,
  /** One grant with its requests and buys. Only its sponsor and member may read it, so it belongs to the account. */
  allowance: (grantId: string) =>
    ({ key: `me:allowance:${grantId}`, staleMs: 20 * SECOND, fetch: (priority, signal) => fetchAllowance(grantId, { priority, signal }) }) satisfies Query<unknown>,
  stockChart: (address: string, range: ChartRange) =>
    ({
      key: `stock:${address}:chart:${range}`,
      // Longer ranges barely move between looks.
      staleMs: range === 'ALL' ? 60 * MINUTE : range === '1M' ? 15 * MINUTE : 5 * MINUTE,
      fetch: (priority, signal) => fetchStockChart(address, range, { priority, signal }),
    }) satisfies Query<unknown>,
  /** Tokens created and redeemed on Base, and net supply change. */
  stockFlows: (address: string) =>
    ({ key: `stock:${address}:flows`, staleMs: MINUTE, fetch: (priority, signal) => fetchStockFlows(address, { priority, signal }) }) satisfies Query<unknown>,
};
