import { parseAbi } from 'viem';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const TOKEN_KEY = 'stokd:token';
/** Fired on window when the API rejects the saved session, so the auth state can sign out everywhere. */
export const SESSION_ENDED = 'stokd:session-ended';
let token: string | null = null;

/** Seconds-since-epoch expiry from the session JWT's payload; null when it can't be read. */
function expiryOf(jwt: string): number | null {
  try {
    const part = jwt.split('.')[1];
    if (!part) return null;
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')));
    return typeof json.exp === 'number' ? json.exp : null;
  } catch {
    return null;
  }
}

/**
 * The session token. It lives in localStorage (the API takes a Bearer header, not a cookie), so an expired or
 * unreadable one is dropped here rather than sent: the server would reject it anyway.
 */
export function getToken() {
  if (!token) {
    try {
      token = localStorage.getItem(TOKEN_KEY);
    } catch {}
  }
  if (token) {
    const exp = expiryOf(token);
    if (exp == null || exp * 1000 <= Date.now()) setToken(null);
  }
  return token;
}
export function setToken(t: string | null) {
  token = t;
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {}
}

export async function request<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const t = getToken();
  if (t) headers.authorization = `Bearer ${t}`;
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: init.signal,
  });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (res.status === 401 && t) {
    // The saved session is no longer accepted (expired, revoked, secret rotated): forget it.
    setToken(null);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_ENDED));
  }
  if (!res.ok) throw new ApiError(res.status, json?.error ?? 'error', json?.message ?? `Request failed (${res.status})`);
  return json as T;
}

// ---------------------------------------------------------------- types (mirror the backend)
export type User = { id: string; address: string; handle: string | null; avatar: string | null; country: string | null; createdAt: string };
export type Session = { address: string; user: User | null };
export type PublicUser = { address: string; handle: string | null; avatar: string | null };

/** Where a stock trades on Base (DexScreener's deepest USDC pool). */
export type DexMarket = { dex: string; pair: string; liquidityUsd: number; priceUsd: number | null; volume24hUsd: number | null; change24hPct: number | null };
export type Stock = {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  icon: string | null;
  price: { value: string; updatedAt: string; change24hPct: number | null; spark: number[] | null } | null;
  market?: DexMarket | null;
  openSquads: number;
  stacked: string;
  filledSquads: number;
  bought: string;
  holders: number;
};

export type OpenSquad = {
  id: string;
  creator: string;
  stock: { address: string; symbol: string | null; name: string | null; decimals: number | null };
  seats: number;
  seatsTaken: number;
  seatsLeft: number;
  seatPrice: string;
  deadline: string;
};
export type SquadMember = PublicUser & { payer: string; amount: string; shares: string | null; refunded: boolean; takenAt: string };
export type SquadDetail = { squad: OpenSquad & { status: 'open' | 'filled' | 'refunded' }; members: SquadMember[] };

export type Holding = { stock: string; symbol: string | null; name: string | null; decimals: number | null; shares: string; invested: string; squads: number };
export type Portfolio = {
  user: PublicUser & { country: string | null; joinedAt: string };
  holdings: Holding[];
  invested: string;
  openSeats: number;
  performance: { value: string; pnl: string; pnlPct: number | null; dayChange: string | null; dayChangePct: number | null } | null;
};

