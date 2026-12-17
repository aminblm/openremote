import { Router } from 'express';
import type { AppContext } from '../context.js';
import { conflict, forbidden, notFound, unprocessable } from '../errors.js';
import {
  JOB_SELECT,
  REPORT_SELECT,
  SUSPENDED_COMPANY_FILTER,
  getCompanyJobOr404,
  getMembership,
} from '../helpers.js';
import { EMPLOYMENT_TYPES, REMOTE_TYPES, parseJobUpdate, type JobRowLike } from '../jobs.js';
import { publicRateLimit, requireAuth } from '../middleware.js';
import { effectiveStatus, serializeJob, serializeReport } from '../serializers.js';
import { Fields, parseUuidParam, requireObjectBody } from '../validation.js';
import type { FieldError } from '../errors.js';

export const REPORT_REASONS = ['spam', 'fraud', 'offensive', 'misleading', 'other'] as const;

function singleString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

function allStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  return [];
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
    const errors: FieldError[] = [];
    const now = ctx.now();

    const q = singleString(req.query.q)?.trim();
    const qFilter = q && q.length > 0 ? q : undefined;

    const remoteType = singleString(req.query.remote_type);
    if (remoteType !== undefined && !REMOTE_TYPES.includes(remoteType as (typeof REMOTE_TYPES)[number])) {
      errors.push({ path: 'remote_type', message: `must be one of: ${REMOTE_TYPES.join(', ')}` });
    }
    const employmentType = singleString(req.query.employment_type);
    if (
      employmentType !== undefined &&
      !EMPLOYMENT_TYPES.includes(employmentType as (typeof EMPLOYMENT_TYPES)[number])
    ) {
      errors.push({ path: 'employment_type', message: `must be one of: ${EMPLOYMENT_TYPES.join(', ')}` });
    }

    let limit = 20;
    const limitRaw = singleString(req.query.limit);
    if (limitRaw !== undefined) {
      if (!/^\d+$/.test(limitRaw) || Number(limitRaw) < 1 || Number(limitRaw) > 100) {
        errors.push({ path: 'limit', message: 'must be an integer between 1 and 100' });
      } else {
        limit = Number(limitRaw);
      }
    }
    let offset = 0;
    const offsetRaw = singleString(req.query.offset);
    if (offsetRaw !== undefined) {
      if (!/^\d+$/.test(offsetRaw) || Number(offsetRaw) > 1_000_000) {
        errors.push({ path: 'offset', message: 'must be a non-negative integer' });
      } else {
        offset = Number(offsetRaw);
      }
    }

    const sortRaw = singleString(req.query.sort);
    let sort: 'newest' | 'relevance' = 'newest';
    if (sortRaw !== undefined) {
      if (sortRaw !== 'newest' && sortRaw !== 'relevance') {
        errors.push({ path: 'sort', message: 'must be one of: newest, relevance' });
      } else {
        sort = sortRaw;
      }
    }
    if (sort === 'relevance' && !qFilter) {
      errors.push({ path: 'sort', message: 'relevance requires a q search term' });
    }

    let minSalary: number | undefined;
    const minSalaryRaw = singleString(req.query.min_salary);
    if (minSalaryRaw !== undefined) {
      const parsed = Number(minSalaryRaw);
      if (minSalaryRaw.trim() === '' || !Number.isFinite(parsed) || parsed < 0) {
        errors.push({ path: 'min_salary', message: 'must be a non-negative number' });
      } else {
        minSalary = parsed;
      }
    }

    const locationRestriction = singleString(req.query.location_restriction)?.trim() || undefined;
    const rawTags = allStrings(req.query.tags)
      .flatMap((value) => value.split(','))
      .map((value) => value.trim().toLowerCase())
      .filter((value) => value.length > 0);
    const tags = [...new Set(rawTags)];

    if (errors.length > 0) throw unprocessable(errors);

    const conditions: string[] = [
      'j.hidden_at IS NULL',
      `j.status = 'published'`,
      'j.expires_at > $1',
      SUSPENDED_COMPANY_FILTER,
    ];
    const params: unknown[] = [now];
    const add = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };

    if (qFilter) {
      conditions.push(`j.search_vector @@ websearch_to_tsquery('english', ${add(qFilter)})`);
    }
    if (remoteType) conditions.push(`j.remote_type = ${add(remoteType)}`);
    if (employmentType) conditions.push(`j.employment_type = ${add(employmentType)}`);
    if (tags.length > 0) conditions.push(`j.tags @> ${add(tags)}::text[]`);
    if (minSalary !== undefined) conditions.push(`COALESCE(j.salary_max, j.salary_min) >= ${add(minSalary)}`);
    if (locationRestriction) conditions.push(`lower(j.location_restriction) = lower(${add(locationRestriction)})`);

    const where = conditions.join(' AND ');
    let orderBy = 'j.published_at DESC NULLS LAST, j.created_at DESC, j.id DESC';
    if (sort === 'relevance' && qFilter) {
      orderBy = `ts_rank(j.search_vector, websearch_to_tsquery('english', $2)) DESC, j.published_at DESC NULLS LAST, j.id DESC`;
    }

    const countResult = await pool.query(`SELECT COUNT(*)::int AS total FROM jobs j WHERE ${where}`, params);
    const total = countResult.rows[0].total as number;

    const limitParam = add(limit);
    const offsetParam = add(offset);
    const rows = await pool.query(
      `${JOB_SELECT} WHERE ${where} ORDER BY ${orderBy} LIMIT ${limitParam} OFFSET ${offsetParam}`,
      params,
    );

    res.status(200).json({
      data: rows.rows.map((row) => serializeJob(row, now)),
      pagination: { total, limit, offset },
    });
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
         apply_url = $5, apply_email = $6, location_restriction = $7,
         salary_min = $8, salary_max = $9, salary_currency = $10, salary_period = $11,
         seniority = $12, tags = $13, expires_at = $14, updated_at = $15
       WHERE id = $16`,
      [
        v.title,
        v.description,
        v.remote_type,
        v.employment_type,
        v.apply_url,
        v.apply_email,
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

  return router;
}
