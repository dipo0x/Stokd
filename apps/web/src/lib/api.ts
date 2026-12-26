import { parseAbi } from 'viem';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

/** Keys where older builds of this site kept the session token. Deleted on load (dropLegacyTokens), never read. */
const LEGACY_TOKEN_KEYS = ['stokd:token'];
/** Set while this browser is signed in (auth.tsx). Not a credential: only says there's a session worth renewing. */
const ADDRESS_KEY = 'stokd:address';
/** Fired on window when the API rejects the saved session, so the auth state can sign out everywhere. */
export const SESSION_ENDED = 'stokd:session-ended';
/**
 * Fired on window for every HTTP 451 (the server won't trade for this person). `detail` is RestrictedDetail;
 * components/Residence.tsx opens the residence dialog (residence_required) or says why (region_restricted).
 */
export const RESTRICTED = 'stokd:restricted';
export type RestrictedDetail = { code: string; message: string; path: string };
/** Goes up every time this browser's session changes (sign-in, sign-out), so caches tied to a session can tell. */
let epoch = 0;
export const sessionEpoch = () => epoch;
export const bumpSessionEpoch = () => {
  epoch++;
};

/**
 * The session lives in two HttpOnly cookies the API sets (stokd_at, stokd_rt): no script here can read them, so
 * nothing in localStorage or sessionStorage holds a credential. Every request goes with `credentials: 'include'`
 * and `X-Stokd-Client: web`, which the API's CSRF check requires on writes. No Authorization header, ever.
 */
const CLIENT = { 'x-stokd-client': 'web' };

/** Deletes any token an older build of this site left in storage. */
export function dropLegacyTokens() {
  try {
    for (const key of LEGACY_TOKEN_KEYS) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }
  } catch {}
}

const signedInHere = () => {
  try {
    return !!localStorage.getItem(ADDRESS_KEY);
  } catch {
    return false;
  }
};

type Refreshed = { ok: true; address: string } | { ok: false; rejected: boolean; status: number };
let refreshing: Promise<Refreshed> | null = null;

/**
 * Spends the refresh cookie for a new pair. One refresh at a time in this tab (callers share it) and across tabs
 * (a Web Lock): every tab sends the same cookie, and the API treats a refresh token used twice as stolen and signs
 * the session out. Behind the lock, a second tab sends the cookie the first one just received.
 */
export function refreshSession(): Promise<Refreshed> {
  if (!refreshing) {
    const run = async (): Promise<Refreshed> => {
      try {
        const res = await fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include', headers: CLIENT });
        const json = await res.json().catch(() => null);
        if (res.ok && typeof json?.address === 'string') return { ok: true, address: json.address };
        return { ok: false, rejected: res.status === 401 || res.status === 403, status: res.status };
      } catch {
        return { ok: false, rejected: false, status: 0 };
      }
    };
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    const pending: Promise<Refreshed> = locks ? locks.request('stokd:refresh', run) : run();
    refreshing = pending.finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

const endSession = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_ENDED));
};

/** Sign-in, refresh and sign-out routes: a 401 there answers what was sent (a wrong email code), not a dead session. */
const isAuthPath = (path: string) => path.startsWith('/v1/auth/') || path.startsWith('/auth/');

export async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal } = {},
  retried = false,
): Promise<T> {
  const headers: Record<string, string> = { ...CLIENT };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? 'GET',
    headers,
    credentials: 'include',
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: init.signal,
  });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (res.status === 401 && !isAuthPath(path) && signedInHere()) {
    // The 15-minute access cookie ran out (or was revoked): renew once, then try again. If the renewal is
    // refused, the session is over and the app goes back to sign-in. A network failure keeps the session.
    if (!retried) {
      const r = await refreshSession();
      if (r.ok) return request<T>(path, init, true);
      if (r.rejected) endSession();
    } else {
      endSession();
    }
  }
  if (res.status === 451 && typeof window !== 'undefined') {
    const detail: RestrictedDetail = { code: json?.error ?? 'region_restricted', message: json?.message ?? `Request failed (${res.status})`, path };
    window.dispatchEvent(new CustomEvent(RESTRICTED, { detail }));
  }
  if (!res.ok) throw new ApiError(res.status, json?.error ?? 'error', json?.message ?? `Request failed (${res.status})`);
  return json as T;
}

