/**
 * Stokd for agents: an MCP server (Streamable HTTP, stateless) that AI apps such as Claude, Cursor or
 * Codex connect to with one URL. Read-only for now: stocks, prices, squads, portfolios and the person's own account.
 * Every tool answers by calling Stokd's own routes in-process, so the agent sees exactly what the app does.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { db, schema } from '../db/client.js';
import { squadCode } from '../squadCode.js';
import { type AgentAuth, challenge, readAgent } from './agents.js';

type Stock = {
  address: string;
  symbol: string;
  name: string;
  price: { value: string; change24hPct: number | null; spark?: number[] } | null;
  openSquads: number;
  filledSquads: number;
  holders: number;
  market: { liquidityUsd: number } | null;
  chain?: 'base' | 'solana';
};

const ticker = (symbol: string) => symbol.replace(/c$/, '');
const usd = (units: string | number | bigint) => Number(units) / 1e6;
const pct = (n: number | null | undefined) => (n == null ? null : Math.round(n * 100) / 100);

/** Tool results go back to the model as JSON text. */
const answer = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 1) }] });
const problem = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });

const INSTRUCTIONS = `Stokd lets friends buy tokenized US stocks together on Base. A "squad" is a group buy: a stock, a number of seats and a seat price in USDC. When every seat is taken before the deadline, Stokd buys the stock once with everyone's USDC and sends each member their share; if it doesn't fill, everyone is refunded.
Tokenized stocks track the company's price but give no ownership or voting rights. Never present anything as investment advice; describe facts and let the person decide.
Prices are in US dollars. Tickers are shown without Stokd's on-chain "c" suffix (NVDA, not NVDAc).`;

