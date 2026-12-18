import { createHmac } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import type { AppContext } from '../context.js';
import { withTransaction } from '../db.js';
import { buildDiscoverySql, parseDiscoveryQuery } from '../discovery.js';
import { conflict, forbidden, notFound, unprocessable } from '../errors.js';
import { renderJobsFeed } from '../feed.js';
import {
  APPLICATION_SELECT,
  JOB_SELECT,
  REPORT_SELECT,
  getApplicationOr404,
  getCompanyJobOr404,
  getMembership,
} from '../helpers.js';
import { parseJobUpdate, type JobRowLike } from '../jobs.js';
import { publicRateLimit, requireAuth } from '../middleware.js';
import {
  effectiveStatus,
  isFeaturedWindowOpen,
  isLiveJob,
  serializeApplication,
  serializeJob,
  serializeReport,
} from '../serializers.js';
import { Fields, parseUuidParam, requireObjectBody } from '../validation.js';

export const REPORT_REASONS = ['spam', 'fraud', 'offensive', 'misleading', 'other'] as const;
const APPLICATION_STATUSES = ['submitted', 'withdrawn', 'rejected', 'hired'] as const;

function singleString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

function requestIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

async function requireJobMember(
  ctx: AppContext,
  jobId: string,
  userId: string,
): Promise<Record<string, any>> {
  const row = await getCompanyJobOr404(ctx.pool, jobId);
  if (row.hidden_at !== null) throw notFound('Job not found');
  const role = await getMembership(ctx.pool, row.company_id, userId);
  if (!role) throw forbidden('You are not a member of the company that owns this job');
  return row;
}

