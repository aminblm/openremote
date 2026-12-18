import { Router } from 'express';
import type { AppContext } from '../context.js';
import { withTransaction } from '../db.js';
import { conflict, notFound, unprocessable, type FieldError } from '../errors.js';
import { JOB_SELECT, SUSPENDED_COMPANY_FILTER, getCompanyJobOr404, requireMembership } from '../helpers.js';
import { parseNewJob } from '../jobs.js';
import { publicRateLimit, requireAuth } from '../middleware.js';
import {
  effectiveStatus,
  serializeCompany,
  serializeCompanyDirectoryEntry,
  serializeJob,
  serializeMembership,
} from '../serializers.js';
import { Fields, parseUuidParam, requireObjectBody } from '../validation.js';

function singleString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

function escapeLike(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

const DAY_MS = 86_400_000;

export function companiesRouter(ctx: AppContext): Router {
  const router = Router();
  const { pool, config } = ctx;

  router.get('/', publicRateLimit(ctx), async (req, res) => {
    const errors: FieldError[] = [];
    const now = ctx.now();

    const qRaw = singleString(req.query.q)?.trim();
    const q = qRaw && qRaw.length > 0 ? qRaw : undefined;

    const sortRaw = singleString(req.query.sort);
    let sort: 'jobs' | 'name' = 'jobs';
    if (sortRaw !== undefined) {
      if (sortRaw !== 'jobs' && sortRaw !== 'name') {
        errors.push({ path: 'sort', message: 'must be one of: jobs, name' });
      } else {
        sort = sortRaw;
      }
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
    if (errors.length > 0) throw unprocessable(errors);

    const conditions = [
      `NOT EXISTS (
         SELECT 1 FROM company_members scm JOIN users su ON su.id = scm.user_id
         WHERE scm.company_id = c.id AND su.suspended_at IS NOT NULL
       )`,
      `EXISTS (
         SELECT 1 FROM jobs lj
         WHERE lj.company_id = c.id AND lj.hidden_at IS NULL AND lj.status = 'published' AND lj.expires_at > $1
           AND NOT EXISTS (
             SELECT 1 FROM company_members lscm JOIN users lsu ON lsu.id = lscm.user_id
             WHERE lscm.company_id = lj.company_id AND lsu.suspended_at IS NOT NULL
           )
       )`,
    ];
    const params: unknown[] = [now];
    const add = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };
    if (q) conditions.push(`c.name ILIKE ${add(`%${escapeLike(q)}%`)} ESCAPE '\\'`);
    const where = conditions.join(' AND ');

    const countResult = await pool.query(`SELECT COUNT(*)::int AS total FROM companies c WHERE ${where}`, params);
    const total = countResult.rows[0].total as number;

    const orderBy =
      sort === 'jobs'
        ? 'live_job_count DESC, lower(c.name) ASC, c.name ASC, c.id ASC'
        : 'lower(c.name) ASC, c.name ASC, c.id ASC';
    const limitParam = add(limit);
    const offsetParam = add(offset);
    const rows = await pool.query(
      `SELECT c.*,
              (SELECT COUNT(*)::int FROM jobs j
               WHERE j.company_id = c.id AND j.hidden_at IS NULL AND j.status = 'published' AND j.expires_at > $1
                 AND NOT EXISTS (
                   SELECT 1 FROM company_members jcm JOIN users ju ON ju.id = jcm.user_id
                   WHERE jcm.company_id = j.company_id AND ju.suspended_at IS NOT NULL
                 )
              ) AS live_job_count
       FROM companies c
       WHERE ${where}
       ORDER BY ${orderBy}
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      params,
    );
    res.status(200).json({
      data: rows.rows.map(serializeCompanyDirectoryEntry),
      pagination: { total, limit, offset },
    });
  });

  router.post('/', requireAuth, async (req, res) => {
    const f = new Fields(requireObjectBody(req.body));
    const name = f.string('name', { required: true, max: 120 });
    const website = f.string('website', { url: true });
    const logoUrl = f.string('logo_url', { url: true });
    f.throwIfErrors();

    const now = ctx.now();
    const company = await withTransaction(pool, async (client) => {
      const companyRes = await client.query(
        `INSERT INTO companies (name, website, logo_url, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $4) RETURNING *`,
        [name, website ?? null, logoUrl ?? null, now],
      );
      const created = companyRes.rows[0];
      await client.query(
        `INSERT INTO company_members (company_id, user_id, role, created_at) VALUES ($1, $2, 'owner', $3)`,
        [created.id, req.authUser!.id, now],
      );
      return created;
    });
    res.status(201).json(serializeCompany(company));
  });

  router.get('/:companyId', async (req, res) => {
    const companyId = parseUuidParam(req.params.companyId);
    const result = await pool.query('SELECT * FROM companies WHERE id = $1', [companyId]);
    if (result.rowCount === 0) throw notFound('Company not found');
    res.status(200).json(serializeCompany(result.rows[0]));
  });

  router.patch('/:companyId', requireAuth, async (req, res) => {
    const companyId = parseUuidParam(req.params.companyId);
    await requireMembership(pool, companyId, req.authUser!.id, 'owner');
    const f = new Fields(requireObjectBody(req.body));
    const existing = (await pool.query('SELECT * FROM companies WHERE id = $1', [companyId])).rows[0];
    let name: string = existing.name;
    let website: string | null = existing.website;
    let logoUrl: string | null = existing.logo_url;

    if (f.has('name')) {
      const v = f.string('name', { required: true, max: 120 });
      if (v !== undefined) name = v;
    }
    if (f.has('website')) {
      if (f.isNull('website')) website = null;
      else {
        const v = f.string('website', { url: true });
        if (v !== undefined) website = v;
      }
    }
    if (f.has('logo_url')) {
      if (f.isNull('logo_url')) logoUrl = null;
      else {
        const v = f.string('logo_url', { url: true });
        if (v !== undefined) logoUrl = v;
      }
    }
    f.throwIfErrors();

    const now = ctx.now();
    const updated = await pool.query(
      `UPDATE companies SET name = $1, website = $2, logo_url = $3, updated_at = $4 WHERE id = $5 RETURNING *`,
      [name, website, logoUrl, now, companyId],
    );
    res.status(200).json(serializeCompany(updated.rows[0]));
  });

  router.delete('/:companyId', requireAuth, async (req, res) => {
    const companyId = parseUuidParam(req.params.companyId);
    await requireMembership(pool, companyId, req.authUser!.id, 'owner');
    await pool.query('DELETE FROM companies WHERE id = $1', [companyId]);
    res.status(204).send();
  });

  router.get('/:companyId/jobs', async (req, res) => {
    const companyId = parseUuidParam(req.params.companyId);
    const company = await pool.query('SELECT id FROM companies WHERE id = $1', [companyId]);
    if (company.rowCount === 0) throw notFound('Company not found');
    const now = ctx.now();
    const nowMs = now.getTime();
    const result = await pool.query(
      `${JOB_SELECT}
       WHERE j.company_id = $1 AND j.hidden_at IS NULL AND j.status = 'published' AND j.expires_at > $2
         AND ${SUSPENDED_COMPANY_FILTER}
       ORDER BY j.published_at DESC, j.created_at DESC, j.id DESC`,
      [companyId, now],
    );
    void nowMs;
    res.status(200).json({ data: result.rows.map((row) => serializeJob(row, now)) });
  });

  router.get('/:companyId/manage/jobs', requireAuth, async (req, res) => {
    const companyId = parseUuidParam(req.params.companyId);
    await requireMembership(pool, companyId, req.authUser!.id);
    const now = ctx.now();
    const result = await pool.query(
      `${JOB_SELECT} WHERE j.company_id = $1 ORDER BY j.created_at DESC, j.id DESC`,
      [companyId],
    );
    res.status(200).json({ data: result.rows.map((row) => serializeJob(row, now)) });
  });

  router.post('/:companyId/jobs', requireAuth, async (req, res) => {
    const companyId = parseUuidParam(req.params.companyId);
    await requireMembership(pool, companyId, req.authUser!.id);
    const now = ctx.now();
    const f = new Fields(requireObjectBody(req.body));
    const parsed = parseNewJob(f, now);

    let expiresAt = parsed.expires_at;
    let publishedAt: Date | null = null;
    if (parsed.status === 'published') {
      publishedAt = now;
      if (!expiresAt) expiresAt = new Date(now.getTime() + config.defaultJobTtlDays * 86_400_000);
    }
    const v = parsed.values;
    const inserted = await pool.query(
      `INSERT INTO jobs (
         company_id, title, description, remote_type, employment_type, apply_url, apply_email,
         accepts_applications, location_restriction, salary_min, salary_max, salary_currency, salary_period,
         seniority, tags, status, expires_at, published_at, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$19)
       RETURNING id`,
      [
        companyId,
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
        parsed.status,
        expiresAt,
        publishedAt,
        now,
      ],
    );
    const job = await getCompanyJobOr404(pool, inserted.rows[0].id);
    res.status(201).json(serializeJob(job, now));
  });

  router.get('/:companyId/analytics', requireAuth, async (req, res) => {
    const companyId = parseUuidParam(req.params.companyId);
    await requireMembership(pool, companyId, req.authUser!.id);

    const daysRaw = singleString(req.query.days);
    let days = 30;
    if (daysRaw !== undefined) {
      if (daysRaw === '7' || daysRaw === '30' || daysRaw === '90') days = Number(daysRaw);
      else throw unprocessable([{ path: 'days', message: 'must be one of: 7, 30, 90' }]);
    }

    const now = ctx.now();
    const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const startUtcMs = todayUtcMs - (days - 1) * DAY_MS;
    const endUtcMs = todayUtcMs + DAY_MS;
    const startDay = new Date(startUtcMs).toISOString().slice(0, 10);
    const todayDay = new Date(todayUtcMs).toISOString().slice(0, 10);

    const jobRes = await pool.query(
      `${JOB_SELECT} WHERE j.company_id = $1 AND j.hidden_at IS NULL`,
      [companyId],
    );
    const jobIds = jobRes.rows.map((row) => row.id as string);

    const eventRows = jobIds.length === 0
      ? []
      : (
          await pool.query(
            `SELECT job_id, to_char(day, 'YYYY-MM-DD') AS day, kind, COUNT(*)::int AS count
             FROM job_events
             WHERE job_id = ANY($1::uuid[]) AND day >= $2 AND day <= $3
             GROUP BY job_id, day, kind`,
            [jobIds, startDay, todayDay],
          )
        ).rows;

    const applicationRows = (
      await pool.query(
        `SELECT a.job_id, a.created_at
         FROM applications a JOIN jobs j ON j.id = a.job_id
         WHERE j.company_id = $1 AND j.hidden_at IS NULL AND a.created_at >= $2 AND a.created_at < $3`,
        [companyId, new Date(startUtcMs), new Date(endUtcMs)],
      )
    ).rows;

    const saveRows = (
      await pool.query(
        `SELECT sj.job_id, COUNT(*)::int AS count
         FROM saved_jobs sj JOIN jobs j ON j.id = sj.job_id
         WHERE j.company_id = $1 AND j.hidden_at IS NULL
         GROUP BY sj.job_id`,
        [companyId],
      )
    ).rows;

    const viewsByJob = new Map<string, number>();
    const clicksByJob = new Map<string, number>();
    const viewsByDay = new Map<string, number>();
    const clicksByDay = new Map<string, number>();
    for (const row of eventRows) {
      const count = Number(row.count);
      const target = row.kind === 'view' ? viewsByJob : clicksByJob;
      target.set(row.job_id, (target.get(row.job_id) ?? 0) + count);
      const dayTarget = row.kind === 'view' ? viewsByDay : clicksByDay;
      dayTarget.set(row.day, (dayTarget.get(row.day) ?? 0) + count);
    }
    const appsByJob = new Map<string, number>();
    const appsByDay = new Map<string, number>();
    for (const row of applicationRows) {
      appsByJob.set(row.job_id, (appsByJob.get(row.job_id) ?? 0) + 1);
      const created = row.created_at instanceof Date ? row.created_at : new Date(row.created_at);
      const day = created.toISOString().slice(0, 10);
      appsByDay.set(day, (appsByDay.get(day) ?? 0) + 1);
    }
    const savesByJob = new Map<string, number>();
    for (const row of saveRows) savesByJob.set(row.job_id, Number(row.count));

    const totals = { views: 0, apply_clicks: 0, applications: 0, saves: 0 };
    const jobs = jobRes.rows
      .map((row) => {
        const views = viewsByJob.get(row.id) ?? 0;
        const applyClicks = clicksByJob.get(row.id) ?? 0;
        const applications = appsByJob.get(row.id) ?? 0;
        const saves = savesByJob.get(row.id) ?? 0;
        totals.views += views;
        totals.apply_clicks += applyClicks;
        totals.applications += applications;
        totals.saves += saves;
        return {
          job_id: row.id as string,
          title: row.title as string,
          status: effectiveStatus(row, now),
          views,
          apply_clicks: applyClicks,
          applications,
          saves,
        };
      })
      .sort((a, b) => b.views - a.views || a.title.localeCompare(b.title));

    const series: Array<{ date: string; views: number; apply_clicks: number; applications: number }> = [];
    for (let ms = startUtcMs; ms <= todayUtcMs; ms += DAY_MS) {
      const date = new Date(ms).toISOString().slice(0, 10);
      series.push({
        date,
        views: viewsByDay.get(date) ?? 0,
        apply_clicks: clicksByDay.get(date) ?? 0,
        applications: appsByDay.get(date) ?? 0,
      });
    }

    res.status(200).json({ days, totals, series, jobs });
  });

  router.post('/:companyId/members', requireAuth, async (req, res) => {
    const companyId = parseUuidParam(req.params.companyId);
    await requireMembership(pool, companyId, req.authUser!.id, 'owner');
    const f = new Fields(requireObjectBody(req.body));
    const email = f.string('email', { required: true, email: true, max: 254 })?.toLowerCase();
    const role = f.enumValue('role', ['owner', 'member'] as const) ?? 'member';
    f.throwIfErrors();

    const userRes = await pool.query('SELECT id, email FROM users WHERE lower(email) = $1 AND deleted_at IS NULL', [
      email,
    ]);
    if (userRes.rowCount === 0) throw notFound('No user with that email');
    const target = userRes.rows[0];
    const existing = await pool.query(
      'SELECT 1 FROM company_members WHERE company_id = $1 AND user_id = $2',
      [companyId, target.id],
    );
    if ((existing.rowCount ?? 0) > 0) throw conflict('User is already a member of this company');

    const now = ctx.now();
    const inserted = await pool.query(
      `INSERT INTO company_members (company_id, user_id, role, created_at) VALUES ($1, $2, $3, $4)
       RETURNING user_id, role, created_at`,
      [companyId, target.id, role, now],
    );
    res.status(201).json(serializeMembership({ ...inserted.rows[0], email: target.email }));
  });

  router.get('/:companyId/members', requireAuth, async (req, res) => {
    const companyId = parseUuidParam(req.params.companyId);
    await requireMembership(pool, companyId, req.authUser!.id);
    const result = await pool.query(
      `SELECT cm.user_id, cm.role, cm.created_at, u.email
       FROM company_members cm JOIN users u ON u.id = cm.user_id
       WHERE cm.company_id = $1 ORDER BY cm.created_at ASC, u.email ASC`,
      [companyId],
    );
    res.status(200).json({ data: result.rows.map(serializeMembership) });
  });

  router.delete('/:companyId/members/me', requireAuth, async (req, res) => {
    const companyId = parseUuidParam(req.params.companyId);
    const role = await requireMembership(pool, companyId, req.authUser!.id);
    if (role === 'owner') {
      const owners = await pool.query(
        `SELECT user_id FROM company_members WHERE company_id = $1 AND role = 'owner' FOR UPDATE`,
        [companyId],
      );
      if ((owners.rowCount ?? 0) <= 1) throw conflict('The last owner cannot leave the company');
    }
    await pool.query('DELETE FROM company_members WHERE company_id = $1 AND user_id = $2', [
      companyId,
      req.authUser!.id,
    ]);
    res.status(204).send();
  });

  router.delete('/:companyId/members/:userId', requireAuth, async (req, res) => {
    const companyId = parseUuidParam(req.params.companyId);
    const targetUserId = parseUuidParam(req.params.userId);
    await requireMembership(pool, companyId, req.authUser!.id, 'owner');
    const target = await pool.query(
      'SELECT role FROM company_members WHERE company_id = $1 AND user_id = $2',
      [companyId, targetUserId],
    );
    if (target.rowCount === 0) throw notFound('Member not found');
    if (target.rows[0].role === 'owner') {
      const owners = await pool.query(
        `SELECT user_id FROM company_members WHERE company_id = $1 AND role = 'owner' FOR UPDATE`,
        [companyId],
      );
      if ((owners.rowCount ?? 0) <= 1) throw conflict('The last owner cannot be removed');
    }
    await pool.query('DELETE FROM company_members WHERE company_id = $1 AND user_id = $2', [
      companyId,
      targetUserId,
    ]);
    res.status(204).send();
  });

  router.post('/:companyId/transfer-ownership', requireAuth, async (req, res) => {
    const companyId = parseUuidParam(req.params.companyId);
    await requireMembership(pool, companyId, req.authUser!.id, 'owner');
    const f = new Fields(requireObjectBody(req.body));
    const targetIdRaw = f.string('user_id', { required: true });
    if (targetIdRaw !== undefined) {
      try {
        parseUuidParam(targetIdRaw);
      } catch {
        f.fail('user_id', 'must be a valid UUID');
      }
    }
    f.throwIfErrors();
    const targetUserId = targetIdRaw!.toLowerCase();
    if (targetUserId === req.authUser!.id) {
      f.fail('user_id', 'cannot transfer ownership to yourself');
      f.throwIfErrors();
    }
    const target = await pool.query(
      'SELECT role FROM company_members WHERE company_id = $1 AND user_id = $2',
      [companyId, targetUserId],
    );
    if (target.rowCount === 0) {
      f.fail('user_id', 'must be a current member of the company');
      f.throwIfErrors();
    }

    await withTransaction(pool, async (client) => {
      // Lock owners so the company always keeps at least one owner.
      await client.query(
        `SELECT user_id FROM company_members WHERE company_id = $1 AND role = 'owner' FOR UPDATE`,
        [companyId],
      );
      await client.query(
        `UPDATE company_members SET role = 'member' WHERE company_id = $1 AND user_id = $2`,
        [companyId, req.authUser!.id],
      );
      await client.query(
        `UPDATE company_members SET role = 'owner' WHERE company_id = $1 AND user_id = $2`,
        [companyId, targetUserId],
      );
    });
    res.status(204).send();
  });

  return router;
}
