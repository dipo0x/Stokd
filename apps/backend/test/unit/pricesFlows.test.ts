import { describe, expect, it } from 'vitest';

import { batches, decodeTransfer, SUPPLY_MANAGER, toFlows, TRANSFER_TOPIC, type RawLog } from '../../src/market/flows.js';
import {
  inSession,
  nasdaqTicker,
  nasdaqWallToEpoch,
  normalizeExchange,
  normalizeStatus,
  parseChart,
  parseInfo,
  parseLastTrade,
  parseHistorical,
  parseMoney,
  parsePct,
  transientError,
  type ShareQuote,
} from '../../src/market/nasdaq.js';
import { parseOhlcv } from '../../src/market/poolChart.js';
import { choosePrice, priceLabel, shareSpark, thin } from '../../src/market/prices.js';
import { dailyWindow, isNotIssued } from '../../src/market/stockChart.js';
import { equityFeedMap } from '../../src/market/sync.js';

const iso = (ms: number) => new Date(ms).toISOString();

describe('ticker mapping', () => {
  it('drops the issuer suffix and keeps class-share dots', () => {
    expect(nasdaqTicker('NVDAc')).toBe('NVDA');
    expect(nasdaqTicker('BRK.Bc')).toBe('BRK.B');
    expect(nasdaqTicker('ADBEc')).toBe('ADBE');
    // Only the trailing "c" goes: a ticker that itself ends in C keeps it.
    expect(nasdaqTicker('CRCLc')).toBe('CRCL');
  });
});

describe('Nasdaq parsing', () => {
  it('reads money, percents, statuses and venues', () => {
    expect(parseMoney('$1,102.15')).toBe(1102.15);
    expect(parseMoney('N/A')).toBeNull();
    expect(parseMoney('')).toBeNull();
    expect(parsePct('-1.79%')).toBe(-1.79);
    expect(normalizeStatus('Closed')).toBe('closed');
    expect(normalizeStatus('Market Open')).toBe('open');
    expect(normalizeStatus('Pre-Market')).toBe('pre');
    expect(normalizeStatus('After-Hours')).toBe('after');
    expect(normalizeStatus('')).toBeNull();
    expect(normalizeExchange('NASDAQ-GS')).toBe('Nasdaq');
    expect(normalizeExchange('NYSE')).toBe('NYSE');
    expect(normalizeExchange('NYSE MKT')).toBe('NYSE American');
  });

  it('turns last-trade stamps into instants (New York time, EST and EDT)', () => {
    // A bare date is that day's close: 16:00 EST = 21:00 UTC.
    expect(parseLastTrade('Nov 20, 2026')).toEqual({ at: Date.parse('2026-11-20T21:00:00Z'), hasTime: false });
    expect(parseLastTrade('Nov 23, 2026 10:35 AM ET')).toEqual({ at: Date.parse('2026-11-23T15:35:00Z'), hasTime: true });
    // Summer: EDT is UTC-4.
    expect(parseLastTrade('Jul 1, 2026 3:59 PM ET')!.at).toBe(Date.parse('2026-07-01T19:59:00Z'));
    expect(parseLastTrade('no date')).toBeNull();
  });

  it("converts the chart's wall-clock x values", () => {
    // ADBE's first point on 20 Nov 2026 was x=1795147200000, labelled "4:00 AM ET".
    expect(iso(nasdaqWallToEpoch(1795147200000))).toBe('2026-11-20T09:00:00.000Z');
    const pts = parseChart({ data: { chart: [{ x: 1795132800000, y: 217.71 }, { x: 1795046400000, y: 221.68 }] } }, true);
    // Daily rows sit at 16:00 ET and come back oldest first.
    expect(pts.map((p) => iso(p.t * 1000))).toEqual(['2026-11-19T21:00:00.000Z', '2026-11-20T21:00:00.000Z']);
  });

  it('reads the historical table (the daily fallback for BRK.B)', () => {
    const pts = parseHistorical({ data: { tradesTable: { rows: [{ date: '11/20/2026', close: '$569.88' }, { date: '11/19/2026', close: '$572.04' }, { date: 'x', close: '$1' }] } } });
    expect(pts).toEqual([
      { t: Date.parse('2026-11-19T21:00:00Z') / 1000, v: 572.04 },
      { t: Date.parse('2026-11-20T21:00:00Z') / 1000, v: 569.88 },
    ]);
  });

  it('parses an info answer and tells vendor errors from unknown tickers', () => {
    const q = parseInfo(
      {
        data: {
          symbol: 'BRK.B',
          exchange: 'NYSE',
          marketStatus: 'Closed',
          primaryData: { lastSalePrice: '$569.88', netChange: '-2.16', percentageChange: '-0.38%', lastTradeTimestamp: 'Nov 20, 2026', isRealTime: false },
        },
      },
      'BRK.B',
      Date.parse('2026-11-22T23:00:00Z'),
    )!;
    expect(q).toMatchObject({ ticker: 'BRK.B', exchange: 'NYSE', lastSale: 569.88, changePct: -0.38, previousClose: 572.04, marketStatus: 'closed', lastTradeHasTime: false });
    expect(parseInfo({ data: null }, 'X')).toBeNull();
    expect(transientError({ data: null, status: { bCodeMessage: [{ code: 3004, errorMessage: 'Error while calling vendor' }] } })).toBe(true);
    expect(transientError({ data: null, status: { bCodeMessage: [{ code: 1001, errorMessage: 'Symbol not exists.' }] } })).toBe(false);
  });

  it('knows the extended session', () => {
    expect(inSession(Date.parse('2026-11-23T15:00:00Z'))).toBe(true); // Monday 10:00 ET
    expect(inSession(Date.parse('2026-11-23T08:30:00Z'))).toBe(false); // Monday 03:30 ET
    expect(inSession(Date.parse('2026-11-22T18:00:00Z'))).toBe(false); // Sunday
  });
});

