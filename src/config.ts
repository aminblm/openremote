import { fileURLToPath } from 'node:url';

export interface RateLimitConfig {
  enabled: boolean;
  publicPerMinute: number;
  authPerMinute: number;
  writePerMinute: number;
}

export interface Config {
  port: number;
  host: string;
  databaseUrl: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  verifyTokenTtlSeconds: number;
  resetTokenTtlSeconds: number;
  defaultJobTtlDays: number;
  docsEnabled: boolean;
  adminEmail?: string;
  mailFrom: string;
  rateLimits: RateLimitConfig;
  trustProxy: boolean;
  openapiPath: string;
}

function intEnv(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`Invalid integer for ${key}: ${raw}`);
  return Math.floor(parsed);
}

function boolEnv(env: NodeJS.ProcessEnv, key: string, fallback: boolean): boolean {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: intEnv(env, 'PORT', 3000),
    host: env.HOST ?? '0.0.0.0',
    databaseUrl: env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/open_remote',
    accessTokenTtlSeconds: intEnv(env, 'ACCESS_TOKEN_TTL_SECONDS', 900),
    refreshTokenTtlSeconds: intEnv(env, 'REFRESH_TOKEN_TTL_SECONDS', 60 * 60 * 24 * 30),
    verifyTokenTtlSeconds: intEnv(env, 'VERIFY_TOKEN_TTL_SECONDS', 60 * 60 * 24),
    resetTokenTtlSeconds: intEnv(env, 'RESET_TOKEN_TTL_SECONDS', 60 * 60),
    defaultJobTtlDays: intEnv(env, 'DEFAULT_JOB_TTL_DAYS', 30),
    docsEnabled: boolEnv(env, 'DOCS_ENABLED', true),
    adminEmail: env.ADMIN_EMAIL && env.ADMIN_EMAIL.trim() !== '' ? env.ADMIN_EMAIL.trim().toLowerCase() : undefined,
    mailFrom: env.MAIL_FROM ?? 'open-remote@localhost',
    rateLimits: {
      enabled: boolEnv(env, 'RATE_LIMIT_ENABLED', true),
      publicPerMinute: intEnv(env, 'RATE_LIMIT_PUBLIC_PER_MINUTE', 120),
      authPerMinute: intEnv(env, 'RATE_LIMIT_AUTH_PER_MINUTE', 20),
      writePerMinute: intEnv(env, 'RATE_LIMIT_WRITE_PER_MINUTE', 60),
    },
    trustProxy: boolEnv(env, 'TRUST_PROXY', false),
    openapiPath: fileURLToPath(new URL('../openapi.yaml', import.meta.url)),
  };
}
