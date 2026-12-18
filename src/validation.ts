import { FieldError, notFound, unprocessable } from './errors.js';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseUuidParam(raw: unknown): string {
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) throw notFound();
  return raw.toLowerCase();
}

export function requireObjectBody(body: unknown): Record<string, unknown> {
  if (body === undefined || body === null) return {};
  if (!isRecord(body)) throw unprocessable([{ path: 'body', message: 'must be a JSON object' }]);
  return body;
}

export interface StringOptions {
  required?: boolean;
  min?: number;
  max?: number;
  email?: boolean;
  url?: boolean;
  pattern?: RegExp;
  patternMessage?: string;
  trim?: boolean;
}

export class Fields {
  readonly errors: FieldError[] = [];
  constructor(private readonly src: Record<string, unknown>) {}

  has(key: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.src, key) && this.src[key] !== undefined;
  }

  isNull(key: string): boolean {
    return this.has(key) && this.src[key] === null;
  }

  fail(path: string, message: string): void {
    this.errors.push({ path, message });
  }

  raw(key: string): unknown {
    return this.src[key];
  }

  throwIfErrors(): void {
    if (this.errors.length > 0) throw unprocessable(this.errors);
  }

  string(key: string, opts: StringOptions = {}): string | undefined {
    const value = this.src[key];
    if (value === undefined || value === null) {
      if (opts.required) this.fail(key, 'is required');
      return undefined;
    }
    if (typeof value !== 'string') {
      this.fail(key, 'must be a string');
      return undefined;
    }
    const v = opts.trim === false ? value : value.trim();
    if (v.length === 0) {
      this.fail(key, opts.required ? 'is required' : 'must not be empty');
      return undefined;
    }
    const min = opts.min ?? 1;
    const max = opts.max ?? Number.POSITIVE_INFINITY;
    if (v.length < min) this.fail(key, `must be at least ${min} characters`);
    if (v.length > max) this.fail(key, `must be at most ${max} characters`);
    if (opts.email) {
      if (v.length > 254 || !EMAIL_RE.test(v)) this.fail(key, 'must be a valid email address');
    }
    if (opts.url) {
      if (v.length > 2048) {
        this.fail(key, 'must be at most 2048 characters');
      } else {
        try {
          const parsed = new URL(v);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            this.fail(key, 'must be a valid http(s) URL');
          }
        } catch {
          this.fail(key, 'must be a valid http(s) URL');
        }
      }
    }
    if (opts.pattern && !opts.pattern.test(v)) {
      this.fail(key, opts.patternMessage ?? 'has an invalid format');
    }
    return v;
  }

  enumValue<T extends string>(key: string, allowed: readonly T[], opts: { required?: boolean } = {}): T | undefined {
    const value = this.src[key];
    if (value === undefined || value === null) {
      if (opts.required) this.fail(key, 'is required');
      return undefined;
    }
    if (typeof value !== 'string' || !allowed.includes(value as T)) {
      this.fail(key, `must be one of: ${allowed.join(', ')}`);
      return undefined;
    }
    return value as T;
  }

  number(key: string, opts: { required?: boolean; min?: number; max?: number } = {}): number | undefined {
    const value = this.src[key];
    if (value === undefined || value === null) {
      if (opts.required) this.fail(key, 'is required');
      return undefined;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      this.fail(key, 'must be a number');
      return undefined;
    }
    if (opts.min !== undefined && value < opts.min) this.fail(key, `must be at least ${opts.min}`);
    if (opts.max !== undefined && value > opts.max) this.fail(key, `must be at most ${opts.max}`);
    return value;
  }

  boolean(key: string, opts: { required?: boolean } = {}): boolean | undefined {
    const value = this.src[key];
    if (value === undefined || value === null) {
      if (opts.required) this.fail(key, 'is required');
      return undefined;
    }
    if (typeof value !== 'boolean') {
      this.fail(key, 'must be a boolean');
      return undefined;
    }
    return value;
  }

  stringArray(
    key: string,
    opts: { maxItems?: number; itemMaxLength?: number; lowercase?: boolean; dedupeCaseInsensitive?: boolean } = {},
  ): string[] | undefined {
    const value = this.src[key];
    if (value === undefined || value === null) return undefined;
    if (!Array.isArray(value)) {
      this.fail(key, 'must be an array of strings');
      return undefined;
    }
    const maxItems = opts.maxItems ?? 20;
    const itemMaxLength = opts.itemMaxLength ?? 40;
    const lowercase = opts.lowercase ?? true;
    const dedupeCaseInsensitive = opts.dedupeCaseInsensitive ?? false;
    if (value.length > maxItems) this.fail(key, `must contain at most ${maxItems} items`);
    const cleaned: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < value.length; i++) {
      const item = value[i];
      if (typeof item !== 'string') {
        this.fail(`${key}[${i}]`, 'must be a string');
        continue;
      }
      const trimmed = lowercase ? item.trim().toLowerCase() : item.trim();
      if (trimmed.length === 0) {
        this.fail(`${key}[${i}]`, 'must not be empty');
        continue;
      }
      if (trimmed.length > itemMaxLength) {
        this.fail(`${key}[${i}]`, `must be at most ${itemMaxLength} characters`);
        continue;
      }
      const dedupeKey = dedupeCaseInsensitive ? trimmed.toLowerCase() : trimmed;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      cleaned.push(trimmed);
    }
    return cleaned;
  }

  object(key: string): Record<string, unknown> | undefined {
    const value = this.src[key];
    if (value === undefined) return undefined;
    if (!isRecord(value)) {
      this.fail(key, 'must be an object');
      return undefined;
    }
    return value;
  }

  dateTime(key: string, opts: { required?: boolean } = {}): Date | undefined {
    const value = this.src[key];
    if (value === undefined || value === null) {
      if (opts.required) this.fail(key, 'is required');
      return undefined;
    }
    if (typeof value !== 'string') {
      this.fail(key, 'must be an ISO 8601 date-time string');
      return undefined;
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime()) || !/^\d{4}-\d{2}-\d{2}T/.test(value)) {
      this.fail(key, 'must be an ISO 8601 date-time string');
      return undefined;
    }
    return parsed;
  }
}

export const UUID_PATTERN = UUID_RE;