const NOW = Date.parse('2026-11-22T23:00:00Z');
const quote = (over: Partial<ShareQuote> = {}): ShareQuote => ({
  ticker: 'SNDK',
  exchange: 'Nasdaq',
  lastSale: 79.24,
  change: -15.155,
  changePct: -16.06,
  previousClose: 94.395,
  marketStatus: 'closed',
  lastTradeAt: '2026-11-20T21:00:00.000Z',
  lastTradeHasTime: false,
  realTime: false,
  fetchedAt: new Date(NOW - 60_000).toISOString(),
  ...over,
});

describe('price source choice', () => {
  const nav = { value: 649.44, updatedAt: '2026-11-20T21:15:17Z', dayAgo: 640 };
  const pool = { dex: 'aerodrome', priceUsd: 650.1, change24hPct: 1.2 };

  it('prefers Chainlink, then the pool, then the share x multiplier', () => {
    expect(choosePrice({ nav, pool, quote: quote(), multiplier: 8, now: NOW })).toMatchObject({ source: 'chainlink', value: '649.44', label: 'Chainlink NAV' });
    expect(choosePrice({ nav: null, pool, quote: quote(), multiplier: 8, now: NOW })).toMatchObject({ source: 'pool', value: '650.10', venue: 'aerodrome', marketStatus: null });
    const n = choosePrice({ nav: null, pool: null, quote: quote(), multiplier: 8, now: NOW })!;
    expect(n).toMatchObject({ source: 'nasdaq', value: '633.92', sharePrice: 79.24, multiplier: 8, label: 'Nasdaq last sale x 8' });
    expect(n.change24hPct).toBe(-16.06);
  });

  it('skips a pool with no price and a quote older than a week', () => {
    expect(choosePrice({ nav: null, pool: { dex: 'uniswap', priceUsd: null, change24hPct: null }, quote: quote(), multiplier: 1, now: NOW })!.source).toBe('nasdaq');
    expect(choosePrice({ nav: null, pool: null, quote: quote({ fetchedAt: new Date(NOW - 8 * 86_400_000).toISOString() }), multiplier: 1, now: NOW })).toBeNull();
    expect(choosePrice({ nav: { ...nav, value: 0 }, pool: null, quote: null, multiplier: 1, now: NOW })).toBeNull();
  });

  it('labels NYSE shares and a multiplier of 1 plainly', () => {
    expect(priceLabel({ source: 'nasdaq', exchange: 'NYSE', multiplier: 1 })).toBe('NYSE last sale');
    expect(priceLabel({ source: 'nasdaq', exchange: 'NYSE', multiplier: 1.0216 })).toBe('NYSE last sale x 1.02');
  });

  it('builds a week sparkline from daily closes and the latest sale', () => {
    const day = 86_400;
    const daily = [10, 9, 8, 7, 6, 5].map((back, i) => ({ t: NOW / 1000 - back * day, v: 100 + i }));
    expect(shareSpark(daily, quote({ lastSale: 110, lastTradeAt: new Date(NOW).toISOString() }), 2, NOW)).toEqual([206, 208, 210, 220]);
    expect(shareSpark(daily.slice(0, 2), null, 1, NOW)).toBeNull();
    expect(thin([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([1, 4, 7]);
  });

  it('charts never-issued tokens as the share and windows daily history', () => {
    expect(isNotIssued({ totalSupply: null })).toBe(true);
    expect(isNotIssued({ totalSupply: '0.000000000000000000' })).toBe(true);
    expect(isNotIssued({ totalSupply: '520' })).toBe(false);
    const pts = [40, 20, 5, 1].map((d) => ({ t: NOW / 1000 - d * 86_400, v: d }));
    expect(dailyWindow(pts, '1W', NOW).map((p) => p.v)).toEqual([5, 1]);
    expect(dailyWindow(pts, '1M', NOW).map((p) => p.v)).toEqual([20, 5, 1]);
    expect(dailyWindow(pts, 'ALL', NOW)).toHaveLength(4);
  });

  it('reads GeckoTerminal candles oldest first', () => {
    expect(parseOhlcv([[3, 1, 1, 1, 133.6, 0], [1, 1, 1, 1, 135, 0], [2, 1, 1, 1, 0, 0], 'x'])).toEqual([
      { t: 1, v: 135 },
      { t: 3, v: 133.6 },
    ]);
  });
});

describe('Chainlink feed mapping', () => {
  it('maps thin directory entries (ANT) and skips 24/7 feeds', () => {
    const m = equityFeedMap([
      { name: 'Coinbase NVDA', proxyAddress: '0x04689a41629776563E6822F76f2e57D148d28513', docs: { baseAsset: 'NVDA', assetClass: 'Equity', productType: 'Price' } },
      { name: 'Coinbase NVDA (24/7)', proxyAddress: '0x48D9731AF6cc55b879FE76a4Bd1A6c2C0bDaf944', docs: { baseAsset: 'NVDA', assetClass: 'Equities', productType: 'Price' } },
      { name: 'Coinbase ANT / USD', proxyAddress: '0xeEDc7412E991a3F2BD693eb2aC7fB0F27d4660dA', docs: { attributeType: 'equity_price', marketHours: 'us_equities_24/5' } },
      { name: 'ETH / USD', proxyAddress: '0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70', docs: { baseAsset: 'ETH', assetClass: 'Crypto', productType: 'Price' } },
    ]);
    expect([...m.entries()]).toEqual([
      ['NVDA', '0x04689a41629776563e6822f76f2e57d148d28513'],
      ['ANT', '0xeedc7412e991a3f2bd693eb2ac7fb0f27d4660da'],
    ]);
  });
});

// ---------------------------------------------------------------- flows (real logs from Base, Nov 2026)

const word = (addr: string) => `0x${'0'.repeat(24)}${addr.replace(/^0x/, '').toLowerCase()}`;
const ZERO = `0x${'0'.repeat(64)}`;
const SPCX = '0xb2000000000000000000007b9fcbd005511acbd5';
const ANT = '0xb20000000000000000000016e38fd364d271ba28';
const HOLDER = '0xb5ef91ce939f2c390cff462bb231e74bb228deb4';
const log = (o: Partial<RawLog> & { from: string; to: string; amount: string; tx: string; idx: number; block?: number; token?: string }): RawLog => ({
  address: o.token ?? SPCX,
  topics: [TRANSFER_TOPIC, o.from === 'zero' ? ZERO : word(o.from), o.to === 'zero' ? ZERO : word(o.to)],
  data: `0x${BigInt(o.amount).toString(16).padStart(64, '0')}`,
  blockNumber: `0x${(o.block ?? 59_542_054).toString(16)}`,
  transactionHash: o.tx,
  logIndex: `0x${o.idx.toString(16)}`,
  blockTimestamp: '0x6aff08a2',
});

describe('mint and burn decoding', () => {
  it('decodes the real ANTc creation log', () => {
    const t = decodeTransfer({
      address: ANT,
      topics: [TRANSFER_TOPIC, ZERO, word(HOLDER)],
      data: '0x0000000000000000000000000000000000000000000000000000000d96a7db90',
      blockNumber: '0x392f3e0',
      transactionHash: '0xd31572ba9409e45b32756fbdc0866d5ccacd300863e878ae49d1d0878e0fb5c3',
      logIndex: '0x8',
      blockTimestamp: '0x6b0050fa',
    })!;
    expect(t).toMatchObject({ token: ANT, from: '0x0000000000000000000000000000000000000000', to: HOLDER, amount: 0xd96a7db90n, block: 0x392f3e0n, logIndex: 8 });
    expect(t.time).toBe(0x6b0050fa);
    expect(toFlows([t])).toMatchObject([{ kind: 'created', wallet: HOLDER, amount: 0xd96a7db90n }]);
  });

  it('counts a redemption once, for the holder (the real SPCXc redemption: holder -> manager -> 0x0)', () => {
    const tx = '0x845b565048314133a996847fa0e6852f1d47bc999d3f25754d58addc58e06ae1';
    const transfers = [
      log({ from: HOLDER, to: SUPPLY_MANAGER, amount: '0x229e796dd', tx, idx: 0x1c1 }),
      log({ from: SUPPLY_MANAGER, to: 'zero', amount: '0x229e796dd', tx, idx: 0x1c2 }),
    ].map((l) => decodeTransfer(l)!);
    // The same logs read twice (overlapping windows) still make one redemption.
    const flows = toFlows([...transfers, ...transfers]);
    expect(flows).toHaveLength(1);
    expect(flows[0]).toMatchObject({ kind: 'redeemed', wallet: HOLDER, amount: 0x229e796ddn, txHash: tx, logIndex: 0x1c2 });
  });

  it('pairs two redemptions in one transaction by amount, and keeps an unmatched manager burn on the manager', () => {
    const tx = '0xaa';
    const other = '0x1111111111111111111111111111111111111111';
    const flows = toFlows(
      [
        log({ from: HOLDER, to: SUPPLY_MANAGER, amount: '100', tx, idx: 1 }),
        log({ from: other, to: SUPPLY_MANAGER, amount: '200', tx, idx: 2 }),
        log({ from: SUPPLY_MANAGER, to: 'zero', amount: '200', tx, idx: 3 }),
        log({ from: SUPPLY_MANAGER, to: 'zero', amount: '100', tx, idx: 4 }),
        log({ from: SUPPLY_MANAGER, to: 'zero', amount: '999', tx: '0xbb', idx: 1, block: 59_542_100 }),
        // A holder burning directly is theirs; a plain transfer is not a flow at all.
        log({ from: other, to: 'zero', amount: '5', tx: '0xcc', idx: 1, block: 59_542_200 }),
        log({ from: HOLDER, to: other, amount: '7', tx: '0xdd', idx: 1, block: 59_542_300 }),
      ].map((l) => decodeTransfer(l)!),
    );
    expect(flows.map((f) => [f.kind, f.wallet, f.amount])).toEqual([
      ['redeemed', other, 200n],
      ['redeemed', HOLDER, 100n],
      ['redeemed', SUPPLY_MANAGER, 999n],
      ['redeemed', other, 5n],
    ]);
  });

  it('ignores removed logs and non-Transfer events', () => {
    expect(decodeTransfer({ ...log({ from: 'zero', to: HOLDER, amount: '1', tx: '0x1', idx: 0 }), removed: true })).toBeNull();
    expect(decodeTransfer({ ...log({ from: 'zero', to: HOLDER, amount: '1', tx: '0x1', idx: 0 }), topics: ['0x5cdf07ad0fc222442720b108e3ed4c4640f0fadc2ab2253e66f259a0fea83480', word(SPCX), word(HOLDER)] })).toBeNull();
  });

  it('batches at most 10 tokens, furthest behind first', () => {
    const items = Array.from({ length: 23 }, (_, i) => ({ address: `t${i}`, next: BigInt(100 - i) }));
    const b = batches(items);
    expect(b.map((g) => g.length)).toEqual([10, 10, 3]);
    expect(b[0]![0]!.next).toBe(78n);
  });
});
