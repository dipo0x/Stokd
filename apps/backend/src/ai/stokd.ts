/**
 * What every Stokd answer shares: the model, the client, the catalogue of stocks a mix may hold (live
 * prices, a market on Base) and the server-side check that turns Claude's proposed mix into one that
 * only holds real, tradable stocks with shares summing to 100. Used by Ask Stokd and squad chat.
 */
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';

import { shared } from '../cache.js';
import { env } from '../env.js';
import { buildStockList, STOCKS_KEY, STOCKS_TTL } from '../routes/squads.js';

export const STOKD_MODEL = 'claude-opus-5-5';
export const MIN_BUDGET = 5;
export const MAX_BUDGET = 100_000;
export const MAX_LINES = 6;

/** What Claude must answer with. Addresses tie each line to a real token; the server re-checks them. */
export const MixDraft = z.object({
  title: z.string().describe('Three to five words naming the mix, e.g. "Chip makers, equal weight".'),
  summary: z.string().describe('One or two plain sentences on why these stocks fit the request. No hype.'),
  budgetUsd: z.number().describe('The total in US dollars the person asked to invest, or the given default.'),
  lines: z
    .array(
      z.object({
        address: z.string().describe('The token address copied exactly from the catalogue.'),
        symbol: z.string(),
        pct: z.number().describe('Whole-number share of the budget. All lines sum to 100.'),
        reason: z.string().describe('One short sentence, under 15 words, on why this stock is in the mix.'),
      }),
    )
    .min(1)
    .max(MAX_LINES),
  suggestions: z.array(z.string()).max(4).describe('Up to four short follow-up adjustments the person might tap, e.g. "Make it equal".'),
});
export type MixDraft = z.infer<typeof MixDraft>;

/** A checked mix, as POST /v1/ask returns it and squad chat stores it. */
export type MixLine = { address: string; symbol: string; pct: number; reason: string; name: string; price: number; change24hPct: number | null };
export type Mix = { title: string; summary: string; budgetUsd: number; lines: MixLine[]; suggestions: string[] };

export type CatalogueStock = {
  address: string;
  symbol: string;
  name: string;
  price: number;
  change24hPct: number | null;
  liquidityUsd: number;
  volume24hUsd: number | null;
};

/** The stocks a mix may hold: a live price and a market on Base. Shared with the stock list cache. */
export async function catalogue(): Promise<CatalogueStock[]> {
  const { stocks } = await shared(STOCKS_KEY, STOCKS_TTL, buildStockList);
  return stocks
    .filter((s) => s.price && s.market && s.market.liquidityUsd >= 1_000)
    .map((s) => ({
      address: s.address.toLowerCase(),
      symbol: s.symbol.replace(/c$/, ''),
      name: s.name,
      price: Number(s.price!.value),
      change24hPct: s.price!.change24hPct,
      liquidityUsd: Math.round(s.market!.liquidityUsd),
      volume24hUsd: s.market!.volume24hUsd == null ? null : Math.round(s.market!.volume24hUsd),
    }));
}

/** "+1.23%", "-0.40%" or "n/a". */
export function formatMove(pct: number | null) {
  return pct == null ? 'n/a' : `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
}

export const CATALOGUE_HEADING = 'Catalogue (address | symbol | name | price | 24h move | liquidity on Base):';

/** One line per stock, in the order the catalogue heading names. */
export function catalogueText(stocks: CatalogueStock[]) {
  return stocks
    .map((s) => `${s.address} | ${s.symbol} | ${s.name} | $${s.price.toFixed(2)} | 24h ${formatMove(s.change24hPct)} | liquidity $${s.liquidityUsd.toLocaleString('en-US')}`)
    .join('\n');
}

/**
 * Text a person wrote, made safe to put between our own <tags> in a prompt: it can't close or open one,
 * so it can't pose as Stokd, the system or another section of the message.
 */
export function untrusted(text: string) {
  return text.replace(/</g, '‹').replace(/>/g, '›');
}

const clip = (v: string, max: number) => (v.length > max ? `${v.slice(0, max - 1)}…` : v);

/** Null when this server has no ANTHROPIC_API_KEY. */
export function stokdClient(): Anthropic | null {
  return env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 2 }) : null;
}

/**
 * Keeps only real, tradable lines, merges duplicates and renormalises so the shares sum to 100. Null when
 * no line survives.
 */
export function finishMix(draft: MixDraft, stocks: CatalogueStock[], defaultBudget: number): Mix | null {
  const byAddress = new Map(stocks.map((s) => [s.address, s]));
  const merged = new Map<string, { address: string; symbol: string; pct: number; reason: string }>();
  for (const line of draft.lines) {
    const s = byAddress.get(line.address.toLowerCase());
    if (!s || !Number.isFinite(line.pct)) continue;
    const prev = merged.get(s.address);
    if (prev) prev.pct += Math.max(0, line.pct);
    else merged.set(s.address, { address: s.address, symbol: s.symbol, pct: Math.max(0, line.pct), reason: clip(line.reason, 160) });
  }
  const lines = [...merged.values()].filter((l) => l.pct > 0).slice(0, MAX_LINES);
  if (lines.length === 0) return null;
  const total = lines.reduce((a, l) => a + l.pct, 0);
  let acc = 0;
  lines.forEach((l, i) => {
    l.pct = i === lines.length - 1 ? 100 - acc : Math.round((l.pct / total) * 100);
    acc += l.pct;
  });

  const budgetUsd = Math.min(MAX_BUDGET, Math.max(MIN_BUDGET, Math.round((Number.isFinite(draft.budgetUsd) && draft.budgetUsd) || defaultBudget)));
  // The model's words are shown to people and stored: keep them to the sizes the app expects.
  return {
    title: clip(draft.title, 80),
    summary: clip(draft.summary, 500),
    budgetUsd,
    lines: lines.map((l) => {
      const s = byAddress.get(l.address)!;
      return { ...l, name: s.name, price: s.price, change24hPct: s.change24hPct };
    }),
    suggestions: draft.suggestions.slice(0, 4).map((x) => clip(x, 80)),
  };
}
