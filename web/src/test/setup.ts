import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { clearTokens } from '../api/client';
import { server } from './server';

// Node 26 exposes an unusable experimental `localStorage` global that shadows jsdom's,
// so provide a small deterministic in-memory Storage for tests.
class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
}

Object.defineProperty(globalThis, 'localStorage', {
  value: new MemoryStorage(),
  configurable: true,
  writable: true,
});

const nativeFetch = globalThis.fetch.bind(globalThis);

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
  const mswFetch = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const resolved =
      typeof input === 'string' && input.startsWith('/') ? `http://localhost${input}` : input;
    return mswFetch(resolved, init);
  }) as typeof fetch;
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
  clearTokens();
  localStorage.clear();
  sessionStorage.clear();
});

afterAll(() => {
  globalThis.fetch = nativeFetch;
  server.close();
});