export type ChartRange = '1D' | '1W' | '1M' | 'ALL';
export type ChartPoint = { t: number; v: number };
export type RangeSummary = { open: number; high: number; low: number; change: number; changePct: number };
export type StockDetail = {
  stock: { address: string; symbol: string; name: string; decimals: number; icon: string | null };
  quote: { nav: number; updatedAt: string | null; previous: number | null; change24h: number | null; change24hPct: number | null; day: RangeSummary | null; sinceListing: RangeSummary | null; hasFeed: boolean } | null;
  chart: { range: ChartRange; points: ChartPoint[] | null };
  stats: { sharePrice: number | null; marketCap: number | null; peRatio: number | null; dividendYield: number | null };
  token: {
    description: string | null;
    isin: string | null;
    adgmIsin: string | null;
    multiplier: number;
    totalSupply: number | null;
    onchainValue: number | null;
    firstMint: string | null;
    pausedFeatures: string[];
  } | null;
  company: {
    name: string; summary: string | null; ceo: string | null; founded: string | null; headquarters: string | null; employees: number | null;
    website: string | null; industry: string | null; cik?: string | null; wikipediaUrl?: string | null;
  } | null;
  fundamentals: {
    quarters: { end: string; revenue: number | null; netIncome: number | null; eps: number | null }[];
    ttm: {
      revenue: number | null; netIncome: number | null; eps: number | null; grossProfit: number | null;
      operatingIncome: number | null; researchAndDevelopment: number | null; dividendsPerShare: number | null;
    };
    growth: { revenue: number | null; netIncome: number | null };
    balance: { asOf: string; assets: number | null; liabilities: number | null; cash: number | null; equity: number | null } | null;
    sharesOutstanding: { value: number; asOf: string } | null;
    source: string;
  } | null;
  news: { title: string; source: string | null; url: string; publishedAt: string }[] | null;
  sources: { token: string; price: string | null; company: string | null; financials: string | null };
};
export type TradeSide = 'buy' | 'sell';
/** Minute prices from the Base pool; null points when the stock has no market. */
export type LiveSeries = { dex: string | null; points: ChartPoint[] | null; price: number | null; updatedAt?: string };
export type StockTrade = { time: string; side: TradeSide; usd: number; price: number | null; shares: number; trader: string; tx: string };
export type PriceAlert = { id: string; stock: string; direction: 'above' | 'below'; target: number; createdAt: string; triggeredAt: string | null; triggeredPrice: number | null };
export type Holder = { address: string; handle: string | null; avatar: string | null; tokens: number; value: number | null };
export type BoostPool = {
  poolId: string;
  stock: { address: string; symbol: string | null; name: string | null; icon: string | null };
  sponsor: string;
  rateBps: number;
  capPerBuyer: string;
  gate: string | null;
  endsAt: string;
  remaining: string;
  vestDays: number;
};
export type BoostGrant = {
  poolId: string;
  squadId: string;
  stock: string;
  symbol: string | null;
  decimals: number | null;
  icon: string | null;
  sponsor: string;
  stockAmount: string;
  usdcSpent: string;
  vestsAt: string;
  status: 'locked' | 'vested' | 'forfeited';
};

