import type { Config } from './config.js';
import type { Pool, PoolClient } from './db.js';
import { generateToken, hashToken } from './security.js';

export type Queryable = Pool | PoolClient;

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  access_expires_at: string;
  refresh_expires_at: string;
  token_type: 'Bearer';
}

export async function createSession(
  db: Queryable,
  userId: string,
  config: Config,
  now: Date,
): Promise<{ tokens: TokenPair; sessionId: string }> {
  const accessToken = generateToken('ora_');
  const refreshToken = generateToken('orr_');
  const accessExpires = new Date(now.getTime() + config.accessTokenTtlSeconds * 1000);
  const refreshExpires = new Date(now.getTime() + config.refreshTokenTtlSeconds * 1000);
  const result = await db.query(
    `INSERT INTO sessions (user_id, access_token_hash, access_expires_at, refresh_token_hash, refresh_expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [userId, hashToken(accessToken), accessExpires, hashToken(refreshToken), refreshExpires, now],
  );
  return {
    sessionId: result.rows[0].id as string,
    tokens: {
      access_token: accessToken,
      refresh_token: refreshToken,
      access_expires_at: accessExpires.toISOString(),
      refresh_expires_at: refreshExpires.toISOString(),
      token_type: 'Bearer',
    },
  };
}

export async function createEmailToken(
  db: Queryable,
  userId: string,
  purpose: 'verify' | 'reset',
  ttlSeconds: number,
  now: Date,
): Promise<string> {
  const raw = generateToken(purpose === 'verify' ? 'orv_' : 'orp_');
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
  await db.query(
    `INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, purpose, hashToken(raw), expiresAt, now],
  );
  return raw;
}
