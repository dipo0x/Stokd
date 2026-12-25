/** Server-side reads of the public API for the landing page. Nothing here is invented: if the API is down, the page says so. */
const API = process.env.NEXT_PUBLIC_API_URL ?? 'https://api.stokdapp.xyz';

export type LStock = {
  address: string;
  symbol: string;
  name: string;
  icon: string | null;
  price: { value: string; change24hPct: number | null; spark: number[] | null } | null;
  market?: { dex: string } | null;
  /** Has a Base market or an xStock on Solana. Missing from an API older than Solana stocks. */
  buyable?: boolean;
};
export type LSquad = {
  id: string;
  code: string;
  stock: { address: string; symbol: string | null; name: string | null; decimals: number | null };
  seats: number;
  seatsTaken: number;
  seatsLeft: number;
  seatPrice: string;
  deadline: string;
  status?: 'open' | 'filled' | 'refunded';
};

const canBuy = (s: LStock) => s.buyable ?? !!s.market;

async function get<T>(path: string, revalidate = 30): Promise<T | null> {
  try {
    const res = await fetch(`${API}${path}`, { next: { revalidate } });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

type LConfig = { squadChainId: number; testnet: boolean; squad: string; testStocks?: Record<string, string> };

export async function landingData() {
  const [stocks, squads, config] = await Promise.all([
    get<{ stocks: LStock[] }>('/v1/stocks'),
    get<{ squads: LSquad[] }>('/v1/squads?status=open&limit=6'),
    get<LConfig>('/v1/config', 300),
  ]);
  const all = stocks?.stocks ?? [];
  const priced = all.filter((s) => s.price && s.price.change24hPct != null);
  // Biggest movers first, like "Hot stocks" in the app.
  const hot = priced.filter(canBuy).sort((a, b) => Math.abs(b.price!.change24hPct!) - Math.abs(a.price!.change24hPct!));
  // Squads on the test network hold stand-in tokens the stock list does not name; the config does.
  const byAddress = new Map<string, string>();
  for (const [symbol, address] of Object.entries(config?.testStocks ?? {})) byAddress.set(address.toLowerCase(), symbol);
  for (const s of all) byAddress.set(s.address.toLowerCase(), s.symbol);
  const names = new Map(all.map((s) => [s.symbol, s.name]));
  const open = (squads?.squads ?? []).map((q) => {
    const symbol = q.stock.symbol ?? byAddress.get(q.stock.address.toLowerCase()) ?? null;
    return { ...q, stock: { ...q.stock, symbol, name: q.stock.name ?? (symbol ? names.get(symbol) ?? null : null) } };
  });
  const updatedAt = priced.reduce<string | null>((m, s) => {
    const t = (s.price as { updatedAt?: string }).updatedAt;
    return t && (!m || t > m) ? t : m;
  }, null);
  return {
    ok: !!stocks,
    listed: all.length,
    tradable: all.filter(canBuy).length,
    hot,
    squads: open,
    seatsOpen: open.reduce((n, q) => n + q.seatsLeft, 0),
    updatedAt,
    chain: { id: config?.squadChainId ?? 8453, testnet: config?.testnet ?? false, squad: config?.squad ?? null },
  };
}
export type LandingData = Awaited<ReturnType<typeof landingData>>;

export async function squadById(id: string) {
  return get<{ squad: LSquad & { status: 'open' | 'filled' | 'refunded' }; members: { address: string; handle: string | null; avatar: string | null }[] }>(
    `/v1/squads/${encodeURIComponent(id)}`,
    15,
  );
}

export const tickerOf = (symbol: string | null) => (symbol ?? '?').replace(/c$/, '');
export const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
export const dollarsFromUnits = (units: string) => (Number(units) / 1e6).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
export function left(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'ended';
  const h = Math.floor(ms / 3.6e6);
  if (h >= 48) return `${Math.floor(h / 24)}d left`;
  if (h >= 1) return `${h}h left`;
  return `${Math.max(1, Math.floor(ms / 6e4))}m left`;
}
export function spark(values: number[] | null, w = 80, h = 26) {
  if (!values || values.length < 2) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * w).toFixed(1)} ${(h - ((v - min) / span) * (h - 2) - 1).toFixed(1)}`).join('');
}

export type LPortfolio = {
  user: { address: string; handle: string; avatar: string | null; country?: string | null; joinedAt: string };
  /** The owner made it private: no money in it here. */
  private?: boolean;
  holdings: { stock: string; symbol: string | null; name: string | null; invested: string; squads: number }[];
  invested: string;
  openSeats: number;
  performance: { value: string; pnl: string; pnlPct: number | null; dayChangePct: number | null } | null;
};

/** A public portfolio by handle, for the shareable /u/[handle] page. */
export async function portfolioByHandle(handle: string) {
  return get<LPortfolio>(`/v1/users/${encodeURIComponent(handle)}/portfolio`, 60);
}