// ---------------------------------------------------------------- types (mirror the backend)
/** `portfolioPublic`: whether others can see this account's portfolio. Absent from servers before the setting: public. */
export type User = { id: string; address: string; handle: string | null; avatar: string | null; country: string | null; createdAt: string; portfolioPublic?: boolean };
export type Session = { address: string; user: User | null };
/** One entry of the account activity log (Settings > Security). `kind` is the backend's SecurityEventKind. */
export type SecurityEvent = { id: string; kind: string; device: string | null; country: string | null; detail: string | null; createdAt: string };
/** One signed-in device. `current`: the one making this request. */
export type SignedInSession = { id: string; device: string | null; country: string | null; signedInAt: string; lastActiveAt: string; current: boolean };
export type PublicUser = { address: string; handle: string | null; avatar: string | null };

/** Where a stock trades on Base (DexScreener's deepest USDC pool). */
export type DexMarket = { dex: string; pair: string; liquidityUsd: number; priceUsd: number | null; volume24hUsd: number | null; change24hPct: number | null };
/** Where a stock is bought: on Base (a Base pool) or on Solana (an xStock, paid from Base through Relay). */
export type Chain = 'base' | 'solana';
/** The xStock a stock is bought as, when it's bought on Solana. */
export type XStockRef = { mint: string; costPct: number | null; liquidityUsd: number };
export type Stock = {
  /** The 0x token on Base, or the Solana mint for a stock that isn't on Base at all. */
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  icon: string | null;
  price: ({ value: string; updatedAt: string; change24hPct: number | null; spark: number[] | null; source?: PriceSource } & PriceMeta) | null;
  market?: DexMarket | null;
  chain: Chain;
  xstock: XStockRef | null;
  /** Has a Base market or an xStock. */
  buyable: boolean;
  openSquads: number;
  stacked: string;
  filledSquads: number;
  bought: string;
  holders: number;
  /** What can be done with it today. Older servers leave it out. */
  state?: StockState;
  /** Coinbase tokens in existence (whole tokens); 0 = never issued, null = unknown. */
  supply?: number | null;
  /** Shares per token: a token is worth the share price times this. */
  multiplier?: number;
  isin?: string | null;
  /** Another issuer's 1:1 token it can be bought as instead, when there's no market on Base. */
  equivalent?: StockEquivalent | null;
  /** How it's bought on Base: the routers that passed Stokd's price check. Null: no market on Base. */
  route?: BaseRoute | null;
};
/**
 * base: buy the Coinbase token on Base. equivalent: buy another issuer's 1:1 token instead.
 * issued: Coinbase tokens exist but nothing can fill a buy on Base. not_issued: Coinbase hasn't minted any yet.
 */
