/**
 * URL guards for anything that came from the server or the address bar before it becomes an href, an
 * img src or a navigation. React escapes text, but not the scheme of a URL: `javascript:` in an href runs.
 */

/** An absolute http(s) URL as a string, or undefined for anything else (javascript:, data:, relative, garbage). */
export function safeHref(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Schemes a browser would run or render as a document from our origin. Never navigate to these. */
const DANGEROUS = new Set(['javascript:', 'data:', 'vbscript:', 'blob:', 'file:', 'about:']);

/**
 * Where an OAuth flow may send the browser: only to `target` when it is the client's registered redirect URI
 * (same scheme, host and path as `registered`; the query may differ, for code and state). Native apps
 * register custom schemes (cursor://, vscode://) or loopback http, so the scheme itself is not limited to
 * http(s), only kept away from the ones that execute. Returns null when the target is not allowed.
 */
export function oauthRedirect(target: string, registered: string): string | null {
  try {
    const t = new URL(target);
    const r = new URL(registered);
    if (DANGEROUS.has(t.protocol) || DANGEROUS.has(r.protocol)) return null;
    if (t.protocol !== r.protocol || t.host !== r.host || t.pathname !== r.pathname) return null;
    return t.toString();
  } catch {
    return null;
  }
}
