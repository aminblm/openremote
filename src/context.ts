import type { Config } from './config.js';
import type { Clock } from './clock.js';
import type { Pool } from './db.js';
import type { Mailer } from './mailer.js';
import type { Limiters } from './ratelimit.js';

export interface AppContext {
  pool: Pool;
  config: Config;
  mailer: Mailer;
  now: Clock;
  limiters: Limiters;
  openapi: Record<string, unknown>;
  analyticsSecret: string;
  fetchImpl: typeof fetch;
  analyticsLastPurgeAt?: number;
}
