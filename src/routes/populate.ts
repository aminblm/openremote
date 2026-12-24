import { Router } from 'express';
import type { AppContext } from '../context.js';
import { requireAdmin } from '../middleware.js';
import { runPopulateImport } from '../populate-importer.js';

export function populateRouter(ctx: AppContext): Router {
  const router = Router();

  router.use(requireAdmin);

  router.post('/', async (req, res) => {
    const summary = await runPopulateImport({
      pool: ctx.pool,
      sourceUrls: ctx.config.populateSourceUrls,
      defaultJobTtlDays: ctx.config.defaultJobTtlDays,
      fetchImpl: ctx.fetchImpl,
      now: ctx.now(),
      ownerUserId: req.authUser!.id,
    });
    res.status(200).json(summary);
  });

  return router;
}