// ---------------------------------------------------------------- calls
type Api = {
  nonceMessage: (address: string) => Promise<{ message: string }>;
  verify: (message: string, signature: string) => Promise<Session & { token: string }>;
  refresh: () => Promise<{ token: string; address: string }>;
  /** Ends every session of this wallet, on every device. */
  logout: () => Promise<void>;
  me: () => Promise<User>;
  balance: () => Promise<string>;
  stocks: () => Promise<Stock[]>;
  squads: (q?: string) => Promise<OpenSquad[]>;
  squad: (id: string) => Promise<SquadDetail>;
  portfolio: (handle: string) => Promise<Portfolio>;
  stockDetail: (a: string) => Promise<StockDetail>;
  chart: (a: string, range: ChartRange) => Promise<{ range: ChartRange; points: ChartPoint[] | null; summary: RangeSummary | null }>;
  holders: (a: string) => Promise<{ holders: Holder[]; count: number }>;
  boosts: (stock?: string) => Promise<BoostPool[]>;
  walletBoosts: (address: string) => Promise<BoostGrant[]>;
  config: () => Promise<AppConfig>;
  wallet: () => Promise<{ address: string; usdc: string; stock: string | null }>;
  searchUsers: (q: string) => Promise<PublicUser[]>;
  ask: (body: { prompt: string; budgetUsd?: number; current?: { address: string; pct: number }[] }) => Promise<{ mix: Mix }>;
  swapCalls: (address: string, amount: string) => Promise<{ quote: SwapQuote; calls: WalletCall[] }>;
  myAllowances: () => Promise<{ sponsored: AllowanceView[]; received: AllowanceView[] }>;
  allowance: (id: string) => Promise<AllowanceDetail>;
  allowanceSwap: (id: string, stock: string, amount: string) => Promise<{ quote: SwapQuote; swapData: string; minOut: string; salt: string; deadline: string; signature: string }>;
  agents: () => Promise<AgentsView>;
  revokeAgent: (id: string) => Promise<void>;
  saveAgentLimits: (body: { perTrade: string; daily: string; permission: unknown }) => Promise<{ saved: true }>;
  clearAgentLimits: () => Promise<void>;
  oauthClient: (clientId: string, redirectUri: string) => Promise<{ name: string; redirectHost: string }>;
  oauthApprove: (body: { client_id: string; redirect_uri: string; code_challenge: string; state?: string }) => Promise<{ redirect: string }>;
  squadChat: (id: string, after?: string) => Promise<SquadChat>;
  postSquadChat: (id: string, text: string, askStokd: boolean) => Promise<{ messages: ChatMessage[] }>;
  // stock page: trading on Base
  market: (a: string) => Promise<DexMarket | null>;
  live: (a: string, signal?: AbortSignal) => Promise<LiveSeries>;
  trades: (a: string, signal?: AbortSignal) => Promise<{ dex: string | null; trades: StockTrade[] }>;
  quote: (a: string, side: TradeSide, amount: string, signal?: AbortSignal) => Promise<SwapQuote>;
  /** Unchecked: pass the result through assertSafeSwapCalls (lib/swapGuard) before it reaches the wallet. */
  swap: (a: string, side: TradeSide, amount: string) => Promise<{ quote: SwapQuote; calls: WalletCall[] }>;
  walletFor: (stock: string) => Promise<{ address: string; usdc: string; stock: string | null }>;
  presence: (a: string, viewer: string, leaving?: boolean) => Promise<{ watching: number }>;
  alerts: (stock: string) => Promise<PriceAlert[]>;
  createAlert: (body: { stock: string; direction: 'above' | 'below'; target: number }) => Promise<PriceAlert>;
  deleteAlert: (id: string) => Promise<void>;
  // activity, calendar, settings
  activity: (network: Network) => Promise<{ items: ActivityItem[]; depositsOk: boolean }>;
  calendar: (month: string, tz: string) => Promise<CalendarMonth>;
  emailPrefs: () => Promise<{ email: string | null; optIn: boolean }>;
  setEmailOptIn: (optIn: boolean) => Promise<{ email: string | null; optIn: boolean }>;
  pushPrefs: () => Promise<PushPrefs>;
  setPushPrefs: (body: Partial<PushPrefs>) => Promise<PushPrefs>;
  statement: (network: Network) => Promise<{ sent: boolean; to?: string }>;
  deleteRequest: () => Promise<{ sent: true; to: string }>;
  // stocks not on Base
  xstocks: () => Promise<XStock[]>;
  xstockQuote: (mint: string, amount: string, signal?: AbortSignal) => Promise<XQuote>;
  linkedSolana: () => Promise<string | null>;
  xstockBuy: (mint: string, amount: string) => Promise<{ quote: XQuote; calls: WalletCall[]; requestId: string; recipient: string }>;
  recordXOrder: (body: { requestId: string; mint: string; amountIn: string; amountOut?: string }) => Promise<{ status: string; baseTx: string | null; solanaTx: string | null }>;
  xorders: () => Promise<XOrder[]>;
};
export const api: Api = {
  nonceMessage: (address: string) => request<{ message: string }>(`/v1/auth/nonce?address=${address}`),
  verify: (message: string, signature: string) =>
    request<Session & { token: string }>('/v1/auth/verify', { method: 'POST', body: { message, signature } }),
  refresh: () => request<{ token: string; address: string }>('/v1/auth/refresh', { method: 'POST' }),
  logout: () => request<void>('/v1/auth/logout', { method: 'POST' }),
  me: () => request<{ user: User }>('/v1/me').then((r) => r.user),
  balance: () => request<{ usdc: string }>('/v1/me/balance').then((r) => r.usdc),
  stocks: () => request<{ stocks: Stock[] }>('/v1/stocks').then((r) => r.stocks),
  squads: (q = 'status=open&limit=50') => request<{ squads: OpenSquad[] }>(`/v1/squads?${q}`).then((r) => r.squads),
  squad: (id: string) => request<SquadDetail>(`/v1/squads/${id}`),
  portfolio: (handle: string) => request<Portfolio>(`/v1/users/${encodeURIComponent(handle)}/portfolio`),
  stockDetail: (a: string) => request<StockDetail>(`/v1/stocks/${a}/detail`),
  chart: (a: string, range: ChartRange) =>
    request<{ range: ChartRange; points: ChartPoint[] | null; summary: RangeSummary | null }>(`/v1/stocks/${a}/chart?range=${range}`),
  holders: (a: string) => request<{ holders: Holder[]; count: number }>(`/v1/stocks/${a}/holders`),
  boosts: (stock?: string) => request<{ pools: BoostPool[] }>(`/v1/boosts${stock ? `?stock=${stock}` : ''}`).then((r) => r.pools),
  walletBoosts: (address: string) => request<{ boosts: BoostGrant[] }>(`/v1/wallets/${address}/boosts`).then((r) => r.boosts),
  config: () => request<AppConfig>('/v1/config'),
  wallet: () => request<{ address: string; usdc: string; stock: string | null }>('/v1/me/wallet'),
  searchUsers: (q: string) => request<{ users: PublicUser[] }>(`/v1/users?q=${encodeURIComponent(q)}&limit=20`).then((r) => r.users),
  ask: (body: { prompt: string; budgetUsd?: number; current?: { address: string; pct: number }[] }) => request<{ mix: Mix }>('/v1/ask', { method: 'POST', body }),
  swapCalls: (address: string, amount: string) => request<{ quote: SwapQuote; calls: WalletCall[] }>(`/v1/stocks/${address}/swap?side=buy&amount=${amount}`),
  myAllowances: () => request<{ sponsored: AllowanceView[]; received: AllowanceView[] }>('/v1/me/allowances'),
  allowance: (id: string) => request<AllowanceDetail>(`/v1/allowances/${id}`),
  allowanceSwap: (id: string, stock: string, amount: string) => request<{ quote: SwapQuote; swapData: string; minOut: string; salt: string; deadline: string; signature: string }>(`/v1/allowances/${id}/swap?stock=${stock}&amount=${amount}`),
  agents: () => request<AgentsView>('/v1/me/agents'),
  revokeAgent: (id: string) => request<void>(`/v1/me/agents/${id}`, { method: 'DELETE' }),
  saveAgentLimits: (body) => request<{ saved: true }>('/v1/me/agent-limits', { method: 'PUT', body }),
  clearAgentLimits: () => request<void>('/v1/me/agent-limits', { method: 'DELETE' }),
  oauthClient: (clientId: string, redirectUri: string) =>
    request<{ name: string; redirectHost: string }>(`/v1/oauth/client?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}`),
  oauthApprove: (body) => request<{ redirect: string }>('/v1/oauth/approve', { method: 'POST', body }),
  squadChat: (id: string, after?: string) => request<SquadChat>(`/v1/squads/${id}/chat${after ? `?after=${after}` : ''}`),
  postSquadChat: (id: string, text: string, askStokd: boolean) =>
    request<{ messages: ChatMessage[] }>(`/v1/squads/${id}/chat`, { method: 'POST', body: { text, askStokd } }),
  market: (a) => request<{ market: DexMarket | null }>(`/v1/stocks/${a}/market`).then((r) => r.market),
  live: (a, signal) => request<LiveSeries>(`/v1/stocks/${a}/live`, { signal }),
  trades: (a, signal) => request<{ dex: string | null; trades: StockTrade[] }>(`/v1/stocks/${a}/trades`, { signal }),
  quote: (a, side, amount, signal) => request<{ quote: SwapQuote }>(`/v1/stocks/${a}/quote?side=${side}&amount=${amount}`, { signal }).then((r) => r.quote),
  swap: (a, side, amount) => request<{ quote: SwapQuote; calls: WalletCall[] }>(`/v1/stocks/${a}/swap?side=${side}&amount=${amount}`),
  walletFor: (stock) => request<{ address: string; usdc: string; stock: string | null }>(`/v1/me/wallet?stock=${stock}`),
  presence: (a, viewer, leaving = false) => request<{ watching: number }>(`/v1/stocks/${a}/presence`, { method: 'POST', body: { viewer, leaving } }),
  alerts: (stock) => request<PriceAlert[]>(`/v1/alerts?stock=${stock}`),
  createAlert: (body) => request<PriceAlert>('/v1/alerts', { method: 'POST', body }),
  deleteAlert: (id) => request<void>(`/v1/alerts/${id}`, { method: 'DELETE' }),
  activity: (network) => request<{ items: ActivityItem[]; depositsOk: boolean }>(`/v1/me/activity?network=${network}`),
  calendar: (month, tz) => request<CalendarMonth>(`/v1/me/calendar?month=${month}&tz=${encodeURIComponent(tz)}`),
  emailPrefs: () => request<{ email: string | null; optIn: boolean }>('/v1/me/email'),
  setEmailOptIn: (optIn) => request<{ email: string | null; optIn: boolean }>('/v1/me/email', { method: 'PUT', body: { optIn } }),
  pushPrefs: () => request<PushPrefs>('/v1/me/push-prefs'),
  setPushPrefs: (body) => request<PushPrefs>('/v1/me/push-prefs', { method: 'PUT', body }),
  statement: (network) => request<{ sent: boolean; to?: string }>('/v1/me/statement', { method: 'POST', body: { network } }),
  deleteRequest: () => request<{ sent: true; to: string }>('/v1/me/delete-request', { method: 'POST' }),
  xstocks: () => request<{ stocks: XStock[] }>('/v1/xstocks').then((r) => r.stocks),
  xstockQuote: (mint, amount, signal) => request<{ quote: XQuote }>(`/v1/xstocks/${mint}/quote?amount=${amount}`, { signal }).then((r) => r.quote),
  linkedSolana: () => request<{ address: string | null }>('/v1/me/solana').then((r) => r.address),
  xstockBuy: (mint, amount) => request<{ quote: XQuote; calls: WalletCall[]; requestId: string; recipient: string }>(`/v1/xstocks/${mint}/buy?amount=${amount}`),
  recordXOrder: (body) => request<{ status: string; baseTx: string | null; solanaTx: string | null }>('/v1/xstocks/orders', { method: 'POST', body }),
  xorders: () => request<{ orders: XOrder[] }>('/v1/me/xstocks/orders').then((r) => r.orders),
};

