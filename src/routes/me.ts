import { Router } from 'express';
import type { AppContext } from '../context.js';
import { withTransaction } from '../db.js';
import { conflict, forbidden, notFound } from '../errors.js';
import { APPLICATION_SELECT, SUSPENDED_COMPANY_FILTER, getCompanyJobOr404 } from '../helpers.js';
import { requireAuth } from '../middleware.js';
import { generateToken, hashToken, verifyPassword } from '../security.js';
import {
  iso,
  serializeApplication,
  serializeCandidateProfile,
  serializeCompany,
  serializeJob,
  serializeUser,
} from '../serializers.js';
import { Fields, parseUuidParam, requireObjectBody } from '../validation.js';

function optionalText(f: Fields, key: string, max: number): string | null {
  const raw = f.raw(key);
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    f.fail(key, 'must be a string');
    return null;
  }
  const value = raw.trim();
  if (value.length === 0) return null;
  if (value.length > max) {
    f.fail(key, `must be at most ${max} characters`);
    return null;
  }
  return value;
}

function optionalHttpUrl(f: Fields, key: string): string | null {
  const raw = f.raw(key);
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    f.fail(key, 'must be a string');
    return null;
  }
  const value = raw.trim();
  if (value.length === 0) return null;
  if (value.length > 2048) {
    f.fail(key, 'must be at most 2048 characters');
    return null;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      f.fail(key, 'must be a valid http(s) URL');
      return null;
    }
  } catch {
    f.fail(key, 'must be a valid http(s) URL');
    return null;
  }
  return value;
}