export type StockState = 'base' | 'equivalent' | 'issued' | 'not_issued';
export type PriceSource = 'chainlink' | 'pool' | 'nasdaq' | 'jupiter';
/** US market session as Nasdaq last reported it. */
export type MarketStatus = 'open' | 'pre' | 'after' | 'closed';
/** What a price is and where it came from, for its source label. Older servers leave these out. */
export type PriceMeta = {
  /** Plain English source name from the server (the app builds its own, translated). */
  label?: string;
  marketStatus?: MarketStatus | null;
  /** nasdaq: where the underlying share is listed ("Nasdaq", "NYSE", ...). */
  exchange?: string | null;
  /** nasdaq: last sale of one underlying share (value = sharePrice x multiplier). */
  sharePrice?: number | null;
  multiplier?: number;
  /** nasdaq: false when the last sale is a close given as a date only. */
  hasTime?: boolean;
  /** pool: the venue ("aerodrome", "uniswap", ...). */
  venue?: string | null;
  /** Stock page only: 'share' = the underlying share itself (no token has been issued). */
  basis?: 'token' | 'share';
};
/** The price as the stock page and list show it. */
export type PriceInfo = { value: string; updatedAt: string; change24hPct: number | null; spark: number[] | null; source?: PriceSource } & PriceMeta;
export type ChartSource = 'chainlink' | 'pool' | 'nasdaq' | 'history';
/** Tokens created and redeemed on Base (mints and burns), and how supply moved. Amounts are whole tokens. */
export type StockFlows = {
  supply: number | null;
  supplyChange24h: number | null;
  supplyChange7d: number | null;
  created24h: number | null;
  redeemed24h: number | null;
  recent: { kind: 'created' | 'redeemed'; wallet: string; amount: number; at: string; txHash: string }[];
  /** How far back creations and redemptions are tracked; null while not tracked yet. */
  since: string | null;
};
export type SwapRouter = 'velora' | 'kyber';
export type BaseRoute = {
  /** Routers whose live $25 buy passed the price check; empty until the first check has run. */
  via: SwapRouter[];
  check: 'reference' | 'routers_agree' | 'pending';
  quotedUsdPerToken: number | null;
  checkedAt: string | null;
  /** Its deepest DexScreener pool, when it has one. */
  pool: DexMarket | null;
};

/**
 * Can a contract buy this stock: squads and sponsor allowances pin Velora's router, so a stock only KyberSwap
 * routes can be bought by a person but not by them. Before the first route check (`via` empty) the pool decides.
 */
export function contractBuyable(s: { market?: DexMarket | null; route?: BaseRoute | null }): boolean {
  if (s.route === undefined) return !!s.market;
  return !!s.route && (s.route.via.length === 0 || s.route.via.includes('velora'));
}
export type StockEquivalent = {
  issuer: string;
  chain: 'solana';
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  logo: string | null;
  isin: string | null;
  ticker: string;
  route: 'relay' | 'ondo';
  costPct: number | null;
  liquidityUsd: number | null;
  price: number | null;
  change24hPct: number | null;
  /** "Ondo", "Backpack", "xStocks". Older servers leave these out. */
  issuerName?: string;
  /** Approvals a buy takes: 1 (Base) or 2 (Base, then the phone's Solana key). */
  signatures?: 1 | 2;
  hours?: '24/5' | '24/7';
  /** Can be bought right now (Ondo: inside its trading hours). */
  tradingOpen?: boolean;
  /** When it next opens, ISO, while closed by the timetable. */
  opensAt?: string | null;
  sharesPerToken?: number | null;
  /** What the cost was measured against. */
  referenceSource?: PriceSource | 'relay' | null;
  checkedAt?: string | null;
};