function build(app: FastifyInstance, agent: AgentAuth) {
  const call = async <T>(url: string): Promise<T> => {
    const res = await app.inject({ method: 'GET', url });
    if (res.statusCode >= 400) {
      const body = res.json() as { message?: string };
      throw new Error(body.message ?? `Stokd answered ${res.statusCode}`);
    }
    return res.json() as T;
  };
  const stocks = async () => (await call<{ stocks: Stock[] }>('/v1/stocks')).stocks;
  const find = async (query: string) => {
    const q = query.trim().toLowerCase().replace(/^\$/, '');
    const all = await stocks();
    return (
      all.find((s) => s.address.toLowerCase() === q) ??
      all.find((s) => ticker(s.symbol).toLowerCase() === q || s.symbol.toLowerCase() === q) ??
      all.find((s) => s.name.toLowerCase().includes(q))
    );
  };
  const brief = (s: Stock) => ({
    ticker: ticker(s.symbol),
    name: s.name,
    address: s.address,
    price: s.price ? Number(s.price.value) : null,
    change24hPct: pct(s.price?.change24hPct),
    openSquads: s.openSquads,
    // Agents buy on Base only; stocks bought on Solana are in the Stokd app.
    buyableOnBase: !!s.market,
    chain: s.chain ?? 'base',
  });

  const server = new McpServer({ name: 'stokd', version: '0.1.0' }, { instructions: INSTRUCTIONS });

  server.registerTool(
    'list_stocks',
    {
      title: 'List stocks',
      description: 'Tokenized US stocks you can buy on Stokd, with live price and 24h move. Filter by text, or sort by the biggest movers.',
      inputSchema: {
        search: z.string().max(40).optional().describe('Ticker or part of the company name, e.g. "NVDA" or "Tesla".'),
        sort: z.enum(['movers', 'gainers', 'losers', 'ticker', 'squads']).default('movers'),
        limit: z.number().int().min(1).max(50).default(15),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ search, sort, limit }) => {
      let list = (await stocks()).filter((s) => s.price);
      if (search) {
        const q = search.toLowerCase();
        list = list.filter((s) => ticker(s.symbol).toLowerCase().includes(q) || s.name.toLowerCase().includes(q));
      }
      const move = (s: Stock) => s.price?.change24hPct ?? 0;
      const order: Record<typeof sort, (a: Stock, b: Stock) => number> = {
        movers: (a, b) => Math.abs(move(b)) - Math.abs(move(a)),
        gainers: (a, b) => move(b) - move(a),
        losers: (a, b) => move(a) - move(b),
        ticker: (a, b) => a.symbol.localeCompare(b.symbol),
        squads: (a, b) => b.openSquads - a.openSquads,
      };
      // Buyable stocks (a market on Base) always rank above watch-only ones.
      const buyable = (s: Stock) => (s.market ? 0 : 1);
      return answer({ count: list.length, stocks: list.sort((a, b) => buyable(a) - buyable(b) || order[sort](a, b)).slice(0, limit).map(brief) });
    },
  );

  server.registerTool(
    'get_stock',
    {
      title: 'Stock details',
      description: 'One stock: price, 24h move, recent price trend, and how many squads are open or filled for it.',
      inputSchema: { stock: z.string().min(1).max(60).describe('Ticker, company name or token address.') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ stock }) => {
      const s = await find(stock);
      if (!s) return problem(`No stock on Stokd matches "${stock}". Try list_stocks with a search.`);
      const spark = s.price?.spark ?? [];
      return answer({
        ...brief(s),
        recentTrend: spark.length > 1 ? { from: spark[0], to: spark[spark.length - 1], points: spark.length } : null,
        filledSquads: s.filledSquads,
        holdersOnStokd: s.holders,
        link: `https://www.stokdapp.xyz/stocks/${s.address}`,
      });
    },
  );

  server.registerTool(
    'list_squads',
    {
      title: 'List squads',
      description: 'Squads (group buys) that are open to join, newest first. Optionally only for one stock.',
      inputSchema: {
        stock: z.string().max(60).optional().describe('Ticker, name or address to filter by.'),
        status: z.enum(['open', 'filled', 'refunded']).default('open'),
        limit: z.number().int().min(1).max(30).default(10),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ stock, status, limit }) => {
      let filter = '';
      if (stock) {
        const s = await find(stock);
        if (!s) return problem(`No stock on Stokd matches "${stock}".`);
        filter = `&stock=${s.address}`;
      }
      const { squads } = await call<{ squads: SquadOut[] }>(`/v1/squads?status=${status}&limit=${limit}${filter}`);
      return answer({ count: squads.length, squads: squads.map(squadBrief) });
    },
  );

  server.registerTool(
    'get_squad',
    {
      title: 'Squad details',
      description: 'One squad: the stock, seats taken and left, seat price, deadline and who has joined.',
      inputSchema: { id: z.string().regex(/^[0-9a-zA-Z]{1,78}$/).describe('Squad id or code, e.g. "12" or "7qk43gvg".') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      const res = await call<{ squad: SquadOut; members: { handle: string | null; address: string }[] }>(`/v1/squads/${id}`).catch(() => null);
      if (!res) return problem(`There is no squad ${id}.`);
      const s = res.squad;
      return answer({
        ...squadBrief(s),
        members: res.members.map((m) => (m.handle ? `@${m.handle}` : `${m.address.slice(0, 6)}…${m.address.slice(-4)}`)),
        link: `https://www.stokdapp.xyz/squads/${squadCode(s.id)}`,
      });
    },
  );

  server.registerTool(
    'get_portfolio',
    {
      title: 'Portfolio',
      description: "Someone's public Stokd portfolio by @handle: stocks held through filled squads, what they put in, current value and profit or loss.",
      inputSchema: { handle: z.string().min(1).max(20).describe('Stokd handle, with or without @.') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ handle }) => {
      const h = handle.trim().replace(/^@/, '').toLowerCase();
      const p = await call<PortfolioOut>(`/v1/users/${encodeURIComponent(h)}/portfolio`).catch(() => null);
      if (!p) return problem(`No Stokd user is called @${h}.`);
      return answer({
        handle: `@${p.user.handle}`,
        invested: usd(p.invested),
        value: p.performance ? usd(p.performance.value) : null,
        profitLoss: p.performance ? usd(p.performance.pnl) : null,
        profitLossPct: pct(p.performance?.pnlPct),
        todayPct: pct(p.performance?.dayChangePct),
        squadsFilling: p.openSeats,
        holdings: p.holdings.map((x) => ({ ticker: x.symbol ? ticker(x.symbol) : null, name: x.name, invested: usd(x.invested), squads: x.squads })),
      });
    },
  );

  server.registerTool(
    'market_overview',
    {
      title: 'Market overview',
      description: "Today on Stokd: biggest gainers and losers, the stocks with the most open squads, and squads closest to filling.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      // Only stocks you can actually buy on Base make the day's lists.
      const list = (await stocks()).filter((s) => s.price && s.market);
      const move = (s: Stock) => s.price?.change24hPct ?? 0;
      const { squads } = await call<{ squads: SquadOut[] }>('/v1/squads?status=open&limit=50');
      return answer({
        gainers: [...list].sort((a, b) => move(b) - move(a)).slice(0, 5).map(brief),
        losers: [...list].sort((a, b) => move(a) - move(b)).slice(0, 5).map(brief),
        mostSquads: [...list].filter((s) => s.openSquads > 0).sort((a, b) => b.openSquads - a.openSquads).slice(0, 5).map(brief),
        closestToFull: squads.map(squadBrief).sort((a, b) => a.seatsLeft - b.seatsLeft).slice(0, 5),
      });
    },
  );

  server.registerTool(
    'my_account',
    {
      title: 'My account',
      description: "The signed-in person's Stokd account: handle, the limits they set for agents, and their portfolio.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const [user, limits] = await Promise.all([
        db.query.users.findFirst({ where: eq(schema.users.address, agent.address), columns: { handle: true } }),
        db.query.agentLimits.findFirst({ where: eq(schema.agentLimits.address, agent.address) }),
      ]);
      const portfolio = user?.handle ? await call<PortfolioOut>(`/v1/users/${user.handle}/portfolio`).catch(() => null) : null;
      return answer({
        handle: user?.handle ? `@${user.handle}` : null,
        wallet: agent.address,
        connectedAs: agent.clientName,
        limits: limits
          ? { perBuyUsd: usd(limits.perTrade), perDayUsd: usd(limits.daily) }
          : 'No limits set yet. The person sets them at https://www.stokdapp.xyz/agents before an agent can buy.',
        portfolio: portfolio
          ? {
              invested: usd(portfolio.invested),
              value: portfolio.performance ? usd(portfolio.performance.value) : null,
              profitLoss: portfolio.performance ? usd(portfolio.performance.pnl) : null,
              holdings: portfolio.holdings.map((x) => ({ ticker: x.symbol ? ticker(x.symbol) : null, invested: usd(x.invested), squads: x.squads })),
              squadsFilling: portfolio.openSeats,
            }
          : null,
      });
    },
  );

  return server;
}

