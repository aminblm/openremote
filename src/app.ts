import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import { parse as parseYaml } from 'yaml';
import { type Clock, systemClock } from './clock.js';
import { type Config, loadConfig } from './config.js';
import type { AppContext } from './context.js';
import type { Pool } from './db.js';
import { ConsoleMailer, type Mailer } from './mailer.js';
import {
  attachAuth,
  errorHandler,
  notFoundHandler,
  writeRateLimit,
} from './middleware.js';
import { createLimiters } from './ratelimit.js';
import { adminRouter } from './routes/admin.js';
import { applicationsRouter } from './routes/applications.js';
import { authRouter } from './routes/auth.js';
import { companiesRouter } from './routes/companies.js';
import { jobsRouter } from './routes/jobs.js';
import { authRateLimit } from './middleware.js';
import { meRouter } from './routes/me.js';
import { populateRouter } from './routes/populate.js';

export interface AppDeps {
  pool: Pool;
  config?: Config;
  mailer?: Mailer;
  now?: Clock;
  openapi?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}

const DOCS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>openremote API docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.onload = function () {
      window.SwaggerUIBundle({ url: '/v1/openapi.json', dom_id: '#swagger-ui' });
    };
  </script>
</body>
</html>
`;

export function loadOpenApi(config: Config): Record<string, unknown> {
  const raw = readFileSync(config.openapiPath, 'utf8');
  return parseYaml(raw) as Record<string, unknown>;
}

export function createApp(deps: AppDeps): express.Express {
  const config = deps.config ?? loadConfig();
  const now = deps.now ?? systemClock;
  const mailer = deps.mailer ?? new ConsoleMailer();
  const openapi = deps.openapi ?? loadOpenApi(config);
  const ctx: AppContext = {
    pool: deps.pool,
    config,
    mailer,
    now,
    limiters: createLimiters(config, now),
    openapi,
    analyticsSecret: config.analyticsSecret ?? randomBytes(32).toString('hex'),
    fetchImpl: deps.fetchImpl ?? fetch,
  };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(express.json({ limit: '100kb' }));
  app.use(attachAuth(ctx));

  app.get('/healthz', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/v1/openapi.json', (_req, res) => {
    res.status(200).json(openapi);
  });

  app.get('/docs', (_req, res) => {
    if (!config.docsEnabled) {
      res
        .status(404)
        .type('application/problem+json')
        .json({ type: 'about:blank', title: 'Not Found', status: 404, detail: 'Docs are disabled' });
      return;
    }
    res.status(200).type('html').send(DOCS_HTML);
  });

  const writeLimiter = writeRateLimit(ctx);
  app.use('/v1', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.path.startsWith('/auth')) return next();
    if (!req.authUser) return next();
    return writeLimiter(req, res, next);
  });

  app.use('/v1/auth', authRateLimit(ctx), authRouter(ctx));
  app.use('/v1/companies', companiesRouter(ctx));
  app.use('/v1/jobs', jobsRouter(ctx));
  app.use('/v1/me', meRouter(ctx));
  app.use('/v1/applications', applicationsRouter(ctx));
  app.use('/v1/populate', populateRouter(ctx));
  app.use('/v1/admin', adminRouter(ctx));

  const webRoot = path.resolve(config.webDist);
  const indexFile = path.join(webRoot, 'index.html');
  if (existsSync(indexFile)) {
    app.use(express.static(webRoot, { index: false, fallthrough: true }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      const pathname = req.path;
      if (
        pathname === '/v1' ||
        pathname.startsWith('/v1/') ||
        pathname === '/docs' ||
        pathname.startsWith('/docs/') ||
        pathname === '/healthz' ||
        path.extname(pathname) !== ''
      ) {
        return next();
      }
      if (pathname === '/reset-password') {
        res.setHeader('Referrer-Policy', 'no-referrer');
      }
      res.sendFile(indexFile);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler(ctx));
  return app;
}

export async function promoteAdminByEmail(pool: Pool, email: string, now: Date): Promise<number> {
  const result = await pool.query(
    `UPDATE users SET is_admin = true, updated_at = $2
     WHERE lower(email) = $1 AND deleted_at IS NULL AND is_admin = false`,
    [email.toLowerCase(), now],
  );
  return result.rowCount ?? 0;
}
