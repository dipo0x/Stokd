import { and, eq, isNull, lte } from 'drizzle-orm';
import type { Logger } from 'pino';

import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { notifyUsers } from '../push/expo.js';

const { boostGrants, users } = schema;

/** Pushes "your boost unlocked" for grants whose seven day vest has passed. */
export async function notifyBoostUnlocks(log: Logger) {
  const due = await db
    .select({ grant: boostGrants, userId: users.id })
    .from(boostGrants)
    .leftJoin(users, eq(users.address, boostGrants.member))
    .where(
      and(
        eq(boostGrants.chainId, env.SQUAD_CHAIN_ID),
        eq(boostGrants.status, 'locked'),
        lte(boostGrants.vestsAt, new Date()),
        isNull(boostGrants.unlockNotifiedAt),
      ),
    )
    .limit(500);

  for (const { grant, userId } of due) {
    try {
      if (userId) {
        await notifyUsers(`boost:${grant.poolId}:${grant.squadId}:unlocked`, [userId], {
          title: 'Your boost unlocked',
          body: 'Your bonus stock has vested. Tap to send it to your wallet.',
          data: { poolId: grant.poolId, squadId: grant.squadId },
        });
      }
      await db
        .update(boostGrants)
        .set({ unlockNotifiedAt: new Date() })
        .where(
          and(
            eq(boostGrants.chainId, grant.chainId),
            eq(boostGrants.poolId, grant.poolId),
            eq(boostGrants.squadId, grant.squadId),
            eq(boostGrants.member, grant.member),
          ),
        );
    } catch (err) {
      log.warn({ err, grant: grant.poolId }, 'boost unlock push failed');
    }
  }
}
