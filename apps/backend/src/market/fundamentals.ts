import { cached, getJson } from './fetch.js';

type Fact = { start?: string; end: string; val: number; form: string; filed: string };
type Facts = { entityName: string; facts: Record<string, Record<string, { units: Record<string, Fact[]> }>> };

export type Quarter = {
  /** Last day of the fiscal quarter. */
  end: string;
  revenue: number | null;
  netIncome: number | null;
  eps: number | null;
};

export type Fundamentals = {
  /** Last 8 fiscal quarters, oldest first. */
  quarters: Quarter[];
  /** Trailing twelve months: the last four quarters added up. */
  ttm: {
    revenue: number | null;
    netIncome: number | null;
    eps: number | null;
    grossProfit: number | null;
    operatingIncome: number | null;
    researchAndDevelopment: number | null;
    dividendsPerShare: number | null;
  };
  /** Latest quarter against the same quarter a year earlier, in percent. */
  growth: { revenue: number | null; netIncome: number | null };
  balance: { asOf: string; assets: number | null; liabilities: number | null; cash: number | null; equity: number | null } | null;
  sharesOutstanding: { value: number; asOf: string } | null;
  source: string;
};

const DAY = 86_400_000;
const days = (f: Fact) => (f.start ? (Date.parse(f.end) - Date.parse(f.start)) / DAY : 0);
const FORMS = new Set(['10-Q', '10-K', '10-Q/A', '10-K/A', '20-F', '6-K']);

/**
 * All reported values of a concept, one per period (the latest filing wins). Companies switch tags
 * over the years (AMD left `Revenues` in 2017), so of the candidate tags the one with the most
 * recent period is used.
 */
function series(facts: Facts, names: string[], unit: string) {
  let best: Fact[] = [];
  let bestEnd = '';
  for (const name of names) {
    const rows = facts.facts['us-gaap']?.[name]?.units[unit];
    if (!rows?.length) continue;
    const byPeriod = new Map<string, Fact>();
    for (const r of rows) {
      if (!FORMS.has(r.form)) continue;
      const key = `${r.start ?? ''}|${r.end}`;
      const prev = byPeriod.get(key);
      if (!prev || r.filed > prev.filed) byPeriod.set(key, r);
    }
    const values = [...byPeriod.values()];
    const end = values.reduce((m, r) => (r.end > m ? r.end : m), '');
    if (end > bestEnd) {
      best = values;
      bestEnd = end;
    }
  }
  return best;
}

/**
 * Quarterly values for a flow (revenue, income, EPS). Filings report Q1-Q3 directly; Q4 only shows
 * up inside the annual figure, so it is the year minus the three quarters inside it.
 */
function quarterly(rows: Fact[]) {
  const quarters = new Map<string, number>();
  for (const r of rows) if (days(r) >= 80 && days(r) <= 100) quarters.set(r.end, r.val);
  for (const year of rows.filter((r) => days(r) >= 350 && days(r) <= 380)) {
    if (quarters.has(year.end)) continue;
    const inside = rows.filter(
      (q) => days(q) >= 80 && days(q) <= 100 && q.start! >= year.start! && q.end < year.end,
    );
    const ends = new Set(inside.map((q) => q.end));
    if (ends.size === 3) {
      const sum = [...ends].reduce((s, e) => s + (quarters.get(e) ?? 0), 0);
      quarters.set(year.end, year.val - sum);
    }
  }
  return quarters;
}

function latestInstant(rows: Fact[]) {
  return rows.filter((r) => !r.start).sort((a, b) => a.end.localeCompare(b.end)).at(-1) ?? null;
}

const pct = (now: number | null | undefined, then: number | null | undefined) =>
  now != null && then != null && then !== 0 ? ((now - then) / Math.abs(then)) * 100 : null;

/**
 * Shares outstanding. The cover-page figure is used when the company reports one total. Companies
 * with several share classes don't, so the balance-sheet total is next, and the
 * latest quarter's weighted-average count (which covers every class) after that. If the balance-sheet
 * figure is far below the weighted count it is probably one class only, so the weighted one wins.
 */
