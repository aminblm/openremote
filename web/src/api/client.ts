import type { AuthResponse, ProblemPayload } from './types';

const REFRESH_KEY = 'openremote.refresh_token';

let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;
const listeners = new Set<() => void>();

function readRefresh(): string | null {
  try {
    return localStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

function writeRefresh(token: string | null): void {
  try {
    if (token) localStorage.setItem(REFRESH_KEY, token);
    else localStorage.removeItem(REFRESH_KEY);
  } catch {
    // Storage may be unavailable in private modes.
  }
}

export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function hasRefreshToken(): boolean {
  return readRefresh() !== null;
}

export function clearTokens(): void {
  accessToken = null;
  writeRefresh(null);
  notify();
}

export function setTokens(tokens: { access_token: string; refresh_token: string }): void {
  accessToken = tokens.access_token;
  writeRefresh(tokens.refresh_token);
  notify();
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== REFRESH_KEY && event.key !== null) return;
    if (!event.newValue) {
      accessToken = null;
      notify();
      return;
    }
    // Another tab rotated the refresh token: obtain our own access token quietly.
    void refreshAccessToken().catch(() => undefined);
  });
}

export class ApiError extends Error {
  readonly status: number;
  readonly problem: ProblemPayload;
  constructor(status: number, problem: ProblemPayload) {
    super(problem.detail ?? problem.title ?? `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
  }
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
  keepalive?: boolean;
  headers?: Record<string, string>;
}

async function parseError(res: Response): Promise<ApiError> {
  let payload: ProblemPayload = {};
  try {
    payload = (await res.json()) as ProblemPayload;
  } catch {
    // Ignore non-JSON errors.
  }
  return new ApiError(res.status, payload);
}

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const refreshToken = readRefresh();
  if (!refreshToken) return null;
  refreshPromise = (async () => {
    try {
      const res = await fetch('/v1/auth/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) {
        if (res.status === 401 || res.status === 400) clearTokens();
        return null;
      }
      const data = (await res.json()) as AuthResponse;
      accessToken = data.tokens.access_token;
      writeRefresh(data.tokens.refresh_token);
      notify();
      return accessToken;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, token, keepalive, headers: extraHeaders } = options;
  const headers: Record<string, string> = { ...(extraHeaders ?? {}) };
  if (body !== undefined) headers['content-type'] ??= 'application/json';
  const bearer = token === undefined ? accessToken : token;
  if (bearer) headers.authorization = `Bearer ${bearer}`;

  const isAuthPath =
    path.startsWith('/v1/auth/login') ||
    path.startsWith('/v1/auth/refresh') ||
    path.startsWith('/v1/auth/register') ||
    path.startsWith('/v1/auth/otp/');
  const doFetch = () =>
    fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      keepalive,
    });

  let res = await doFetch();
  if (res.status === 401 && token === undefined && !isAuthPath && hasRefreshToken()) {
    const fresh = await refreshAccessToken();
    if (fresh) {
      headers.authorization = `Bearer ${fresh}`;
      res = await doFetch();
    }
  }
  if (!res.ok) {
    const error = await parseError(res);
    if (res.status === 401 && token === undefined && !isAuthPath) clearTokens();
    throw error;
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.problem.errors?.length) {
      return error.problem.errors.map((e) => `${e.path}: ${e.message}`).join('; ');
    }
    return error.problem.detail ?? error.problem.title ?? error.message;
  }
  if (error instanceof Error) return error.message;
  return 'Something went wrong';
}

export function fieldError(error: unknown, path: string): string | undefined {
  if (error instanceof ApiError) {
    return error.problem.errors?.find((e) => e.path === path)?.message;
  }
  return undefined;
}
