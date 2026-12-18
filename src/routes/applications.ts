import { Router } from 'express';
import type { AppContext } from '../context.js';
import { conflict, notFound } from '../errors.js';
import { getApplicationOr404, getMembership } from '../helpers.js';
import { requireAuth } from '../middleware.js';
import { serializeApplication } from '../serializers.js';
import { Fields, parseUuidParam, requireObjectBody } from '../validation.js';

export function applicationsRouter(ctx: AppContext): Router {
  const router = Router();
  const { pool } = ctx;

  router.use(requireAuth);

  router.post('/:applicationId/withdraw', async (req, res) => {
    const applicationId = parseUuidParam(req.params.applicationId);
    const row = await getApplicationOr404(pool, applicationId);
    if (row.applicant_id !== req.authUser!.id) throw notFound('Application not found');
    if (row.status !== 'submitted') throw conflict('Only submitted applications can be withdrawn');
    const now = ctx.now();
    await pool.query(
      `UPDATE applications SET status = 'withdrawn', updated_at = $1 WHERE id = $2`,
      [now, applicationId],
    );
    const updated = await getApplicationOr404(pool, applicationId);
    res.status(200).json(serializeApplication(updated, now));
  });

  router.get('/:applicationId', async (req, res) => {
    const applicationId = parseUuidParam(req.params.applicationId);
    const row = await getApplicationOr404(pool, applicationId);
    const userId = req.authUser!.id;
    if (row.applicant_id !== userId) {
      const role = await getMembership(pool, row.job_company_id, userId);
      if (!role) throw notFound('Application not found');
      if (row.job_hidden_at !== null) throw notFound('Application not found');
    }
    res.status(200).json(serializeApplication(row, ctx.now()));
  });

  router.patch('/:applicationId', async (req, res) => {
    const applicationId = parseUuidParam(req.params.applicationId);
    const row = await getApplicationOr404(pool, applicationId);
    const role = await getMembership(pool, row.job_company_id, req.authUser!.id);
    if (!role) throw notFound('Application not found');
    if (row.job_hidden_at !== null) throw notFound('Application not found');

    const f = new Fields(requireObjectBody(req.body));
    const status = f.enumValue('status', ['rejected', 'hired'] as const, { required: true });
    f.throwIfErrors();
    if (row.status !== 'submitted') throw conflict('Only submitted applications can be updated');

    const now = ctx.now();
    await pool.query('UPDATE applications SET status = $1, updated_at = $2 WHERE id = $3', [
      status,
      now,
      applicationId,
    ]);
    const updated = await getApplicationOr404(pool, applicationId);
    res.status(200).json(serializeApplication(updated, now));
  });

  return router;
}
