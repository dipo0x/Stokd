export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const TOKEN_KEY = 'stokd:token';
let token: string | null = null;

export function getToken() {
  if (token) return token;
  try {
    token = localStorage.getItem(TOKEN_KEY);
  } catch {}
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
  if (!res.ok) throw new ApiError(res.status, json?.error ?? 'error', json?.message ?? `Request failed (${res.status})`);
  return json as T;
}

// ---------------------------------------------------------------- types (mirror the backend)
export type User = { id: string; address: string; handle: string | null; avatar: string | null; country: string | null; createdAt: string };
export type Session = { address: string; user: User | null };
export type PublicUser = { address: string; handle: string | null; avatar: string | null };

export type DexMarket = { dex: string; pool: string; [k: string]: unknown };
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
  company: { name: string; summary: string | null; ceo: string | null; founded: string | null; headquarters: string | null; employees: number | null; website: string | null; industry: string | null } | null;
  news: { title: string; source: string | null; url: string; publishedAt: string }[] | null;
};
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
export const api = {
  nonceMessage: (address: string) => request<{ message: string }>(`/v1/auth/nonce?address=${address}`),
  verify: (message: string, signature: string) =>
    request<Session & { token: string }>('/v1/auth/verify', { method: 'POST', body: { message, signature } }),
  refresh: () => request<{ token: string; address: string }>('/v1/auth/refresh', { method: 'POST' }),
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
};
