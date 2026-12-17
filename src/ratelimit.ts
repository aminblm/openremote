import type { Config } from './config.js';
import type { Clock } from './clock.js';

const WINDOW_MS = 60_000;

export interface LimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export class FixedWindowLimiter {
  private readonly hits = new Map<string, { windowStart: number; count: number }>();

  constructor(
    private readonly limitPerMinute: number,
    private readonly now: Clock,
  ) {}

  consume(key: string): LimitResult {
    if (this.limitPerMinute <= 0) return { allowed: true, retryAfterSeconds: 0 };
    const nowMs = this.now().getTime();
    const windowStart = Math.floor(nowMs / WINDOW_MS) * WINDOW_MS;
    const existing = this.hits.get(key);
    const entry = existing && existing.windowStart === windowStart ? existing : { windowStart, count: 0 };
    if (entry.count >= this.limitPerMinute) {
      this.hits.set(key, entry);
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((windowStart + WINDOW_MS - nowMs) / 1000)),
      };
    }
    entry.count += 1;
    this.hits.set(key, entry);
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

export interface Limiters {
  enabled: boolean;
  public: FixedWindowLimiter;
  auth: FixedWindowLimiter;
  write: FixedWindowLimiter;
}

export function createLimiters(config: Config, now: Clock): Limiters {
  return {
    enabled: config.rateLimits.enabled,
    public: new FixedWindowLimiter(config.rateLimits.publicPerMinute, now),
    auth: new FixedWindowLimiter(config.rateLimits.authPerMinute, now),
    write: new FixedWindowLimiter(config.rateLimits.writePerMinute, now),
  };
}
