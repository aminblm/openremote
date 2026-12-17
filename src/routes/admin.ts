import { Router } from 'express';
import type { AppContext } from '../context.js';
import { withTransaction } from '../db.js';
import { conflict, notFound, unprocessable } from '../errors.js';
import { REPORT_SELECT, getCompanyJobOr404 } from '../helpers.js';
import { requireAdmin } from '../middleware.js';
import { serializeAdminUser, serializeJob, serializeReport } from '../serializers.js';
import { Fields, parseUuidParam, requireObjectBody } from '../validation.js';

const REPORT_STATUSES = ['open', 'resolved', 'dismissed'] as const;

export function adminRouter(ctx: AppContext): Router {
  const router = Router();
  const { pool } = ctx;

  router.use(requireAdmin);

  async function fetchReport(reportId: string): Promise<Record<string, any>> {
    const result = await pool.query(`${REPORT_SELECT} WHERE r.id = $1`, [reportId]);
    if (result.rowCount === 0) throw notFound('Report not found');
    return result.rows[0];
  }

  router.get('/reports', async (req, res) => {
    const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'open';
    if (statusRaw !== 'all' && !REPORT_STATUSES.includes(statusRaw as (typeof REPORT_STATUSES)[number])) {
      throw unprocessable([
        { path: 'status', message: `must be one of: ${REPORT_STATUSES.join(', ')}, all` },
      ]);
    }
    const result =
      statusRaw === 'all'
        ? await pool.query(`${REPORT_SELECT} ORDER BY r.created_at DESC, r.id DESC`)
        : await pool.query(`${REPORT_SELECT} WHERE r.status = $1 ORDER BY r.created_at DESC, r.id DESC`, [statusRaw]);
    res.status(200).json({ data: result.rows.map(serializeReport) });
  });

  router.patch('/reports/:reportId', async (req, res) => {
    const reportId = parseUuidParam(req.params.reportId);
    const f = new Fields(requireObjectBody(req.body));
    const status = f.enumValue('status', ['resolved', 'dismissed'] as const, { required: true });
    f.throwIfErrors();

    const existing = await pool.query('SELECT id, status FROM reports WHERE id = $1', [reportId]);
    if (existing.rowCount === 0) throw notFound('Report not found');
    if (existing.rows[0].status !== 'open') throw conflict('Report is already closed');

    const now = ctx.now();
    await pool.query('UPDATE reports SET status = $1, resolved_at = $2, resolved_by = $3 WHERE id = $4', [
      status,
      now,
      req.authUser!.id,
      reportId,
    ]);
    const row = await fetchReport(reportId);
    res.status(200).json(serializeReport(row));
  });

  router.post('/jobs/:jobId/hide', async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    await getCompanyJobOr404(pool, jobId);
    const now = ctx.now();
    await pool.query('UPDATE jobs SET hidden_at = COALESCE(hidden_at, $1), updated_at = $1 WHERE id = $2', [
      now,
      jobId,
    ]);
    const row = await getCompanyJobOr404(pool, jobId);
    res.status(200).json(serializeJob(row, now));
  });

  router.post('/jobs/:jobId/restore', async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    await getCompanyJobOr404(pool, jobId);
    const now = ctx.now();
    await pool.query('UPDATE jobs SET hidden_at = NULL, updated_at = $1 WHERE id = $2', [now, jobId]);
    const row = await getCompanyJobOr404(pool, jobId);
    res.status(200).json(serializeJob(row, now));
  });

  router.post('/users/:userId/suspend', async (req, res) => {
    const userId = parseUuidParam(req.params.userId);
    if (userId === req.authUser!.id) {
      throw unprocessable([{ path: 'user_id', message: 'You cannot suspend yourself' }]);
    }
    const now = ctx.now();
    const updated = await withTransaction(pool, async (client) => {
      const result = await client.query(
        `UPDATE users SET suspended_at = COALESCE(suspended_at, $1), updated_at = $1
         WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
        [now, userId],
      );
      if (result.rowCount === 0) throw notFound('User not found');
      await client.query('UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL', [
        now,
        userId,
      ]);
      await client.query('UPDATE api_tokens SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL', [
        now,
        userId,
      ]);
      return result.rows[0];
    });
    res.status(200).json(serializeAdminUser(updated));
  });

  router.post('/users/:userId/unsuspend', async (req, res) => {
    const userId = parseUuidParam(req.params.userId);
    const now = ctx.now();
    const result = await pool.query(
      `UPDATE users SET suspended_at = NULL, updated_at = $1
       WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
      [now, userId],
    );
    if (result.rowCount === 0) throw notFound('User not found');
    res.status(200).json(serializeAdminUser(result.rows[0]));
  });

  return router;
}
