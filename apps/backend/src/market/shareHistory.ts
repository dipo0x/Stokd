/**
 * A share's whole price history, from the day it listed, for the chart's "All" range. Nasdaq's own API only goes back
 * ten years (and its multi-decade chart call doesn't finish), and a token's pool only back to when it launched, so
 * "All" would stop long after a company went public. Yahoo Finance's chart endpoint gives weekly closes from the first
 * trade, already adjusted for splits. Unofficial and unlicensed for redistribution, like the Nasdaq feed: everything
 * Yahoo-specific stays in this file so a licensed source can replace it.
 */
import { shared } from '../cache.js';
import { requestJson } from './fetch.js';

type YahooChart = {
  chart?: { result?: { timestamp?: number[]; indicators?: { quote?: { close?: (number | null)[] }[] } }[] | null };
};

export type HistoryPoint = { t: number; v: number };

const KEY = (ticker: string) => `share-history:${ticker}`;
/** A good answer is kept a day (a new week's close only adds one point); a failed one is retried in minutes. */
const keepSeconds = (v: HistoryPoint[] | null) => (v ? 24 * 3600 : 300);

/** Yahoo writes a share class with a dash ("BRK-B"), Nasdaq with a dot ("BRK.B"). */
const yahooSymbol = (ticker: string) => ticker.replace(/\./g, '-');

/** Pure: weekly closes out of Yahoo's reply, oldest first, gaps dropped. */
export function parseHistory(body: YahooChart): HistoryPoint[] {
  const r = body.chart?.result?.[0];
  const ts = r?.timestamp;
  const close = r?.indicators?.quote?.[0]?.close;
  if (!ts || !close) return [];
  const out: HistoryPoint[] = [];
  for (let i = 0; i < ts.length; i++) {
    const v = close[i];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out.push({ t: ts[i]!, v });
  }
  return out;
}

async function load(ticker: string): Promise<HistoryPoint[] | null> {
  const now = Math.floor(Date.now() / 1000);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(ticker))}?period1=0&period2=${now}&interval=1wk&events=history`;
  try {
    const pts = parseHistory(await requestJson<YahooChart>(url, { timeoutMs: 15_000 }));
    return pts.length > 1 ? pts : null;
  } catch {
    return null;
  }
}

/** Weekly closes since the share's first trade, cached; null when the source has nothing for this ticker. */
export function shareHistory(ticker: string): Promise<HistoryPoint[] | null> {
  return shared(KEY(ticker), keepSeconds, () => load(ticker));
}
