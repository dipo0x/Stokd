/**
 * The visitor's country from their connection, only as a starting guess for the country picker (the person still
 * chooses and confirms it). On Vercel the edge already knows it (`x-vercel-ip-country`). Anywhere else, such as
 * `next dev` on a laptop, it asks api.country.is, the same lookup the app uses; run locally the request leaves from
 * the developer's own connection, so it answers with their country. `{ country: null }` when neither knows.
 */
const CODE = /^[A-Z]{2}$/;

async function lookup(request: Request): Promise<string | null> {
  const edge = request.headers.get('x-vercel-ip-country');
  if (edge && CODE.test(edge)) return edge;
  // Behind a proxy, the first address in x-forwarded-for is the visitor; with none, the lookup uses this server's own address.
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const isLoopback = !ip || ip === '::1' || ip.startsWith('127.') || ip.startsWith('::ffff:127.');
  try {
    const res = await fetch(`https://api.country.is/${isLoopback ? '' : encodeURIComponent(ip)}`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { country?: string };
    return body.country && CODE.test(body.country) ? body.country : null;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  return Response.json({ country: await lookup(request) }, { headers: { 'Cache-Control': 'private, no-store' } });
}
