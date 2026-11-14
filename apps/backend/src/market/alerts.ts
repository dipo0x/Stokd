/** Checks open price alerts against the live NAV every minute and sends a push when one is hit. */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Address } from 'viem';

import { readNav } from '../chain/nav.js';
import { db, schema } from '../db/client.js';
import { notifyUsers } from '../push/expo.js';

import { MARKET_CHAIN_ID } from './sync.js';

const { priceAlerts, stocks } = schema;

export async function checkAlerts() {
  const open = await db.select().from(priceAlerts).where(isNull(priceAlerts.triggeredAt));
  if (open.length === 0) return 0;

  const rows = await db
    .select({ address: stocks.address, symbol: stocks.symbol, feed: stocks.priceFeed })
    .from(stocks)
    .where(and(eq(stocks.chainId, MARKET_CHAIN_ID), inArray(stocks.address, [...new Set(open.map((a) => a.stock))])));
  const byAddress = new Map(rows.map((r) => [r.address, r]));

  const navs = new Map<string, number>();
  await Promise.all(
    rows.map(async (r) => {
      if (!r.feed) return;
      const nav = await readNav(r.feed as Address).catch(() => null);
      if (nav) navs.set(r.address, nav.value);
    }),
  );

  let fired = 0;
  for (const alert of open) {
    const price = navs.get(alert.stock);
    if (price == null) continue;
    if (alert.direction === 'above' ? price < alert.target : price > alert.target) continue;

    // Claim it first so two overlapping runs can't both send.
    const claimed = await db
      .update(priceAlerts)
      .set({ triggeredAt: new Date(), triggeredPrice: price })
      .where(and(eq(priceAlerts.id, alert.id), isNull(priceAlerts.triggeredAt)))
      .returning({ id: priceAlerts.id });
    if (claimed.length === 0) continue;

    const symbol = byAddress.get(alert.stock)?.symbol.replace(/c$/, '') ?? 'Your stock';
    await notifyUsers(`alert:${alert.id}`, [alert.userId], {
      title: `${symbol} is ${alert.direction === 'above' ? 'up to' : 'down to'} $${price.toFixed(2)}`,
      body: `It ${alert.direction === 'above' ? 'rose above' : 'fell below'} your $${alert.target.toFixed(2)} alert.`,
      data: { type: 'price_alert', stock: alert.stock },
    }).catch(() => {});
    fired++;
  }
  return fired;
}

export function scheduleAlerts(log: { error: (o: object, m: string) => void }) {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    checkAlerts()
      .catch((err) => log.error({ err }, 'alert check failed'))
      .finally(() => (running = false));
  }, 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
