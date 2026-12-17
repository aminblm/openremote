import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppContext } from './context.js';
import { HttpError, forbidden, tooManyRequests, unauthorized } from './errors.js';
import { hashToken } from './security.js';
import type { FixedWindowLimiter } from './ratelimit.js';

export function attachAuth(ctx: AppContext): RequestHandler {
  return async (req, _res, next) => {
    try {
      const header = req.headers.authorization;
      if (!header) return next();
      const match = /^Bearer\s+(.+)$/i.exec(header);
      if (!match) return next();
      const token = match[1].trim();
      if (!token) return next();
      const tokenHash = hashToken(token);
      const now = ctx.now();

      const session = await ctx.pool.query(
        `SELECT s.id AS session_id, s.access_expires_at, s.revoked_at AS session_revoked_at,
                u.id, u.email, u.is_admin, u.verified_at, u.suspended_at, u.deleted_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.access_token_hash = $1`,
        [tokenHash],
      );
      if (session.rowCount && session.rowCount > 0) {
        const row = session.rows[0];
        const expired = new Date(row.access_expires_at).getTime() <= now.getTime();
        if (!expired && row.session_revoked_at === null && row.deleted_at === null && row.suspended_at === null) {
          req.authUser = {
            id: row.id,
            email: row.email,
            isAdmin: row.is_admin,
            verified: row.verified_at !== null,
            sessionId: row.session_id,
          };
          return next();
        }
        return next();
      }

      const apiToken = await ctx.pool.query(
        `SELECT t.id AS token_id, u.id, u.email, u.is_admin, u.verified_at, u.suspended_at, u.deleted_at
         FROM api_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = $1 AND t.revoked_at IS NULL`,
        [tokenHash],
      );
      if (apiToken.rowCount && apiToken.rowCount > 0) {
        const row = apiToken.rows[0];
        if (row.deleted_at === null && row.suspended_at === null) {
          await ctx.pool.query('UPDATE api_tokens SET last_used_at = $1 WHERE id = $2', [now, row.token_id]);
          req.authUser = {
            id: row.id,
            email: row.email,
            isAdmin: row.is_admin,
            verified: row.verified_at !== null,
          };
        }
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.authUser) return next(unauthorized());
  return next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.authUser) return next(unauthorized());
  if (!req.authUser.isAdmin) return next(forbidden('Admin privileges are required'));
  return next();
}

function applyLimit(
  ctx: AppContext,
  limiter: FixedWindowLimiter,
  key: string,
  res: Response,
): boolean {
  if (!ctx.limiters.enabled) return true;
  const result = limiter.consume(key);
  if (result.allowed) return true;
  res.setHeader('Retry-After', String(result.retryAfterSeconds));
  res.status(429).type('application/problem+json').json(tooManyRequests().toProblem());
  return false;
}

function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

export function publicRateLimit(ctx: AppContext): RequestHandler {
  return (req, res, next) => {
    if (applyLimit(ctx, ctx.limiters.public, `ip:${clientIp(req)}`, res)) return next();
  };
}

export function authRateLimit(ctx: AppContext): RequestHandler {
  return (req, res, next) => {
    if (applyLimit(ctx, ctx.limiters.auth, `ip:${clientIp(req)}`, res)) return next();
  };
}

export function writeRateLimit(ctx: AppContext): RequestHandler {
  return (req, res, next) => {
    if (!req.authUser) return next();
    if (applyLimit(ctx, ctx.limiters.write, `user:${req.authUser.id}`, res)) return next();
  };
}

export function notFoundHandler(req: Request, res: Response): void {
  const problem = new HttpError(404, 'Not Found', `No route for ${req.method} ${req.originalUrl}`).toProblem();
  res.status(404).type('application/problem+json').json(problem);
}

export function errorHandler(ctx: AppContext): (err: unknown, req: Request, res: Response, next: NextFunction) => void {
  return (err, _req, res, _next) => {
    if (res.headersSent) return;
    if (err instanceof HttpError) {
      const headers: Record<string, string> = {};
      if (err.status === 429) {
        const retry = (err as HttpError & { retryAfter?: string }).retryAfter;
        if (retry) headers['Retry-After'] = retry;
      }
      res.status(err.status).type('application/problem+json').json(err.toProblem());
      return;
    }
    const anyErr = err as { status?: number; type?: string; message?: string };
    if (anyErr && anyErr.status === 400 && (anyErr.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
      res
        .status(400)
        .type('application/problem+json')
        .json(new HttpError(400, 'Bad Request', 'Malformed JSON body').toProblem());
      return;
    }
    if (anyErr && anyErr.type === 'entity.too.large') {
      res
        .status(413)
        .type('application/problem+json')
        .json(new HttpError(413, 'Payload Too Large', 'Request body is too large').toProblem());
      return;
    }
    // eslint-disable-next-line no-console
    console.error('[error]', err);
    void ctx;
    res
      .status(500)
      .type('application/problem+json')
      .json(new HttpError(500, 'Internal Server Error', 'An unexpected error occurred').toProblem());
  };
}