// ---------------------------------------------------------------- stocks not on Base (xStocks on Solana)
export type XStock = { symbol: string; name: string; mint: string; decimals: number; logo: string | null; price: number | null; change24hPct: number | null; liquidityUsd: number; costPct: number | null };
export type XQuote = { amountIn: string; amountOut: string; minimumOut: string | null; valueOutUsd: number | null; feesUsd: number; costPct: number | null; seconds: number | null };
export type XOrder = { requestId: string; symbol: string; mint: string; amountIn: string; amountOut: string | null; status: 'pending' | 'success' | 'failure' | 'refund'; baseTx: string | null; solanaTx: string | null; createdAt: string };

// ---------------------------------------------------------------- activity, calendar, settings
/** Mainnet is where stocks are bought; squads run on the test network while we test. */
export type Network = 'mainnet' | 'testnet';
export type ActivityItem = {
  id: string;
  kind: 'filled' | 'boost' | 'deposit' | 'withdrawal' | 'refund' | 'seat' | 'sale';
  status: 'completed' | 'pending' | 'reversed';
  value?: number;
  title: string;
  subtitle: string;
  amount: string;
  amountNote?: string;
  at: string;
  ticker?: string;
  icon?: string | null;
  network?: 'base' | 'base-sepolia';
};
export type CalendarDay = { date: string; close: number; invested: number; pnl: number; pnlPct: number | null };
export type CalendarMonth = { month: string; tz: string; days: CalendarDay[]; monthPnl: number; lastClose: { date: string; value: number } | null };
export type PushPrefs = { squadAlerts: boolean; boostAlerts: boolean };

