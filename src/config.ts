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
  otpTtlSeconds: number;
  otpResendCooldownSeconds: number;
  resetTokenTtlSeconds: number;
  defaultJobTtlDays: number;
  docsEnabled: boolean;
  adminEmail?: string;
  mailFrom: string;
  rateLimits: RateLimitConfig;
  trustProxy: boolean;
  openapiPath: string;
  appUrl: string;
  webDist: string;
  featuredJobTtlDays: number;
  populateSourceUrls: string[];
  analyticsSecret?: string;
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

const DEFAULT_POPULATE_SOURCE_URL = 'https://remotive.com/api/remote-jobs?category=software-dev';

function populateSourceUrls(env: NodeJS.ProcessEnv): string[] {
  const raw = env.POPULATE_SOURCE_URLS;
  const urls =
    raw === undefined || raw.trim() === ''
      ? [DEFAULT_POPULATE_SOURCE_URL]
      : raw
          .split(',')
          .map((url) => url.trim())
          .filter((url) => url.length > 0);
  if (urls.length === 0) return [DEFAULT_POPULATE_SOURCE_URL];
  for (const url of urls) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error(`Invalid URL for POPULATE_SOURCE_URLS: ${url}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Invalid URL for POPULATE_SOURCE_URLS: ${url}`);
    }
  }
  return urls;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const featuredJobTtlDays = intEnv(env, 'FEATURED_JOB_TTL_DAYS', 7);
  if (featuredJobTtlDays < 1) {
    throw new Error(`Invalid integer for FEATURED_JOB_TTL_DAYS: ${env.FEATURED_JOB_TTL_DAYS}`);
  }
  const rawAppUrl = env.APP_URL && env.APP_URL.trim() !== '' ? env.APP_URL.trim() : 'http://localhost:3000';
  const appUrl = rawAppUrl.replace(/\/+$/, '');
  return {
    port: intEnv(env, 'PORT', 3000),
    host: env.HOST ?? '0.0.0.0',
    databaseUrl: env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/openremote',
    accessTokenTtlSeconds: intEnv(env, 'ACCESS_TOKEN_TTL_SECONDS', 900),
    refreshTokenTtlSeconds: intEnv(env, 'REFRESH_TOKEN_TTL_SECONDS', 60 * 60 * 24 * 30),
    otpTtlSeconds: intEnv(env, 'OTP_TTL_SECONDS', 600),
    otpResendCooldownSeconds: intEnv(env, 'OTP_RESEND_COOLDOWN_SECONDS', 60),
    resetTokenTtlSeconds: intEnv(env, 'RESET_TOKEN_TTL_SECONDS', 60 * 60),
    defaultJobTtlDays: intEnv(env, 'DEFAULT_JOB_TTL_DAYS', 30),
    docsEnabled: boolEnv(env, 'DOCS_ENABLED', true),
    adminEmail: env.ADMIN_EMAIL && env.ADMIN_EMAIL.trim() !== '' ? env.ADMIN_EMAIL.trim().toLowerCase() : undefined,
    mailFrom: env.MAIL_FROM ?? 'openremote@localhost',
    rateLimits: {
      enabled: boolEnv(env, 'RATE_LIMIT_ENABLED', true),
      publicPerMinute: intEnv(env, 'RATE_LIMIT_PUBLIC_PER_MINUTE', 120),
      authPerMinute: intEnv(env, 'RATE_LIMIT_AUTH_PER_MINUTE', 20),
      writePerMinute: intEnv(env, 'RATE_LIMIT_WRITE_PER_MINUTE', 60),
    },
    trustProxy: boolEnv(env, 'TRUST_PROXY', false),
    openapiPath: fileURLToPath(new URL('../openapi.yaml', import.meta.url)),
    appUrl,
    webDist: env.WEB_DIST && env.WEB_DIST.trim() !== '' ? env.WEB_DIST.trim() : fileURLToPath(new URL('../web/dist', import.meta.url)),
    featuredJobTtlDays,
    populateSourceUrls: populateSourceUrls(env),
    analyticsSecret: env.ANALYTICS_SECRET && env.ANALYTICS_SECRET !== '' ? env.ANALYTICS_SECRET : undefined,
  };
}
