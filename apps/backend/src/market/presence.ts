/**
 * Who is looking at a stock right now. Each open stock page pings every ~20 seconds; a viewer
 * counts for 45 seconds after their last ping. Kept in memory: it is live state, not a record.
 */
const TTL_MS = 45_000;
const seen = new Map<string, Map<string, number>>();

export function ping(stock: string, viewer: string) {
  const now = Date.now();
  let viewers = seen.get(stock);
  if (!viewers) seen.set(stock, (viewers = new Map()));
  viewers.set(viewer, now);
  return count(stock, now);
}

export function leave(stock: string, viewer: string) {
  seen.get(stock)?.delete(viewer);
}

export function count(stock: string, now = Date.now()) {
  const viewers = seen.get(stock);
  if (!viewers) return 0;
  for (const [id, at] of viewers) if (now - at > TTL_MS) viewers.delete(id);
  if (viewers.size === 0) seen.delete(stock);
  return viewers.size;
}
