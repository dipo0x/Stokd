import { cached, getJson } from './fetch.js';

export type Company = {
  name: string;
  summary: string | null;
  ceo: string | null;
  founded: string | null;
  headquarters: string | null;
  employees: number | null;
  website: string | null;
  industry: string | null;
  /** SEC Central Index Key, for the financials. */
  cik: string | null;
  wikipediaUrl: string | null;
};

type Binding = Record<string, { value: string } | undefined>;

/**
 * Company profile for the stock's ISIN: facts from Wikidata (matched on the ISIN Coinbase gives),
 * the summary from the company's English Wikipedia article. Cached for a day.
 */
export async function companyByIsin(isin: string): Promise<Company | null> {
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin)) return null;
  return cached(`company:${isin}`, 24 * 60 * 60_000, async () => {
    const query = `SELECT ?itemLabel ?cik ?ceoLabel ?founded ?hqLabel ?employees ?empDate ?website ?industryLabel ?article WHERE {
      ?item wdt:P946 "${isin}".
      OPTIONAL { ?item wdt:P5531 ?cik }
      OPTIONAL { ?item p:P169 ?ceoSt. ?ceoSt ps:P169 ?ceo. FILTER NOT EXISTS { ?ceoSt pq:P582 ?ceoEnd } }
      OPTIONAL { ?item wdt:P571 ?founded }
      OPTIONAL { ?item wdt:P159 ?hq }
      OPTIONAL { ?item p:P1128 ?empSt. ?empSt ps:P1128 ?employees. OPTIONAL { ?empSt pq:P585 ?empDate } }
      OPTIONAL { ?item wdt:P856 ?website }
      OPTIONAL { ?item wdt:P452 ?industry }
      OPTIONAL { ?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/> }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    } LIMIT 200`;
    const url = `https://query.wikidata.org/sparql?query=${encodeURIComponent(query)}`;
    const { results } = await getJson<{ results: { bindings: Binding[] } }>(url, 'application/sparql-results+json');
    const rows = results.bindings;
    if (rows.length === 0) return null;
    // OPTIONALs multiply rows; take the first value seen for each field.
    const first = (k: string) => rows.find((r) => r[k]?.value)?.[k]?.value ?? null;
    // Headcount is recorded per year; use the most recent one.
    const latestEmployees = rows
      .filter((r) => r.employees?.value)
      .sort((a, b) => (b.empDate?.value ?? '').localeCompare(a.empDate?.value ?? ''))[0]?.employees?.value;

    const article = first('article');
    let summary: string | null = null;
    if (article) {
      const title = decodeURIComponent(article.split('/wiki/')[1] ?? '');
      const page = await getJson<{ extract?: string }>(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
      ).catch(() => null);
      summary = page?.extract ?? null;
    }

    return {
      name: first('itemLabel') ?? isin,
      summary,
      ceo: first('ceoLabel'),
      founded: first('founded')?.slice(0, 10) ?? null,
      headquarters: first('hqLabel'),
      employees: latestEmployees ? Number(latestEmployees) : null,
      website: first('website'),
      industry: first('industryLabel'),
      cik: first('cik'),
      wikipediaUrl: article,
    };
  });
}
