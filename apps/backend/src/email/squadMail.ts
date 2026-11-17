import { and, eq } from 'drizzle-orm';

import { db, schema } from '../db/client.js';
import { emailUsers } from './send.js';
import { squadFilled, squadOneLeft, squadRefunded } from './templates.js';

export type SquadMailKind = 'one-left' | 'filled' | 'refunded';

/** Emails everyone in a squad about what happened to it. Keyed so a re-indexed event never sends twice. */
export async function emailSquad(kind: SquadMailKind, chainId: number, squadId: string, userIds: string[]) {
  const squad = await db.query.squads.findFirst({ where: and(eq(schema.squads.chainId, chainId), eq(schema.squads.squadId, squadId)) });
  if (!squad) return;
  const stock = await db.query.stocks.findFirst({ where: and(eq(schema.stocks.chainId, chainId), eq(schema.stocks.address, squad.stock)) });
  const symbol = (stock?.symbol ?? 'Stock').replace(/c$/, '');
  const key = `squad:${chainId}:${squadId}:${kind}`;
  await emailUsers(key, userIds, (ctx) => {
    if (kind === 'one-left') return squadOneLeft(ctx, { squadId, symbol, seatPrice: squad.seatPrice });
    if (kind === 'filled') return squadFilled(ctx, { squadId, symbol, seats: squad.seats, spent: squad.usdcIn ?? '0', txHash: squad.filledTx });
    return squadRefunded(ctx, { squadId, symbol, seatPrice: squad.seatPrice });
  });
}