function sharesOutstanding(facts: Facts): { val: number; end: string } | null {
  const latest = (rows: Fact[]) => [...rows].sort((a, b) => a.end.localeCompare(b.end)).at(-1);
  const cover = latest(facts.facts.dei?.EntityCommonStockSharesOutstanding?.units.shares ?? []);
  if (cover) return cover;

  const gaap = facts.facts['us-gaap'];
  const instant = latest((gaap?.CommonStockSharesOutstanding?.units.shares ?? []).filter((r) => FORMS.has(r.form) && !r.start));
  const weighted = latest(
    (['WeightedAverageNumberOfSharesOutstandingBasic', 'WeightedAverageNumberOfDilutedSharesOutstanding'] as const)
      .flatMap((k) => (gaap?.[k]?.units.shares ?? []).filter((r) => FORMS.has(r.form) && days(r) >= 80 && days(r) <= 100)),
  );
  if (instant && weighted) return instant.val >= weighted.val * 0.7 ? instant : weighted;
  return instant ?? weighted ?? null;
}

/** Income statement, balance sheet and share count from the company's SEC filings. Cached 12 hours. */
export async function fundamentalsByCik(cik: string): Promise<Fundamentals | null> {
  const padded = cik.replace(/\D/g, '').padStart(10, '0');
  if (padded.length !== 10) return null;
  return cached(`sec:${padded}`, 12 * 60 * 60_000, async () => {
    const facts = await getJson<Facts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${padded}.json`);

    const revenue = quarterly(
      series(facts, ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'SalesRevenueNet'], 'USD'),
    );
    const netIncome = quarterly(series(facts, ['NetIncomeLoss', 'ProfitLoss'], 'USD'));
    const eps = quarterly(series(facts, ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted', 'EarningsPerShareBasic'], 'USD/shares'));
    const gross = quarterly(series(facts, ['GrossProfit'], 'USD'));
    const operating = quarterly(series(facts, ['OperatingIncomeLoss'], 'USD'));
    const rnd = quarterly(series(facts, ['ResearchAndDevelopmentExpense'], 'USD'));
    const dps = quarterly(series(facts, ['CommonStockDividendsPerShareDeclared', 'CommonStockDividendsPerShareCashPaid'], 'USD/shares'));

    const ends = [...new Set([...revenue.keys(), ...netIncome.keys()])].sort();
    const last8 = ends.slice(-8);
    const last4 = ends.slice(-4);
    const ttmOf = (m: Map<string, number>) =>
      last4.length === 4 && last4.every((e) => m.has(e)) ? last4.reduce((s, e) => s + m.get(e)!, 0) : null;

    const latest = ends.at(-1);
    const yearAgo = latest
      ? ends.filter((e) => Math.abs(Date.parse(latest) - Date.parse(e) - 364 * DAY) < 20 * DAY).at(-1)
      : undefined;

    const assets = latestInstant(series(facts, ['Assets'], 'USD'));
    const liabilities = latestInstant(series(facts, ['Liabilities'], 'USD'));
    const cash = latestInstant(series(facts, ['CashAndCashEquivalentsAtCarryingValue'], 'USD'));
    const equity = latestInstant(series(facts, ['StockholdersEquity'], 'USD'));
    const asOf = [assets, liabilities, cash, equity].filter(Boolean).map((f) => f!.end).sort().at(-1);
    const at = (f: Fact | null) => (f && f.end === asOf ? f.val : null);

    const shares = sharesOutstanding(facts);

    return {
      quarters: last8.map((end) => ({
        end,
        revenue: revenue.get(end) ?? null,
        netIncome: netIncome.get(end) ?? null,
        eps: eps.get(end) ?? null,
      })),
      ttm: {
        revenue: ttmOf(revenue),
        netIncome: ttmOf(netIncome),
        eps: ttmOf(eps),
        grossProfit: ttmOf(gross),
        operatingIncome: ttmOf(operating),
        researchAndDevelopment: ttmOf(rnd),
        dividendsPerShare: ttmOf(dps),
      },
      growth: {
        revenue: latest && yearAgo ? pct(revenue.get(latest), revenue.get(yearAgo)) : null,
        netIncome: latest && yearAgo ? pct(netIncome.get(latest), netIncome.get(yearAgo)) : null,
      },
      balance: asOf
        ? { asOf, assets: at(assets), liabilities: at(liabilities), cash: at(cash), equity: at(equity) }
        : null,
      sharesOutstanding: shares ? { value: shares.val, asOf: shares.end } : null,
      source: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${padded}`,
    };
  });
}
