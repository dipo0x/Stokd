import type { Key } from '@/lib/i18n';

/** A suggested question: answered on the spot (how Stokd works) or sent to Ask Stokd (build a mix). */
export type Suggestion = { kind: 'answer'; q: Key; a: Key } | { kind: 'ask'; prompt: Key };

const qa = (page: string, n: number): Suggestion => ({ kind: 'answer', q: `help.${page}.${n}.q` as Key, a: `help.${page}.${n}.a` as Key });
const mix = (page: string, n: number): Suggestion => ({ kind: 'ask', prompt: `help.${page}.ask.${n}` as Key });

/** The questions people are likely to have on the page they're looking at. */
export function suggestionsFor(path: string): { page: string; items: Suggestion[] } {
  if (/^\/stocks\/[^/]+/.test(path)) return { page: 'stock', items: [qa('stock', 1), qa('stock', 2), mix('stock', 1), mix('stock', 2)] };
  if (path.startsWith('/stocks')) return { page: 'stocks', items: [qa('stocks', 1), qa('stocks', 2), mix('stocks', 1), qa('stocks', 3), mix('stocks', 2)] };
  if (path.startsWith('/squads')) return { page: 'squads', items: [qa('squads', 1), qa('squads', 2), qa('squads', 4), qa('squads', 3)] };
  if (path.startsWith('/portfolio')) return { page: 'portfolio', items: [qa('portfolio', 1), qa('portfolio', 2), mix('portfolio', 1)] };
  if (path.startsWith('/agents')) return { page: 'agents', items: [qa('agents', 1), qa('agents', 2), qa('agents', 3)] };
  if (path.startsWith('/sponsor')) return { page: 'sponsor', items: [qa('sponsor', 1), qa('sponsor', 2)] };
  return { page: 'home', items: [qa('home', 1), qa('home', 2), mix('home', 1), mix('home', 2), qa('home', 3)] };
}
