import { cached, getText } from './fetch.js';

export type NewsItem = { title: string; source: string | null; url: string; publishedAt: string };

// &amp; last: decoded first, "&amp;lt;" (a literal "&lt;" in the feed) would turn into "<".
const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]!) : null;
};

/** Latest headlines about the company from Google News search, newest first. Cached 15 minutes. */
export async function newsFor(company: string, limit = 12): Promise<NewsItem[] | null> {
  const q = `"${company}" stock`;
  return cached(`news:${company}`, 15 * 60_000, async () => {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
    const xml = await getText(url, 'application/rss+xml');
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]!);
    return items
      .map((it) => {
        const raw = tag(it, 'title') ?? '';
        const source = tag(it, 'source');
        // Google appends " - Source" to each title; the source is shown on its own.
        const title = source && raw.endsWith(` - ${source}`) ? raw.slice(0, -(source.length + 3)) : raw;
        const date = tag(it, 'pubDate');
        return { title, source, url: tag(it, 'link') ?? '', publishedAt: date ? new Date(date).toISOString() : '' };
      })
      .filter((n) => n.title && n.url && n.publishedAt)
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
      .slice(0, limit);
  });
}