export function jobsRouter(ctx: AppContext): Router {
  const router = Router();
  const { pool, config } = ctx;

  router.get('/', publicRateLimit(ctx), async (req, res) => {
    const now = ctx.now();
    const params = parseDiscoveryQuery(req.query, { defaultLimit: 20 });
    const sql = buildDiscoverySql(params, now);

    const countResult = await pool.query(`SELECT COUNT(*)::int AS total FROM jobs j WHERE ${sql.where}`, sql.params);
    const total = countResult.rows[0].total as number;

    const limitParam = sql.add(params.limit);
    const offsetParam = sql.add(params.offset);
    const rows = await pool.query(
      `${JOB_SELECT} WHERE ${sql.where} ORDER BY ${sql.orderBy} LIMIT ${limitParam} OFFSET ${offsetParam}`,
      sql.params,
    );

    res.status(200).json({
      data: rows.rows.map((row) => serializeJob(row, now)),
      pagination: { total, limit: params.limit, offset: params.offset },
    });
  });

  router.get('/feed', publicRateLimit(ctx), async (req, res) => {
    const now = ctx.now();
    const params = parseDiscoveryQuery(req.query, { defaultLimit: 50 });
    const sql = buildDiscoverySql(params, now);
    const limitParam = sql.add(params.limit);
    const offsetParam = sql.add(params.offset);
    const rows = await pool.query(
      `${JOB_SELECT} WHERE ${sql.where} ORDER BY ${sql.orderBy} LIMIT ${limitParam} OFFSET ${offsetParam}`,
      sql.params,
    );
    const jobs = rows.rows.map((row) => serializeJob(row, now));
    res
      .status(200)
      .set('Content-Type', 'application/rss+xml; charset=utf-8')
      .set('Cache-Control', 'public, max-age=300')
      .send(renderJobsFeed(jobs, params, config.appUrl));
  });

  async function recordJobEvent(
    req: Request,
    res: Response,
    kind: 'view' | 'apply_click',
  ): Promise<void> {
    const jobId = parseUuidParam(req.params.jobId);
    const now = ctx.now();
    const jobRes = await pool.query(`${JOB_SELECT} WHERE j.id = $1`, [jobId]);
    if (jobRes.rowCount === 0) {
      res.status(204).send();
      return;
    }
    const job = jobRes.rows[0];
    if (!isLiveJob(job, now)) {
      res.status(204).send();
      return;
    }
    if (req.authUser) {
      const role = await getMembership(pool, job.company_id, req.authUser.id);
      if (role) {
        res.status(204).send();
        return;
      }
    }
    const day = now.toISOString().slice(0, 10);
    const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
    const visitorHash = createHmac('sha256', ctx.analyticsSecret)
      .update(`${day}|${requestIp(req)}|${userAgent}`)
      .digest('hex');
    await pool.query(
      `INSERT INTO job_events (job_id, day, kind, visitor_hash, created_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (job_id, day, kind, visitor_hash) DO NOTHING`,
      [jobId, day, kind, visitorHash, now],
    );
    const lastPurge = ctx.analyticsLastPurgeAt;
    if (lastPurge === undefined || now.getTime() - lastPurge >= 3_600_000) {
      ctx.analyticsLastPurgeAt = now.getTime();
      const cutoff = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 90),
      )
        .toISOString()
        .slice(0, 10);
      await pool.query('DELETE FROM job_events WHERE day < $1', [cutoff]);
    }
    res.status(204).send();
  }

  router.post('/:jobId/view', publicRateLimit(ctx), async (req, res) => {
    await recordJobEvent(req, res, 'view');
  });

  router.post('/:jobId/apply-click', publicRateLimit(ctx), async (req, res) => {
    await recordJobEvent(req, res, 'apply_click');
  });

  router.get('/:jobId', publicRateLimit(ctx), async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    const row = await getCompanyJobOr404(pool, jobId);
    const now = ctx.now();
    const member = req.authUser ? await getMembership(pool, row.company_id, req.authUser.id) : null;

    if (row.hidden_at !== null) throw notFound('Job not found');
    if (row.status === 'draft' && !member) throw notFound('Job not found');
    if (row.company_suspended && !member) throw notFound('Job not found');

    res.status(200).json(serializeJob(row, now));
  });

  router.patch('/:jobId', requireAuth, async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    const row = await requireJobMember(ctx, jobId, req.authUser!.id);
    const now = ctx.now();
    const f = new Fields(requireObjectBody(req.body));
    const parsed = parseJobUpdate(f, row as unknown as JobRowLike, now);
    const v = parsed.values;
    const expiresAt = parsed.expires_at !== undefined ? parsed.expires_at : row.expires_at;

    await pool.query(
      `UPDATE jobs SET
         title = $1, description = $2, remote_type = $3, employment_type = $4,
         apply_url = $5, apply_email = $6, accepts_applications = $7, location_restriction = $8,
         salary_min = $9, salary_max = $10, salary_currency = $11, salary_period = $12,
         seniority = $13, tags = $14, expires_at = $15, updated_at = $16
       WHERE id = $17`,
      [
        v.title,
        v.description,
        v.remote_type,
        v.employment_type,
        v.apply_url,
        v.apply_email,
        v.accepts_applications,
        v.location_restriction,
        v.salary?.min ?? null,
        v.salary?.max ?? null,
        v.salary?.currency ?? null,
        v.salary?.period ?? 'year',
        v.seniority,
        v.tags,
        expiresAt,
        now,
        jobId,
      ],
    );
    const updated = await getCompanyJobOr404(pool, jobId);
    res.status(200).json(serializeJob(updated, now));
  });

  router.post('/:jobId/publish', requireAuth, async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    const row = await requireJobMember(ctx, jobId, req.authUser!.id);
    const now = ctx.now();
    const status = effectiveStatus(row, now);
    if (status === 'published') throw conflict('Job is already published');
    if (status === 'closed') throw conflict('Closed jobs cannot be published');

    let expiresAt: Date;
    const existingExpiry = row.expires_at ? new Date(row.expires_at) : null;
    if (status === 'draft' && existingExpiry && existingExpiry.getTime() > now.getTime()) {
      expiresAt = existingExpiry;
    } else {
      expiresAt = new Date(now.getTime() + config.defaultJobTtlDays * 86_400_000);
    }
    const publishedAt = row.published_at ? new Date(row.published_at) : now;

    await pool.query(
      `UPDATE jobs SET status = 'published', published_at = $1, expires_at = $2, updated_at = $3 WHERE id = $4`,
      [publishedAt, expiresAt, now, jobId],
    );
    const updated = await getCompanyJobOr404(pool, jobId);
    res.status(200).json(serializeJob(updated, now));
  });

  router.post('/:jobId/close', requireAuth, async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    const row = await requireJobMember(ctx, jobId, req.authUser!.id);
    const now = ctx.now();
    const status = effectiveStatus(row, now);
    if (status === 'closed') throw conflict('Job is already closed');
    if (status === 'draft') throw conflict('Only published jobs can be closed');

    await pool.query(`UPDATE jobs SET status = 'closed', updated_at = $1 WHERE id = $2`, [now, jobId]);
    const updated = await getCompanyJobOr404(pool, jobId);
    res.status(200).json(serializeJob(updated, now));
  });

  router.post('/:jobId/feature', requireAuth, async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    const row = await requireJobMember(ctx, jobId, req.authUser!.id);
    const now = ctx.now();
    if (!isLiveJob(row, now)) throw conflict('Only live jobs can be featured');
    if (isFeaturedWindowOpen(row, now)) throw conflict('Job is already featured');

    await withTransaction(pool, async (client) => {
      await client.query('SELECT id FROM companies WHERE id = $1 FOR UPDATE', [row.company_id]);
      const active = await client.query(
        'SELECT id FROM jobs WHERE company_id = $1 AND featured_until > $2 LIMIT 1',
        [row.company_id, now],
      );
      if ((active.rowCount ?? 0) > 0) throw conflict('Your company already has a featured job');
      const until = new Date(now.getTime() + config.featuredJobTtlDays * 86_400_000);
      await client.query('UPDATE jobs SET featured_until = $1, updated_at = $2 WHERE id = $3', [
        until,
        now,
        jobId,
      ]);
    });
    const updated = await getCompanyJobOr404(pool, jobId);
    res.status(200).json(serializeJob(updated, now));
  });

  router.post('/:jobId/unfeature', requireAuth, async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    await requireJobMember(ctx, jobId, req.authUser!.id);
    const now = ctx.now();
    await pool.query('UPDATE jobs SET featured_until = NULL, updated_at = $1 WHERE id = $2', [now, jobId]);
    const updated = await getCompanyJobOr404(pool, jobId);
    res.status(200).json(serializeJob(updated, now));
  });

  router.post('/:jobId/reports', requireAuth, async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    const job = await getCompanyJobOr404(pool, jobId);
    if (job.hidden_at !== null || job.status === 'draft') throw notFound('Job not found');

    const f = new Fields(requireObjectBody(req.body));
    const reason = f.enumValue('reason', REPORT_REASONS, { required: true });
    const comment = f.string('comment', { max: 1000 });
    f.throwIfErrors();

    const now = ctx.now();
    let insertedId: string;
    try {
      const inserted = await pool.query(
        `INSERT INTO reports (job_id, reporter_id, reason, comment, created_at)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [jobId, req.authUser!.id, reason, comment ?? null, now],
      );
      insertedId = inserted.rows[0].id;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw conflict('You already have an open report for this job');
      }
      throw error;
    }
    const report = await pool.query(`${REPORT_SELECT} WHERE r.id = $1`, [insertedId]);
    res.status(201).json(serializeReport(report.rows[0]));
  });

  router.post('/:jobId/applications', requireAuth, async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    const job = await getCompanyJobOr404(pool, jobId);
    if (job.hidden_at !== null || job.status === 'draft' || job.company_suspended) {
      throw notFound('Job not found');
    }
    const role = await getMembership(pool, job.company_id, req.authUser!.id);
    if (role) throw conflict('You cannot apply to a job of a company you belong to');
    if (!job.accepts_applications) throw conflict('This job is not accepting applications');

    const now = ctx.now();
    const effective = effectiveStatus(job, now);
    if (effective === 'closed') throw conflict('This job is closed');
    if (effective !== 'published') throw conflict('This job is no longer accepting applications');

    const f = new Fields(requireObjectBody(req.body));
    let coverLetter: string | null = null;
    const rawCover = f.raw('cover_letter');
    if (rawCover !== undefined && rawCover !== null) {
      if (typeof rawCover !== 'string') {
        f.fail('cover_letter', 'must be a string');
      } else {
        const trimmed = rawCover.trim();
        if (trimmed.length > 5000) f.fail('cover_letter', 'must be at most 5000 characters');
        else if (trimmed.length > 0) coverLetter = trimmed;
      }
    }
    f.throwIfErrors();

    const existing = await pool.query(
      'SELECT id FROM applications WHERE job_id = $1 AND applicant_id = $2',
      [jobId, req.authUser!.id],
    );
    if ((existing.rowCount ?? 0) > 0) throw conflict('You have already applied for this job');

    const profileRes = await pool.query('SELECT * FROM candidate_profiles WHERE user_id = $1', [
      req.authUser!.id,
    ]);
    if (profileRes.rowCount === 0) {
      throw unprocessable([{ path: 'profile', message: 'Complete your candidate profile before applying' }]);
    }
    const profileRow = profileRes.rows[0];
    const snapshot = {
      display_name: profileRow.display_name as string,
      headline: (profileRow.headline as string | null) ?? null,
      summary: (profileRow.summary as string | null) ?? null,
      skills: (profileRow.skills as string[] | null) ?? [],
      website_url: (profileRow.website_url as string | null) ?? null,
      linkedin_url: (profileRow.linkedin_url as string | null) ?? null,
      github_url: (profileRow.github_url as string | null) ?? null,
    };

    let applicationId: string;
    try {
      const inserted = await pool.query(
        `INSERT INTO applications (job_id, applicant_id, applicant_email, cover_letter, profile_snapshot, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, 'submitted', $6, $6) RETURNING id`,
        [
          jobId,
          req.authUser!.id,
          req.authUser!.email,
          coverLetter,
          JSON.stringify(snapshot),
          now,
        ],
      );
      applicationId = inserted.rows[0].id;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw conflict('You have already applied for this job');
      }
      throw error;
    }
    const application = await getApplicationOr404(pool, applicationId);
    res.status(201).json(serializeApplication(application, now));
  });

  router.get('/:jobId/applications', requireAuth, async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    const job = await getCompanyJobOr404(pool, jobId);
    if (job.hidden_at !== null) throw notFound('Job not found');
    const role = await getMembership(pool, job.company_id, req.authUser!.id);
    if (!role) throw forbidden('You are not a member of the company that owns this job');

    const statusRaw = singleString(req.query.status) ?? 'all';
    if (statusRaw !== 'all' && !APPLICATION_STATUSES.includes(statusRaw as (typeof APPLICATION_STATUSES)[number])) {
      throw unprocessable([
        { path: 'status', message: 'must be one of: submitted, withdrawn, rejected, hired, all' },
      ]);
    }
    const now = ctx.now();
    const result =
      statusRaw === 'all'
        ? await pool.query(`${APPLICATION_SELECT} WHERE a.job_id = $1 ORDER BY a.created_at DESC, a.id DESC`, [
            jobId,
          ])
        : await pool.query(
            `${APPLICATION_SELECT} WHERE a.job_id = $1 AND a.status = $2 ORDER BY a.created_at DESC, a.id DESC`,
            [jobId, statusRaw],
          );
    res.status(200).json({ data: result.rows.map((row) => serializeApplication(row, now)) });
  });

  return router;
}
