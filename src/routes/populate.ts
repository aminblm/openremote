import { Router } from 'express';
import type { AppContext } from '../context.js';
import { withTransaction } from '../db.js';
import { serviceUnavailable } from '../errors.js';
import { requireAdmin } from '../middleware.js';
import { parsePopulateFeed, PopulateSourceError, type ParsedPopulateFeed } from '../populate.js';

const POPULATE_MAX_NEW_JOBS = 50;
const FETCH_TIMEOUT_MS = 10_000;
const DAY_MS = 86_400_000;

interface CompanyRow {
  id: string;
  website: string | null;
  logo_url: string | null;
}

export function populateRouter(ctx: AppContext): Router {
  const router = Router();
  const { pool, config } = ctx;

  router.use(requireAdmin);

  router.post('/', async (req, res) => {
    const now = ctx.now();
    const feeds = await Promise.all(
      config.populateSourceUrls.map(async (sourceUrl): Promise<ParsedPopulateFeed> => {
        let payload: unknown;
        try {
          const response = await ctx.fetchImpl(sourceUrl, {
            method: 'GET',
            headers: { accept: 'application/json', 'user-agent': 'openremote/1.0' },
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          });
          if (!response.ok) throw new Error(`Source responded with ${response.status}`);
          payload = await response.json();
        } catch {
          throw serviceUnavailable('Could not fetch jobs from source');
        }

        try {
          return parsePopulateFeed(payload, now);
        } catch (error) {
          if (error instanceof PopulateSourceError) {
            throw serviceUnavailable('Job source returned an invalid response');
          }
          throw error;
        }
      }),
    );

    const fetched = feeds.reduce((total, feed) => total + feed.fetched, 0);
    const jobs = feeds
      .flatMap((feed) => feed.jobs)
      .sort((a, b) => {
        const byDate = b.publishedAt.getTime() - a.publishedAt.getTime();
        return byDate !== 0 ? byDate : a.sourceUrl.localeCompare(b.sourceUrl);
      });

    const summary = await withTransaction(pool, async (client) => {
      const urls = jobs.map((job) => job.sourceUrl);
      const existingUrlRows =
        urls.length === 0
          ? { rows: [] as Array<{ apply_url: string | null }> }
          : await client.query('SELECT apply_url FROM jobs WHERE apply_url = ANY($1::text[])', [urls]);
      const existingUrls = new Set(
        existingUrlRows.rows
          .map((row) => row.apply_url)
          .filter((url): url is string => typeof url === 'string'),
      );

      const companyKeys = [...new Set(jobs.map((job) => job.companyName.toLowerCase()))];
      const companyRows =
        companyKeys.length === 0
          ? { rows: [] as Array<{ id: string; name: string; website: string | null; logo_url: string | null }> }
          : await client.query(
              `SELECT id, name, website, logo_url FROM companies
               WHERE lower(name) = ANY($1::text[])
               ORDER BY created_at ASC, id ASC`,
              [companyKeys],
            );
      const companies = new Map<string, CompanyRow>();
      for (const row of companyRows.rows) {
        const key = (row.name as string).toLowerCase();
        if (!companies.has(key)) {
          companies.set(key, { id: row.id, website: row.website, logo_url: row.logo_url });
        }
      }

      const expiresAt = new Date(now.getTime() + config.defaultJobTtlDays * DAY_MS);
      let companiesCreated = 0;
      let jobsCreated = 0;

      for (const job of jobs) {
        if (existingUrls.has(job.sourceUrl)) continue;
        if (jobsCreated >= POPULATE_MAX_NEW_JOBS) break;

        const companyKey = job.companyName.toLowerCase();
        let company = companies.get(companyKey);
        if (!company) {
          const inserted = await client.query(
            `INSERT INTO companies (name, website, logo_url, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $4)
             RETURNING id, website, logo_url`,
            [job.companyName, job.companyWebsite, job.companyLogoUrl, now],
          );
          const row = inserted.rows[0];
          company = { id: row.id, website: row.website, logo_url: row.logo_url };
          companies.set(companyKey, company);
          await client.query(
            `INSERT INTO company_members (company_id, user_id, role, created_at)
             VALUES ($1, $2, 'owner', $3)`,
            [company.id, req.authUser!.id, now],
          );
          companiesCreated++;
        } else {
          const website = company.website ?? job.companyWebsite;
          const logoUrl = company.logo_url ?? job.companyLogoUrl;
          if (website !== company.website || logoUrl !== company.logo_url) {
            await client.query(
              'UPDATE companies SET website = $1, logo_url = $2, updated_at = $3 WHERE id = $4',
              [website, logoUrl, now, company.id],
            );
            company = { id: company.id, website, logo_url: logoUrl };
            companies.set(companyKey, company);
          }
        }

        const salary = job.salary;
        await client.query(
          `INSERT INTO jobs (
             company_id, title, description, remote_type, employment_type, apply_url, apply_email,
             accepts_applications, location_restriction, salary_min, salary_max, salary_currency,
             salary_period, seniority, tags, status, expires_at, published_at, created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$19)`,
          [
            company.id,
            job.title,
            job.description,
            'fully_remote',
            job.employmentType,
            job.sourceUrl,
            null,
            false,
            job.locationRestriction,
            salary?.min ?? null,
            salary?.max ?? null,
            salary?.currency ?? null,
            salary?.period ?? 'year',
            null,
            job.tags,
            'published',
            expiresAt,
            job.publishedAt,
            now,
          ],
        );
        existingUrls.add(job.sourceUrl);
        jobsCreated++;
      }

      return {
        fetched,
        companies_created: companiesCreated,
        jobs_created: jobsCreated,
        skipped: fetched - jobsCreated,
      };
    });

    res.status(200).json(summary);
  });

  return router;
}
