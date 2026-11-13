import type { FastifyReply, FastifyRequest } from 'fastify';
import { jwtVerify, SignJWT } from 'jose';
import type { Address } from 'viem';

import { env } from '../env.js';

const secret = new TextEncoder().encode(env.JWT_SECRET);
const ISSUER = 'stokd';
const TTL = '30d';

export async function issueSession(address: Address): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(address.toLowerCase())
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(TTL)
    .sign(secret);
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Lowercased wallet address of the signed-in user. Set by `requireAuth`. */
    address: Address;
  }
}

/** preHandler: reject the request unless it carries a valid Bearer session. */
export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return reply.code(401).send({ error: 'unauthorized', message: 'Missing bearer token' });
  }
  try {
    const { payload } = await jwtVerify(header.slice(7), secret, { issuer: ISSUER, algorithms: ['HS256'] });
    req.address = payload.sub as Address;
  } catch {
    return reply.code(401).send({ error: 'unauthorized', message: 'Invalid or expired token' });
  }
}
