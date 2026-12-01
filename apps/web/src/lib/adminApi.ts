/**
 * The admin dashboard's calls (backend routes/admin.ts). Read only. Every query key starts with 'admin', which the
 * saved query cache skips (queryCache.ts), so other people's details never land in this browser's storage.
 */
import { request } from './api';

export type Paged<T> = { rows: T[]; total: number; page: number; pageSize: number };
export type Breakdown = { key: string | null; n: number };

export type Overview = {
  kpis: Record<string, number | string | null>;
  sources: Breakdown[];
  countries: Breakdown[];
  platforms: Breakdown[];
  orderStatus: Breakdown[];
  issuers: (Breakdown & { volume: string })[];
  agentApps: Breakdown[];
  topStocks: { address: string; symbol: string | null; icon: string | null; squads: number; volume: string }[];
  squadChainId: number;
};

export type DayPoint = { day: string; users: number; squads: number; seats: number; seat_volume: string; orders: number; order_volume: string; agents: number };
export type Series = { days: number; usersBefore: number; series: DayPoint[] };

export type AdminUser = {
  id: string; address: string; handle: string | null; avatar: string | null; country: string | null; email: string | null; email_opt_in: boolean;
  signup_source: 'web' | 'ios' | 'android' | null; not_us_person_at: string | null; has_pin: boolean; solana_address: string | null; created_at: string;
  seats: number; invested: string; orders: number; ordered: string; squads_created: number; passkeys: number; agents: number; last_active: string | null;
};

export type AdminSquad = {
  chain_id: number; id: string; creator: string; creator_handle: string | null; creator_id: string | null; stock: string; symbol: string | null; name: string | null; icon: string | null;
  seats: number; seats_taken: number; seat_price: string; status: 'open' | 'filled' | 'refunded'; deadline: string; gate: string | null;
  usdc_in: string | null; stock_out: string | null; created_tx: string; created_at: string; filled_tx: string | null; filled_at: string | null; refunded_at: string | null; messages: number;
};

export type AdminSeat = {
  chain_id: number; squad_id: string; member: string; member_handle: string | null; member_id: string | null; payer: string; amount: string; shares: string | null;
  refunded: boolean; tx_hash: string; taken_at: string; status: string; symbol: string | null; icon: string | null;
};

export type AdminOrder = {
  request_id: string; user_id: string; handle: string | null; address: string | null; side: string; symbol: string; mint: string; amount_in: string; amount_out: string | null;
  status: string; stage: string | null; route: string; issuer: string; origin: string; base_tx: string | null; solana_tx: string | null; attestation_uid: string | null;
  created_at: string; updated_at: string; receipt_error: string | null; receipt_tries: number | null;
};

export type AdminStock = {
  address: string; symbol: string; name: string; icon: string | null; decimals: number; active: boolean; price_feed: string | null; total_supply: string | null;
  multiplier: number; isin: string | null; first_mint_at: string | null; squads: number; open_squads: number; volume: string; alerts: number; created_30d: number; redeemed_30d: number;
};

export type AdminAgent = {
  id: string; client_name: string; client_id: string; address: string; handle: string | null; user_id: string | null; created_at: string; last_used_at: string | null;
  revoked_at: string | null; per_trade: string | null; daily: string | null;
};

export type UserDetail = {
  user: Omit<AdminUser, 'seats' | 'invested' | 'orders' | 'ordered' | 'squads_created' | 'passkeys' | 'agents' | 'last_active'> & {
    pin_tries: number; push_squads: boolean; push_boosts: boolean; sessions_valid_after: string | null; updated_at: string;
  };
  seats: { squad_id: string; member: string; payer: string; amount: string; shares: string | null; refunded: boolean; tx_hash: string; taken_at: string; status: string; symbol: string | null; icon: string | null }[];
  created: { squad_id: string; status: string; seats: number; seats_taken: number; seat_price: string; deadline: string; created_at: string; symbol: string | null; icon: string | null }[];
  orders: { request_id: string; symbol: string; issuer: string; route: string; origin: string; status: string; stage: string | null; amount_in: string; amount_out: string | null; base_tx: string | null; solana_tx: string | null; attestation_uid: string | null; created_at: string }[];
  agents: { id: string; client_name: string; created_at: string; last_used_at: string | null; revoked_at: string | null }[];
  passkeys: { backed_up: boolean; transports: string | null; created_at: string; last_used_at: string | null }[];
  devices: { platform: string; created_at: string }[];
  alerts: { direction: string; target: string; created_at: string; triggered_at: string | null; triggered_price: string | null; symbol: string | null }[];
  snapshots: { day: string; value: string; invested: string }[];
  agentLimits: { per_trade: string; daily: string; updated_at: string } | null;
};

export type SystemInfo = {
  cursors: { name: string; chain_id: number; last_block: string; updated_at: string }[];
  queues: Record<string, number>;
  tables: { name: string; rows: number; bytes: number }[];
  recentErrors: { kind: string; ref: string; error: string; at: string }[];
  events: { n: number; last: string | null };
};

/** Query string from the non-empty values. */
export function qs(params: Record<string, string | number | undefined | null>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const adminApi = {
  me: () => request<{ admin: true; address: string }>('/v1/admin/me'),
  overview: () => request<Overview>('/v1/admin/overview'),
  timeseries: (days: number) => request<Series>(`/v1/admin/timeseries?days=${days}`),
  users: (q: string) => request<Paged<AdminUser>>(`/v1/admin/users${q}`),
  user: (id: string) => request<UserDetail>(`/v1/admin/users/${encodeURIComponent(id)}`),
  squads: (q: string) => request<Paged<AdminSquad>>(`/v1/admin/squads${q}`),
  seats: (q: string) => request<Paged<AdminSeat>>(`/v1/admin/seats${q}`),
  orders: (q: string) => request<Paged<AdminOrder>>(`/v1/admin/orders${q}`),
  stocks: (q: string) => request<Paged<AdminStock>>(`/v1/admin/stocks${q}`),
  agents: (q: string) => request<Paged<AdminAgent>>(`/v1/admin/agents${q}`),
  system: () => request<SystemInfo>('/v1/admin/system'),
};