type SquadOut = {
  id: string;
  stock: { address: string; symbol: string | null; name: string | null };
  seats: number;
  seatsTaken: number;
  seatsLeft: number;
  seatPrice: string;
  deadline: string;
  status: string;
};

type PortfolioOut = {
  user: { handle: string };
  invested: string;
  openSeats: number;
  holdings: { symbol: string | null; name: string | null; invested: string; squads: number }[];
  performance: { value: string; pnl: string; pnlPct: number | null; dayChangePct: number | null } | null;
};

function squadBrief(s: SquadOut) {
  return {
    id: s.id,
    ticker: s.stock.symbol ? ticker(s.stock.symbol) : null,
    stock: s.stock.name,
    status: s.status,
    seats: s.seats,
    seatsTaken: s.seatsTaken,
    seatsLeft: s.seatsLeft,
    seatPriceUsd: usd(s.seatPrice),
    deadline: s.deadline,
  };
}

export async function mcpRoutes(app: FastifyInstance) {
  // Stateless: a fresh server and transport per request, so any instance can answer any call.
  app.post('/mcp', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    // Every agent acts for one person, so the connector always signs in first (the 401 starts that).
    const agent = await readAgent(req);
    if (!agent) return challenge(reply, req.headers.authorization ? 'invalid_token' : undefined);
    const server = build(app, agent);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    reply.hijack();
    reply.raw.on('close', () => {
      void transport.close();
      void server.close();
    });
    // The reply is hijacked, so Fastify's error handler can't answer for us: never leak or hang.
    try {
      await server.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);
    } catch (err) {
      req.log.error({ err }, 'mcp request failed');
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(500, { 'content-type': 'application/json' });
        reply.raw.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null }));
      } else if (!reply.raw.writableEnded) {
        reply.raw.end();
      }
    }
  });

  // No server-to-client stream and no sessions to end.
  const notAllowed = (_req: unknown, reply: { code: (n: number) => { header: (k: string, v: string) => { send: (b: unknown) => unknown } } }) =>
    reply.code(405).header('allow', 'POST').send({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  app.get('/mcp', notAllowed);
  app.delete('/mcp', notAllowed);
}