// ---------------------------------------------------------------- squad chat (docs/squad-chat.md)
export type ChatMessage = {
  id: string;
  kind: 'text' | 'stokd' | 'system';
  /** null for Stokd and system messages. */
  author: PublicUser | null;
  body: string;
  mix: Mix | null;
  replyTo: string | null;
  createdAt: string;
};
export type SquadChat = { messages: ChatMessage[]; members: PublicUser[] };

// ---------------------------------------------------------------- agents
export type AgentConnection = { id: string; name: string; createdAt: string; lastUsedAt: string | null };
export type AgentsView = {
  mcpUrl: string;
  /** Who agents spend through; null when buying is off on this server. */
  spender: string | null;
  token: string;
  chainId: number;
  connections: AgentConnection[];
  limits: { perTrade: string; daily: string; chainId: number; permissionHash: string | null; updatedAt: string; permission: unknown } | null;
};

// ---------------------------------------------------------------- ask stokd, allowances, trading
export type MixLine = { address: string; symbol: string; name: string; pct: number; reason: string; price: number; change24hPct: number | null };
export type Mix = { title: string; summary: string; budgetUsd: number; lines: MixLine[]; suggestions: string[] };
export type SwapQuote = { side: 'buy' | 'sell'; amountIn: string; amountOut: string; minOut: string; priceImpactPct: number | null; gasUsd: number | null; venues: string[]; slippageBps: number };
export type WalletCall = { to: string; data: string; value: string };
export type AppConfig = { squadChainId: number; testnet: boolean; squad: string | null; boost: string | null; allowance?: string | null; usdc: string | null; router: string | null };
export type StockRef = { address: string; symbol: string | null; name: string | null; icon: string | null; decimals?: number | null };
export type AllowanceView = {
  grantId: string; sponsor: PublicUser & { address: string }; member: PublicUser & { address: string };
  balance: string; weeklyCap: string; perBuyCap: string; allowAll: boolean; closed: boolean;
  spentThisWeek: string; weekStart: string; remainingThisWeek: string; allowed: StockRef[]; pendingRequests: number; createdAt: string;
};
export type RequestView = { requestId: string; grantId: string; stock: StockRef; amount: string; status: 'pending' | 'approved' | 'declined' | 'cancelled'; createdAt: string; resolvedAt: string | null };
export type BuyView = { tx: string; stock: StockRef; usdcIn: string; stockOut: string; requestId: string | null; at: string };
export type AllowanceDetail = AllowanceView & { requests: RequestView[]; buys: BuyView[] };

/** Mirrors contracts/src/Allowance.sol (see docs/sponsored-squads.md). */
export const allowanceAbi = parseAbi([
  'function open(address member, uint256 deposit, uint256 weeklyCap, uint256 perBuyCap, address[] allowed) returns (uint256)',
  'function topUp(uint256 grantId, uint256 amount)',
  'function setRules(uint256 grantId, uint256 weeklyCap, uint256 perBuyCap, address[] allowed, bool allowAll)',
  'function approve(uint256 requestId, uint256 minOut, bytes swapData)',
  'function decline(uint256 requestId)',
  'function withdraw(uint256 grantId, uint256 amount)',
  'function close(uint256 grantId)',
  'function buy(uint256 grantId, address stock, uint256 amount, uint256 minOut, bytes swapData, uint256 salt, uint64 deadline, bytes signature)',
  'function request(uint256 grantId, address stock, uint256 amount) returns (uint256)',
  'function cancel(uint256 requestId)',
]);