export function meRouter(ctx: AppContext): Router {
  const router = Router();
  const { pool } = ctx;

  router.use(requireAuth);

  router.get('/', async (req, res) => {
    const result = await pool.query('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [req.authUser!.id]);
    if (result.rowCount === 0) throw notFound('User not found');
    res.status(200).json(serializeUser(result.rows[0]));
  });

  router.delete('/', async (req, res) => {
    const f = new Fields(requireObjectBody(req.body));
    const password = f.string('password', { required: true, max: 200, trim: false });
    f.throwIfErrors();

    const userId = req.authUser!.id;
    const userRes = await pool.query('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [userId]);
    if (userRes.rowCount === 0) throw notFound('User not found');
    const ok = await verifyPassword(password!, userRes.rows[0].password_hash);
    if (!ok) throw forbidden('Password confirmation failed');

    const soleOwnerships = await pool.query(
      `SELECT c.id, c.name FROM companies c
       JOIN company_members cm ON cm.company_id = c.id AND cm.user_id = $1 AND cm.role = 'owner'
       WHERE NOT EXISTS (
         SELECT 1 FROM company_members other
         WHERE other.company_id = c.id AND other.role = 'owner' AND other.user_id <> $1
       )`,
      [userId],
    );
    if ((soleOwnerships.rowCount ?? 0) > 0) {
      throw conflict('Transfer ownership or delete the companies you solely own before deleting your account');
    }

    const now = ctx.now();
    await withTransaction(pool, async (client) => {
      await client.query(
        `UPDATE users
         SET email = $1, password_hash = NULL, is_admin = false, verified_at = NULL,
             suspended_at = NULL, deleted_at = $2, updated_at = $2
         WHERE id = $3`,
        [`deleted-${userId}@openremote.invalid`, now, userId],
      );
      await client.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM api_tokens WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM email_tokens WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM saved_jobs WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM candidate_profiles WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM applications WHERE applicant_id = $1', [userId]);
      await client.query('DELETE FROM company_members WHERE user_id = $1', [userId]);
    });
    res.status(204).send();
  });

  router.get('/companies', async (req, res) => {
    const result = await pool.query(
      `SELECT c.*, cm.role
       FROM company_members cm JOIN companies c ON c.id = cm.company_id
       WHERE cm.user_id = $1
       ORDER BY lower(c.name) ASC, c.name ASC, c.id ASC`,
      [req.authUser!.id],
    );
    res.status(200).json({
      data: result.rows.map((row) => ({ ...serializeCompany(row), role: row.role as 'owner' | 'member' })),
    });
  });

  router.get('/candidate-profile', async (req, res) => {
    const result = await pool.query('SELECT * FROM candidate_profiles WHERE user_id = $1', [
      req.authUser!.id,
    ]);
    if (result.rowCount === 0) throw notFound('Candidate profile not found');
    res.status(200).json(serializeCandidateProfile(result.rows[0]));
  });

  router.put('/candidate-profile', async (req, res) => {
    const f = new Fields(requireObjectBody(req.body));
    const displayName = f.string('display_name', { required: true, max: 120 });
    const headline = optionalText(f, 'headline', 160);
    const summary = optionalText(f, 'summary', 5000);
    const websiteUrl = optionalHttpUrl(f, 'website_url');
    const linkedinUrl = optionalHttpUrl(f, 'linkedin_url');
    const githubUrl = optionalHttpUrl(f, 'github_url');
    let skills: string[] = [];
    if (f.has('skills') && !f.isNull('skills')) {
      skills = f.stringArray('skills', {
        maxItems: 50,
        itemMaxLength: 50,
        lowercase: false,
        dedupeCaseInsensitive: true,
      }) ?? [];
    }
    f.throwIfErrors();

    const now = ctx.now();
    const result = await pool.query(
      `INSERT INTO candidate_profiles
         (user_id, display_name, headline, summary, skills, website_url, linkedin_url, github_url, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
       ON CONFLICT (user_id) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         headline = EXCLUDED.headline,
         summary = EXCLUDED.summary,
         skills = EXCLUDED.skills,
         website_url = EXCLUDED.website_url,
         linkedin_url = EXCLUDED.linkedin_url,
         github_url = EXCLUDED.github_url,
         updated_at = EXCLUDED.updated_at
       RETURNING *`,
      [
        req.authUser!.id,
        displayName,
        headline,
        summary,
        skills,
        websiteUrl,
        linkedinUrl,
        githubUrl,
        now,
      ],
    );
    res.status(200).json(serializeCandidateProfile(result.rows[0]));
  });

  router.get('/applications', async (req, res) => {
    const now = ctx.now();
    const result = await pool.query(
      `${APPLICATION_SELECT} WHERE a.applicant_id = $1 ORDER BY a.created_at DESC, a.id DESC`,
      [req.authUser!.id],
    );
    res.status(200).json({ data: result.rows.map((row) => serializeApplication(row, now)) });
  });

  router.get('/api-tokens', async (req, res) => {
    const result = await pool.query(
      `SELECT id, name, token_prefix, last_used_at, created_at FROM api_tokens
       WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC, id DESC`,
      [req.authUser!.id],
    );
    res.status(200).json({
      data: result.rows.map((row) => ({
        id: row.id,
        name: row.name,
        token_prefix: row.token_prefix,
        last_used_at: iso(row.last_used_at),
        created_at: iso(row.created_at)!,
      })),
    });
  });

  router.post('/api-tokens', async (req, res) => {
    const f = new Fields(requireObjectBody(req.body));
    const name = f.string('name', { required: true, max: 80 });
    f.throwIfErrors();

    const token = generateToken('or_');
    const tokenPrefix = token.slice(0, 11);
    const now = ctx.now();
    const inserted = await pool.query(
      `INSERT INTO api_tokens (user_id, name, token_hash, token_prefix, created_at)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, name, token_prefix, created_at`,
      [req.authUser!.id, name, hashToken(token), tokenPrefix, now],
    );
    const row = inserted.rows[0];
    res.status(201).json({
      id: row.id,
      name: row.name,
      token_prefix: row.token_prefix,
      token,
      created_at: iso(row.created_at)!,
    });
  });

  router.delete('/api-tokens/:tokenId', async (req, res) => {
    const tokenId = parseUuidParam(req.params.tokenId);
    const now = ctx.now();
    const result = await pool.query(
      `UPDATE api_tokens SET revoked_at = COALESCE(revoked_at, $1)
       WHERE id = $2 AND user_id = $3 RETURNING id`,
      [now, tokenId, req.authUser!.id],
    );
    if (result.rowCount === 0) throw notFound('API token not found');
    res.status(204).send();
  });

  router.get('/saved-jobs', async (req, res) => {
    const now = ctx.now();
    const result = await pool.query(
      `SELECT j.*, c.name AS company_name, c.website AS company_website, c.logo_url AS company_logo_url,
              EXISTS (
                SELECT 1 FROM company_members scm JOIN users su ON su.id = scm.user_id
                WHERE scm.company_id = j.company_id AND su.suspended_at IS NOT NULL
              ) AS company_suspended
       FROM saved_jobs sj
       JOIN jobs j ON j.id = sj.job_id
       JOIN companies c ON c.id = j.company_id
       WHERE sj.user_id = $1 AND j.hidden_at IS NULL AND j.status <> 'draft' AND ${SUSPENDED_COMPANY_FILTER}
       ORDER BY sj.created_at DESC, j.id DESC`,
      [req.authUser!.id],
    );
    res.status(200).json({ data: result.rows.map((row) => serializeJob(row, now)) });
  });

  router.put('/saved-jobs/:jobId', async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    const job = await getCompanyJobOr404(pool, jobId);
    if (job.hidden_at !== null || job.status === 'draft' || job.company_suspended) throw notFound('Job not found');
    const now = ctx.now();
    await pool.query(
      `INSERT INTO saved_jobs (user_id, job_id, created_at) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, job_id) DO NOTHING`,
      [req.authUser!.id, jobId, now],
    );
    res.status(204).send();
  });

  router.delete('/saved-jobs/:jobId', async (req, res) => {
    const jobId = parseUuidParam(req.params.jobId);
    await pool.query('DELETE FROM saved_jobs WHERE user_id = $1 AND job_id = $2', [req.authUser!.id, jobId]);
    res.status(204).send();
  });

  return router;
}