export type OpenSquad = {
  id: string;
  /** Short shareable code for links, in place of the serial `id`. */
  code: string;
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
/** A stock token actually in the wallet on Base, however it got there (GET /v1/me/positions). */
export type WalletPosition = {
  address: string;
  symbol: string;
  name: string;
  icon: string | null;
  decimals: number;
  raw: string;
  shares: number;
  price: number | null;
  priceSource: string | null;
  value: number | null;
  /** From Moralis: average price paid, USD put in, profit already taken, and paper gain or loss. Null without it. */
  avgBuy: number | null;
  invested: number | null;
  realized: number | null;
  unrealized: number | null;
};
export type WalletPositions = { positions: WalletPosition[]; total: number; balancesFrom: 'alchemy' | 'moralis' | 'rpc' | null; profitFrom: 'moralis' | null };

export type Portfolio = {
  user: PublicUser & { country?: string | null; joinedAt: string };
  /** The owner made it private: anyone else gets no money in it; the owner gets everything, and this flag. */
  private?: boolean;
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
  chain: Chain;
  xstock: XStockRef | null;
  quote: { nav: number; updatedAt: string | null; previous: number | null; change24h: number | null; change24hPct: number | null; day: RangeSummary | null; sinceListing: RangeSummary | null; hasFeed: boolean } | null;
  chart: { range: ChartRange; points: ChartPoint[] | null; source?: ChartSource | null; basis?: 'token' | 'share' };
  /** The page's headline price with its source; null when no source prices it. Older servers leave it out. */
  price?: PriceInfo | null;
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
  verify: (message: string, signature: string) => Promise<Session & { token?: string }>;
  refresh: () => Promise<{ token?: string; address: string }>;
  passkeyLoginOptions: () => Promise<{ challenge: string; rpId: string; timeout?: number; userVerification?: UserVerificationRequirement }>;
  passkeyLoginVerify: (response: unknown) => Promise<Session & { token?: string }>;
  pairStart: () => Promise<{ id: string; secret: string; link: string; expiresAt: string }>;
  pairClaim: (id: string, secret: string) => Promise<{ status: 'pending' | 'expired' | 'declined' } | ({ status: 'approved'; token?: string } & Session)>;
  /** Ends every session of this wallet, on every device. */
  logout: () => Promise<void>;
  me: () => Promise<User>;
  handleFree: (handle: string, signal?: AbortSignal) => Promise<{ handle: string; valid: boolean; available: boolean }>;
  saveProfile: (body: { handle: string; avatar: string; country: string; emailProof?: string; notUsPerson: true; source?: 'web' }) => Promise<User>;
  emailCheck: (email: string, signal?: AbortSignal) => Promise<{ ok: true; email: string; available: boolean }>;
  emailSend: (email: string) => Promise<{ sent: boolean }>;
  emailVerify: (email: string, code: string) => Promise<{ proof: string; email: string; existing: boolean; address: string | null }>;
  balance: () => Promise<string>;
  stocks: () => Promise<Stock[]>;
  squads: (q?: string) => Promise<OpenSquad[]>;
  squad: (id: string) => Promise<SquadDetail>;
  portfolio: (handle: string) => Promise<Portfolio>;
  setPortfolioPublic: (value: boolean) => Promise<{ public: boolean }>;
  positions: () => Promise<WalletPositions>;
  stockDetail: (a: string) => Promise<StockDetail>;
  chart: (a: string, range: ChartRange) => Promise<{ range: ChartRange; points: ChartPoint[] | null; summary: RangeSummary | null; source?: ChartSource | null }>;
  flows: (a: string) => Promise<StockFlows>;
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
  securityEvents: (before?: string) => Promise<{ events: SecurityEvent[]; next: string | null }>;
  sessions: () => Promise<{ sessions: SignedInSession[] }>;
  signOutSession: (id: string) => Promise<void>;
  lockAccount: () => Promise<{ locked: true; agentsCut: number }>;
  antiPhishingCode: () => Promise<{ code: string | null }>;
  setAntiPhishingCode: (code: string | null) => Promise<{ code: string | null }>;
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
  /** Whether Stokd is taking buys right now; asked before any quote so a paused stock isn't priced for nothing. */
  buying: () => Promise<BuyingPause>;
  quote: (a: string, side: TradeSide, amount: string, signal?: AbortSignal, router?: SwapRouter) => Promise<SwapQuote>;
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
  // equivalents: another issuer's 1:1 token on Solana (Ondo, Backpack, xStocks)
  equivalents: () => Promise<{ equivalents: Equivalent[]; ondo: OndoMarket }>;
  equivalent: (mint: string) => Promise<{ equivalent: Equivalent; ondo: OndoMarket }>;
  equivalentQuote: (mint: string, amount: string, signal?: AbortSignal) => Promise<EquivalentQuote>;
  equivalentBuy: (mint: string, amount: string) => Promise<{ quote: XQuote; calls: WalletCall[]; requestId: string; recipient: string; equivalent: Equivalent }>;
  recordEquivalentOrder: (body: { requestId: string; mint: string; amountIn: string; amountOut?: string; origin: 'web' }) => Promise<{ requestId: string; status: string; baseTx: string | null; solanaTx: string | null }>;
  startOndo: (mint: string, amount: string) => Promise<{ requestId: string; calls: WalletCall[]; quote: OndoQuote; equivalent: Equivalent; recipient: string }>;
  equivalentOrders: (pending?: boolean) => Promise<EquivalentOrder[]>;
  equivalentOrder: (id: string) => Promise<EquivalentOrder>;
  equivalentHoldings: () => Promise<{ solana: string | null; holdings: EquivalentHolding[] }>;
};
export const api: Api = {
  nonceMessage: (address: string) => request<{ message: string }>(`/v1/auth/nonce?address=${address}`),
  verify: (message: string, signature: string) =>
    request<Session & { token?: string }>('/v1/auth/verify', { method: 'POST', body: { message, signature } }),
  // Through the shared, locked refresh (never two refreshes with one cookie). 401: the session is over.
  refresh: async () => {
    const r = await refreshSession();
    if (r.ok) return { address: r.address };
    throw new ApiError(r.rejected ? 401 : r.status, r.rejected ? 'session_revoked' : 'offline', 'Could not renew the session');
  },
  passkeyLoginOptions: () => request('/v1/auth/passkey/login/options', { method: 'POST', body: {} }),
  passkeyLoginVerify: (response: unknown) => request('/v1/auth/passkey/login/verify', { method: 'POST', body: { response } }),
  pairStart: () => request('/v1/auth/pair/start', { method: 'POST', body: {} }),
  pairClaim: (id: string, secret: string) => request(`/v1/auth/pair/${encodeURIComponent(id)}/claim`, { method: 'POST', body: { secret } }),
  // Ends this browser's session (its refresh family) and clears the cookies. Sign out everywhere is /v1/auth/logout.
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  me: () => request<{ user: User }>('/v1/me').then((r) => r.user),
  /** Whether a handle is free (GET /v1/handles/:handle). */
  handleFree: (handle: string, signal?: AbortSignal) =>
    request<{ handle: string; valid: boolean; available: boolean }>(`/v1/handles/${encodeURIComponent(handle)}`, { signal }),
  /** Creates or updates the profile. The first time (no email on the account yet) it needs `emailProof`. */
  saveProfile: (body: { handle: string; avatar: string; country: string; emailProof?: string; notUsPerson: true; source?: 'web' }) =>
    request<{ user: User }>('/v1/me', { method: 'PUT', body }).then((r) => r.user),
  /** Whether this email can be used for the signed-in wallet (false: another account already has it). */
  emailCheck: (email: string, signal?: AbortSignal) => request<{ ok: true; email: string; available: boolean }>('/v1/me/email-check', { method: 'POST', body: { email }, signal }),
  emailSend: (email: string) => request<{ sent: boolean }>('/v1/auth/email/send', { method: 'POST', body: { email } }),
  emailVerify: (email: string, code: string) =>
    request<{ proof: string; email: string; existing: boolean; address: string | null }>('/v1/auth/email/verify', { method: 'POST', body: { email, code } }),
  balance: () => request<{ usdc: string }>('/v1/me/balance').then((r) => r.usdc),
  // An API from before Solana stocks has no chain or buyable: read those as Base, buyable when they have a market.
  stocks: () =>
    request<{ stocks: Stock[] }>('/v1/stocks').then((r) =>
      r.stocks.map((s) => ({ ...s, chain: s.chain ?? 'base', xstock: s.xstock ?? null, buyable: s.buyable ?? !!s.market })),
    ),
  squads: (q = 'status=open&limit=50') => request<{ squads: OpenSquad[] }>(`/v1/squads?${q}`).then((r) => r.squads),
  squad: (id: string) => request<SquadDetail>(`/v1/squads/${id}`),
  portfolio: (handle: string) => request<Portfolio>(`/v1/users/${encodeURIComponent(handle)}/portfolio`),
  setPortfolioPublic: (value) => request<{ public: boolean }>('/v1/me/portfolio-visibility', { method: 'PUT', body: { public: value } }),
  positions: () => request<WalletPositions>('/v1/me/positions'),
  stockDetail: (a: string) => request<StockDetail>(`/v1/stocks/${a}/detail`).then((d) => ({ ...d, chain: d.chain ?? 'base', xstock: d.xstock ?? null })),
  chart: (a: string, range: ChartRange) =>
    request<{ range: ChartRange; points: ChartPoint[] | null; summary: RangeSummary | null; source?: ChartSource | null }>(`/v1/stocks/${a}/chart?range=${range}`),
  flows: (a: string) => request<StockFlows>(`/v1/stocks/${a}/flows`),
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
  securityEvents: (before) => request(`/v1/me/security/events${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  sessions: () => request('/v1/me/sessions'),
  signOutSession: (id) => request<void>(`/v1/me/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  lockAccount: () => request('/v1/me/lock', { method: 'POST', body: {} }),
  antiPhishingCode: () => request('/v1/me/anti-phishing-code'),
  setAntiPhishingCode: (code) => request('/v1/me/anti-phishing-code', { method: 'PUT', body: { code } }),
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
  buying: () => request<BuyingPause>('/v1/buying'),
  quote: (a, side, amount, signal, router) =>
    request<{ quote: SwapQuote }>(`/v1/stocks/${a}/quote?side=${side}&amount=${amount}${router ? `&router=${router}` : ''}`, { signal }).then((r) => r.quote),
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
  equivalents: () => request<{ equivalents: Equivalent[]; ondo: OndoMarket }>('/v1/equivalents'),
  equivalent: (mint) => request<{ equivalent: Equivalent; ondo: OndoMarket }>(`/v1/equivalents/${mint}`),
  equivalentQuote: (mint, amount, signal) => request<{ quote: EquivalentQuote }>(`/v1/equivalents/${mint}/quote?amount=${amount}`, { signal }).then((r) => r.quote),
  equivalentBuy: (mint, amount) => request(`/v1/equivalents/${mint}/buy?amount=${amount}`),
  recordEquivalentOrder: (body) => request('/v1/equivalents/orders', { method: 'POST', body }),
  startOndo: (mint, amount) => request(`/v1/equivalents/${mint}/ondo`, { method: 'POST', body: { amount, origin: 'web' } }),
  equivalentOrders: (pending) => request<{ orders: EquivalentOrder[] }>(`/v1/me/equivalents/orders${pending ? '?pending=1' : ''}`).then((r) => r.orders),
  equivalentOrder: (id) => request<{ order: EquivalentOrder }>(`/v1/me/equivalents/orders/${id}`).then((r) => r.order),
  equivalentHoldings: () => request('/v1/me/equivalents/holdings'),
};

// ---------------------------------------------------------------- equivalents (another issuer's 1:1 token on Solana)
export type Equivalent = StockEquivalent & {
  issuerName: string;
  signatures: 1 | 2;
  hours: '24/5' | '24/7';
  tradingOpen: boolean;
  opensAt: string | null;
};
/** Whether Ondo stocks trade right now (24/5, and Jupiter quoting). */
export type OndoMarket = { open: boolean; session: 'overnight' | 'pre' | 'core' | 'post' | 'closed'; opensAt: string | null; source: 'schedule' | 'jupiter'; checkedAt: string | null };
/** Ondo: Relay bridges the USDC to Solana, then a Jupiter order. */
export type OndoQuote = { amountIn: string; bridgedUsdc: string; amountOut: string; valueOutUsd: number | null; costPct: number | null; feesUsd: number; seconds: number | null; router: string };
/** marketClosed: US shares aren't trading, so the price was checked against the last close (up to 6%, not 3%). */
/** buyingPaused: Stokd isn't taking buys over a weekend or US market holiday; buyingResumesAt is when it opens again. */
/** Where US shares are in their trading week. Tokens trade around the clock; the shares behind them don't. */
export type MarketSession = 'regular' | 'pre' | 'after' | 'overnight' | 'weekend' | 'holiday';
/** market.endsAt: when the session next changes; market.opensAt: when regular hours next open (null while open). */
export type BuyingPause = {
  buyingPaused?: boolean;
  buyingResumesAt?: string | null;
  market?: { session: MarketSession; endsAt: string | null; opensAt: string | null };
};
export type EquivalentQuote = (XQuote | OndoQuote) & { marketClosed?: boolean } & BuyingPause;
export type EquivalentStage = 'bridging' | 'awaiting_signature' | 'swapping' | 'done' | 'failed' | 'returning' | 'returned';
export type EquivalentOrder = {
  requestId: string;
  symbol: string;
  mint: string;
  issuer: string;
  route: string;
  /** Ondo orders only; null for one-step Relay orders. */
  stage: EquivalentStage | null;
  origin: 'phone' | 'web';
  status: 'pending' | 'success' | 'failure' | 'refund';
  amountIn: string;
  amountOut: string | null;
  baseTx: string | null;
  /** The delivery of the stock on Solana (Relay's fill, or the Jupiter swap). */
  solanaTx: string | null;
  bridgeTx: string | null;
  returnTx: string | null;
  recipient: string | null;
  error: { code: string; message: string; at: string } | null;
  /** Waiting for the linked phone to approve the Solana step. */
  needsPhone: boolean;
  attestationUid: string | null;
  createdAt: string;
  updatedAt: string;
};
export type EquivalentHolding = { issuer: string; issuerName: string; symbol: string; ticker: string; name: string; logo: string | null; mint: string; shares: number; price: number | null; value: number | null };

// ---------------------------------------------------------------- stocks not on Base (xStocks on Solana)
export type XStock = { symbol: string; name: string; mint: string; decimals: number; logo: string | null; price: number | null; change24hPct: number | null; liquidityUsd: number; costPct: number | null };
export type XQuote = { amountIn: string; amountOut: string; minimumOut: string | null; valueOutUsd: number | null; feesUsd: number; costPct: number | null; seconds: number | null };
export type XOrder = { requestId: string; symbol: string; mint: string; amountIn: string; amountOut: string | null; status: 'pending' | 'success' | 'failure' | 'refund'; baseTx: string | null; solanaTx: string | null; createdAt: string; attestationUid?: string | null; attestationUrl?: string | null; tokenAccount?: string | null; route?: string; jupiter?: { signature?: string } | null };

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

// ---------------------------------------------------------------- squad chat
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
export type SwapQuote = { side: 'buy' | 'sell'; amountIn: string; amountOut: string; minOut: string; priceImpactPct: number | null; gasUsd: number | null; venues: string[]; slippageBps: number; router?: SwapRouter; marketClosed?: boolean } & BuyingPause;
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

/** Mirrors contracts/src/Allowance.sol. */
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

// ---------------------------------------------------------------- residence and eligibility (Reg S: no US persons)
export type TradeRoute = 'base' | 'squads' | 'xstocks' | 'backpack' | 'ondo' | 'agents';
export type EligibilityReason = 'sign_in' | 'declare' | 'us_person' | 'country' | 'connection';
export type Eligibility = {
  /** May trade on at least the Base route. */
  allowed: boolean;
  reason: EligibilityReason | null;
  /** Declared country of residence. */
  country: string | null;
  /** Where the connection comes from, when the server could tell. */
  ipCountry: string | null;
  /** Confirmed "I am not a US person". */
  declared: boolean;
  routes: Record<TradeRoute, boolean>;
};
export const fetchEligibility = () => request<Eligibility>('/v1/me/eligibility');
/** Saves where the person lives with their "not a US person" confirmation. Answers with the new eligibility. */
export const saveResidence = (country: string) => request<Eligibility>('/v1/me/residence', { method: 'PUT', body: { country, notUsPerson: true } });
