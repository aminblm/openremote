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
import {
  breadcrumbJsonLd,
  injectSeo,
  itemListJsonLd,
  jobPostingJsonLd,
  llmsFullTxt,
  llmsTxt,
  ogImageSvg,
  organizationJsonLd,
  renderSeoHead,
  robotsTxt,
  sitemapXml,
  websiteJsonLd,
  type CompanySeoRow,
  type JobSeoRow,
  type SeoMeta,
} from './seo.js';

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
    type JobPageRow = JobSeoRow & { status: string; hidden_at: Date | null };
    const indexHtml = readFileSync(indexFile, 'utf8');
    const origin = config.appUrl;

    const findJob = async (id: string): Promise<JobPageRow | null> => {
      const result = await ctx.pool.query<JobPageRow>(
        `SELECT j.id, j.title, j.description, j.remote_type, j.employment_type, j.location_restriction,
                j.salary_min, j.salary_max, j.salary_currency, j.salary_period,
                j.published_at, j.created_at, j.expires_at, j.status, j.hidden_at,
                c.id AS company_id, c.name AS company_name, c.website AS company_website
         FROM jobs j
         JOIN companies c ON c.id = j.company_id
         WHERE j.id::text = $1`,
        [id],
      );
      return result.rows[0] ?? null;
    };

    const findCompany = async (id: string): Promise<CompanySeoRow | null> => {
      const result = await ctx.pool.query<CompanySeoRow>(
        `SELECT c.id, c.name, c.website, c.logo_url,
                (SELECT count(*)::int FROM jobs j
                 WHERE j.company_id = c.id AND j.status = 'published' AND j.hidden_at IS NULL
                   AND (j.expires_at IS NULL OR j.expires_at > $2)) AS live_jobs
         FROM companies c
         WHERE c.id::text = $1`,
        [id, ctx.now()],
      );
      return result.rows[0] ?? null;
    };

    const summarize = (text: string, max = 155): string => {
      const clean = text.replace(/\s+/g, ' ').trim();
      return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
    };

    const noindexMeta = (title: string, pathname: string): SeoMeta => ({
      title: `${title} — openremote`,
      description: 'openremote is an open-source, self-hostable job board for remote jobs.',
      path: pathname,
      robots: 'noindex, nofollow',
    });

    const pageSeo = async (pathname: string): Promise<SeoMeta> => {
      if (pathname === '/') {
        const newest = await ctx.pool.query<{ id: string; title: string }>(
          `SELECT id, title FROM jobs
           WHERE status = 'published' AND hidden_at IS NULL AND (expires_at IS NULL OR expires_at > $1)
           ORDER BY published_at DESC NULLS LAST, id DESC
           LIMIT 20`,
          [ctx.now()],
        );
        return {
          title: 'openremote — remote jobs from companies that hire remotely',
          description:
            'Find remote jobs from companies hiring remotely. Search fully remote and hybrid roles, filter by type, salary and tags, save jobs and apply in one place.',
          path: '/',
          jsonLd: [
            organizationJsonLd(origin),
            websiteJsonLd(origin),
            itemListJsonLd(
              origin,
              'Remote jobs',
              newest.rows.map((job) => ({ name: job.title, path: `/jobs/${job.id}` })),
            ),
          ],
        };
      }

      if (pathname === '/companies') {
        return {
          title: 'Remote companies hiring — openremote',
          description:
            'Browse companies hiring for remote jobs. Every company listed here has at least one live remote role on openremote.',
          path: '/companies',
          jsonLd: [
            organizationJsonLd(origin),
            websiteJsonLd(origin),
            breadcrumbJsonLd(origin, [
              { name: 'Home', path: '/' },
              { name: 'Companies', path: '/companies' },
            ]),
          ],
        };
      }

      const jobMatch = /^\/jobs\/([^/]+)$/.exec(pathname);
      if (jobMatch) {
        const job = await findJob(jobMatch[1]!);
        if (!job || job.hidden_at) return noindexMeta('Job not found', pathname);
        const expired = job.expires_at !== null && job.expires_at.getTime() <= ctx.now().getTime();
        const indexable = job.status === 'published' && !expired;
        const meta: SeoMeta = {
          title: `${job.title} at ${job.company_name} — openremote`,
          description: summarize(job.description),
          path: `/jobs/${job.id}`,
          ogType: 'article',
          imagePath: `/og/jobs/${job.id}.svg`,
          jsonLd: [
            organizationJsonLd(origin),
            websiteJsonLd(origin),
            breadcrumbJsonLd(origin, [
              { name: 'Home', path: '/' },
              { name: job.company_name, path: `/companies/${job.company_id}` },
              { name: job.title, path: `/jobs/${job.id}` },
            ]),
          ],
        };
        if (indexable) meta.jsonLd!.unshift(jobPostingJsonLd(job, origin));
        else meta.robots = 'noindex, follow';
        return meta;
      }

      const companyMatch = /^\/companies\/([^/]+)$/.exec(pathname);
      if (companyMatch) {
        const company = await findCompany(companyMatch[1]!);
        if (!company) return noindexMeta('Company not found', pathname);
        return {
          title: `${company.name} jobs and company profile — openremote`,
          description: `Remote jobs at ${company.name}. ${company.live_jobs} live remote role${company.live_jobs === 1 ? '' : 's'} on openremote, updated daily.`,
          path: `/companies/${company.id}`,
          ...(company.live_jobs === 0 ? { robots: 'noindex, follow' } : {}),
          jsonLd: [
            organizationJsonLd(origin),
            websiteJsonLd(origin),
            breadcrumbJsonLd(origin, [
              { name: 'Home', path: '/' },
              { name: 'Companies', path: '/companies' },
              { name: company.name, path: `/companies/${company.id}` },
            ]),
          ],
        };
      }

      return noindexMeta('openremote', pathname);
    };

    app.get('/robots.txt', (_req, res) => {
      res.type('text/plain').send(robotsTxt(origin));
    });

    app.get('/llms.txt', (_req, res) => {
      res.type('text/plain').send(llmsTxt(origin));
    });

    app.get('/llms-full.txt', (_req, res) => {
      res.type('text/plain').send(llmsFullTxt(origin));
    });

    app.get('/sitemap.xml', async (_req, res) => {
      const jobs = await ctx.pool.query<{ id: string; updated_at: Date }>(
        `SELECT id, updated_at FROM jobs
         WHERE status = 'published' AND hidden_at IS NULL AND (expires_at IS NULL OR expires_at > $1)
         ORDER BY published_at DESC NULLS LAST, id DESC
         LIMIT 45000`,
        [ctx.now()],
      );
      const companies = await ctx.pool.query<{ id: string; updated_at: Date }>(
        `SELECT c.id, c.updated_at FROM companies c
         WHERE EXISTS (
           SELECT 1 FROM jobs j
           WHERE j.company_id = c.id AND j.status = 'published' AND j.hidden_at IS NULL
             AND (j.expires_at IS NULL OR j.expires_at > $1)
         )
         ORDER BY c.updated_at DESC
         LIMIT 45000`,
        [ctx.now()],
      );
      res.type('application/xml').send(
        sitemapXml(origin, [
          { path: '/', lastmod: null },
          { path: '/companies', lastmod: null },
          ...companies.rows.map((company) => ({
            path: `/companies/${company.id}`,
            lastmod: company.updated_at,
          })),
          ...jobs.rows.map((job) => ({ path: `/jobs/${job.id}`, lastmod: job.updated_at })),
        ]),
      );
    });

    app.get('/og/default.svg', (_req, res) => {
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.type('image/svg+xml').send(
        ogImageSvg({
          title: 'Remote jobs from companies that hire remotely',
          subtitle: 'An open-source, self-hostable job board with a documented REST API',
          origin,
        }),
      );
    });

    app.get(/^\/og\/jobs\/([^/]+)\.svg$/, async (req, res, next) => {
      const job = await findJob(req.params[0]!);
      if (!job || job.hidden_at) return next();
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.type('image/svg+xml').send(
        ogImageSvg({
          eyebrow: `${job.company_name} · Remote`,
          title: job.title,
          subtitle: job.location_restriction === 'worldwide' ? 'Worldwide' : `Location: ${job.location_restriction}`,
          origin,
        }),
      );
    });

    app.use(express.static(webRoot, { index: false, fallthrough: true }));
    app.use(async (req, res, next) => {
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
      const meta = await pageSeo(pathname);
      res.type('html').send(injectSeo(indexHtml, renderSeoHead(meta, origin)));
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
