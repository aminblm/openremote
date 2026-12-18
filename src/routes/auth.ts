import { Router } from 'express';
import type { AppContext } from '../context.js';
import { withTransaction } from '../db.js';
import { badRequest, conflict, forbidden, unauthorized } from '../errors.js';
import { requireAuth } from '../middleware.js';
import { hashPassword, hashToken, verifyPassword } from '../security.js';
import { serializeUser } from '../serializers.js';
import { createEmailToken, createSession } from '../sessions.js';
import { Fields, requireObjectBody } from '../validation.js';

export function authRouter(ctx: AppContext): Router {
  const router = Router();
  const { pool, config, mailer } = ctx;

  async function sendSafely(to: string, subject: string, text: string): Promise<void> {
    try {
      await mailer.send({ to, subject, text });
    } catch (error) {
      // Mail delivery problems never break account flows.
      // eslint-disable-next-line no-console
      console.error('[mail] failed to send message', error);
    }
  }

  function verifyEmailText(token: string): string {
    const link = `${config.appUrl}/verify-email?token=${encodeURIComponent(token)}`;
    return `Welcome to openremote!\n\nVerify your email address:\n${link}\n\nVerification token: ${token}\n\nThis link and token expire in ${Math.round(config.verifyTokenTtlSeconds / 3600)} hour(s).`;
  }

  function resetPasswordText(token: string): string {
    const link = `${config.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
    return `A password reset was requested for your openremote account.\n\nChoose a new password:\n${link}\n\nReset token: ${token}\n\nIf you did not request this, you can ignore this email.`;
  }

  router.post('/register', async (req, res) => {
    const f = new Fields(requireObjectBody(req.body));
    const email = f.string('email', { required: true, email: true, max: 254 })?.toLowerCase();
    const password = f.string('password', { required: true, min: 8, max: 200, trim: false });
    f.throwIfErrors();

    const existing = await pool.query('SELECT id FROM users WHERE lower(email) = $1 AND deleted_at IS NULL', [email]);
    if ((existing.rowCount ?? 0) > 0) throw conflict('Email already registered');

    const passwordHash = await hashPassword(password!);
    const now = ctx.now();
    let created: {
      user: Record<string, any>;
      tokens: Awaited<ReturnType<typeof createSession>>['tokens'];
      verifyToken: string;
    };
    try {
      created = await withTransaction(pool, async (client) => {
        const userRes = await client.query(
          `INSERT INTO users (email, password_hash, created_at, updated_at) VALUES ($1, $2, $3, $3) RETURNING *`,
          [email, passwordHash, now],
        );
        const user = userRes.rows[0];
        const session = await createSession(client, user.id, config, now);
        const verifyToken = await createEmailToken(client, user.id, 'verify', config.verifyTokenTtlSeconds, now);
        return { user, tokens: session.tokens, verifyToken };
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw conflict('Email already registered');
      throw error;
    }

    await sendSafely(email!, 'Verify your openremote email', verifyEmailText(created.verifyToken));

    res.status(201).json({ user: serializeUser(created.user), tokens: created.tokens });
  });

  router.post('/login', async (req, res) => {
    const f = new Fields(requireObjectBody(req.body));
    const email = f.string('email', { required: true, email: true, max: 254 })?.toLowerCase();
    const password = f.string('password', { required: true, max: 200, trim: false });
    f.throwIfErrors();

    const userRes = await pool.query(
      'SELECT * FROM users WHERE lower(email) = $1 AND deleted_at IS NULL',
      [email],
    );
    const user = userRes.rows[0];
    const ok = await verifyPassword(password!, user?.password_hash ?? null);
    if (!user || !ok) throw unauthorized('Invalid email or password');
    if (user.suspended_at !== null) throw forbidden('Account is suspended');

    const now = ctx.now();
    const session = await createSession(pool, user.id, config, now);
    res.status(200).json({ user: serializeUser(user), tokens: session.tokens });
  });

  router.post('/refresh', async (req, res) => {
    const f = new Fields(requireObjectBody(req.body));
    const refreshToken = f.string('refresh_token', { required: true, trim: false });
    f.throwIfErrors();

    const now = ctx.now();
    const tokenHash = hashToken(refreshToken!);
    const sessionRes = await pool.query(
      `SELECT s.*, u.id AS uid, u.email, u.is_admin, u.verified_at, u.suspended_at, u.deleted_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.refresh_token_hash = $1`,
      [tokenHash],
    );
    const row = sessionRes.rows[0];
    if (!row || row.revoked_at !== null || new Date(row.refresh_expires_at).getTime() <= now.getTime()) {
      throw unauthorized('Invalid or expired refresh token');
    }
    if (row.deleted_at !== null) throw unauthorized('Invalid or expired refresh token');
    if (row.suspended_at !== null) throw forbidden('Account is suspended');

    const { tokens } = await withTransaction(pool, async (client) => {
      await client.query('UPDATE sessions SET revoked_at = $1 WHERE id = $2 AND revoked_at IS NULL', [now, row.id]);
      return createSession(client, row.uid, config, now);
    });
    res.status(200).json({
      user: serializeUser({
        id: row.uid,
        email: row.email,
        is_admin: row.is_admin,
        verified_at: row.verified_at,
        created_at: row.created_at,
      }),
      tokens,
    });
  });

  router.post('/logout', requireAuth, async (req, res) => {
    const now = ctx.now();
    if (req.authUser?.sessionId) {
      await pool.query('UPDATE sessions SET revoked_at = $1 WHERE id = $2 AND revoked_at IS NULL', [
        now,
        req.authUser.sessionId,
      ]);
    }
    res.status(204).send();
  });

  router.post('/verify-email', async (req, res) => {
    const f = new Fields(requireObjectBody(req.body));
    const token = f.string('token', { required: true, trim: false });
    f.throwIfErrors();

    const now = ctx.now();
    const tokenRes = await pool.query(
      `SELECT et.*, u.deleted_at FROM email_tokens et JOIN users u ON u.id = et.user_id
       WHERE et.token_hash = $1 AND et.purpose = 'verify'`,
      [hashToken(token!)],
    );
    const row = tokenRes.rows[0];
    if (
      !row ||
      row.consumed_at !== null ||
      new Date(row.expires_at).getTime() <= now.getTime() ||
      row.deleted_at !== null
    ) {
      throw badRequest('Invalid or expired token');
    }

    await withTransaction(pool, async (client) => {
      await client.query('UPDATE email_tokens SET consumed_at = $1 WHERE id = $2', [now, row.id]);
      await client.query(
        'UPDATE users SET verified_at = COALESCE(verified_at, $1), updated_at = $1 WHERE id = $2',
        [now, row.user_id],
      );
    });
    res.status(200).json({ verified: true });
  });

  router.post('/verify-email/resend', requireAuth, async (req, res) => {
    const now = ctx.now();
    const userRes = await pool.query(
      'SELECT id, email, verified_at FROM users WHERE id = $1 AND deleted_at IS NULL',
      [req.authUser!.id],
    );
    const user = userRes.rows[0];
    if (user && user.verified_at === null) {
      const token = await withTransaction(pool, async (client) => {
        await client.query(
          `UPDATE email_tokens SET consumed_at = $1
           WHERE user_id = $2 AND purpose = 'verify' AND consumed_at IS NULL`,
          [now, user.id],
        );
        return createEmailToken(client, user.id, 'verify', config.verifyTokenTtlSeconds, now);
      });
      await sendSafely(user.email, 'Verify your openremote email', verifyEmailText(token));
    }
    res.status(202).json({ accepted: true });
  });

  router.post('/password-reset/request', async (req, res) => {
    const f = new Fields(requireObjectBody(req.body));
    const email = f.string('email', { required: true, email: true, max: 254 })?.toLowerCase();
    f.throwIfErrors();

    const userRes = await pool.query(
      'SELECT id, email FROM users WHERE lower(email) = $1 AND deleted_at IS NULL',
      [email],
    );
    const user = userRes.rows[0];
    if (user) {
      const now = ctx.now();
      const token = await createEmailToken(pool, user.id, 'reset', config.resetTokenTtlSeconds, now);
      await sendSafely(user.email, 'Reset your openremote password', resetPasswordText(token));
    }
    res.status(202).json({ accepted: true });
  });

  router.post('/password-reset/confirm', async (req, res) => {
    const f = new Fields(requireObjectBody(req.body));
    const token = f.string('token', { required: true, trim: false });
    const newPassword = f.string('new_password', { required: true, min: 8, max: 200, trim: false });
    f.throwIfErrors();

    const now = ctx.now();
    const tokenRes = await pool.query(
      `SELECT et.*, u.deleted_at FROM email_tokens et JOIN users u ON u.id = et.user_id
       WHERE et.token_hash = $1 AND et.purpose = 'reset'`,
      [hashToken(token!)],
    );
    const row = tokenRes.rows[0];
    if (
      !row ||
      row.consumed_at !== null ||
      new Date(row.expires_at).getTime() <= now.getTime() ||
      row.deleted_at !== null
    ) {
      throw badRequest('Invalid or expired token');
    }

    const passwordHash = await hashPassword(newPassword!);
    await withTransaction(pool, async (client) => {
      await client.query(
        `UPDATE email_tokens SET consumed_at = $1
         WHERE user_id = $2 AND purpose = 'reset' AND consumed_at IS NULL`,
        [now, row.user_id],
      );
      await client.query('UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3', [
        passwordHash,
        now,
        row.user_id,
      ]);
      await client.query('UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL', [
        now,
        row.user_id,
      ]);
    });
    res.status(200).json({ reset: true });
  });

  return router;
}
