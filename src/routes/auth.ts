import { randomInt } from 'node:crypto';
import { Router } from 'express';
import type { AppContext } from '../context.js';
import { withTransaction } from '../db.js';
import {
  HttpError,
  badRequest,
  conflict,
  forbidden,
  serviceUnavailable,
  tooManyRequests,
  unauthorized,
} from '../errors.js';
import { requireAuth } from '../middleware.js';
import { generateToken, hashPassword, hashToken, verifyPassword } from '../security.js';
import { serializeUser } from '../serializers.js';
import { createEmailToken, createSession, type TokenPair } from '../sessions.js';
import { Fields, requireObjectBody } from '../validation.js';

const OTP_MAX_ATTEMPTS = 5;

type OtpPurpose = 'signup' | 'login';

function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

function otpSubject(purpose: OtpPurpose): string {
  return purpose === 'signup' ? 'Verify your openremote email' : 'Your openremote sign-in code';
}

function expiryPhrase(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) {
    const minutes = seconds / 60;
    return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  }
  return `${seconds} second${seconds === 1 ? '' : 's'}`;
}

function otpText(code: string, ttlSeconds: number): string {
  return `Your openremote verification code is:\n\n${code}\n\nThis code expires in ${expiryPhrase(ttlSeconds)}. If you did not request it, ignore this email.`;
}

export function authRouter(ctx: AppContext): Router {
  const router = Router();
  const { pool, config, mailer } = ctx;

  async function sendSafely(to: string, subject: string, text: string): Promise<void> {
    try {
      await mailer.send({ to, subject, text });
    } catch (error) {
      // Password reset stays non-blocking when mail delivery fails.
      // eslint-disable-next-line no-console
      console.error('[mail] failed to send message', error);
    }
  }

  async function sendOtpMail(to: string, purpose: OtpPurpose, code: string): Promise<void> {
    try {
      await mailer.send({ to, subject: otpSubject(purpose), text: otpText(code, config.otpTtlSeconds) });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[mail] failed to send message', error);
      throw serviceUnavailable('Could not send verification email. Please try again.');
    }
  }

  async function cooldownRetrySeconds(email: string, purpose: OtpPurpose, now: Date): Promise<number | null> {
    const cooldownMs = config.otpResendCooldownSeconds * 1000;
    if (cooldownMs <= 0) return null;
    const result = await pool.query(
      `SELECT last_sent_at FROM otp_challenges
       WHERE lower(email) = $1 AND purpose = $2
       ORDER BY last_sent_at DESC LIMIT 1`,
      [email, purpose],
    );
    const lastSentAt = result.rows[0]?.last_sent_at;
    if (!lastSentAt) return null;
    const elapsed = now.getTime() - new Date(lastSentAt).getTime();
    if (elapsed >= cooldownMs) return null;
    return Math.max(1, Math.ceil((cooldownMs - Math.max(0, elapsed)) / 1000));
  }

  async function assertNotCoolingDown(email: string, purpose: OtpPurpose, now: Date): Promise<void> {
    const retryAfterSeconds = await cooldownRetrySeconds(email, purpose, now);
    if (retryAfterSeconds !== null) {
      throw tooManyRequests('Please wait before requesting another verification code.', retryAfterSeconds);
    }
  }

  async function issueOtpChallenge(input: {
    email: string;
    purpose: OtpPurpose;
    now: Date;
    userId?: string | null;
    passwordHash?: string | null;
  }): Promise<{ challengeToken: string; expiresAt: Date }> {
    await assertNotCoolingDown(input.email, input.purpose, input.now);
    const challengeToken = generateToken('orc_');
    const challengeTokenHash = hashToken(challengeToken);
    const code = generateOtpCode();
    const codeHash = await hashPassword(code);
    const expiresAt = new Date(input.now.getTime() + config.otpTtlSeconds * 1000);
    const inserted = await pool.query(
      `INSERT INTO otp_challenges
        (challenge_token_hash, purpose, email, user_id, password_hash, code_hash, expires_at, last_sent_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
       RETURNING id`,
      [
        challengeTokenHash,
        input.purpose,
        input.email,
        input.userId ?? null,
        input.passwordHash ?? null,
        codeHash,
        expiresAt,
        input.now,
      ],
    );
    const challengeId = inserted.rows[0].id as string;
    try {
      await sendOtpMail(input.email, input.purpose, code);
    } catch (error) {
      await pool.query('DELETE FROM otp_challenges WHERE id = $1', [challengeId]).catch(() => undefined);
      throw error;
    }
    await pool.query(
      `UPDATE otp_challenges SET invalidated_at = $1
       WHERE lower(email) = $2 AND purpose = $3 AND id <> $4
         AND consumed_at IS NULL AND invalidated_at IS NULL`,
      [input.now, input.email, input.purpose, challengeId],
    );
    return { challengeToken, expiresAt };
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
    const { challengeToken, expiresAt } = await issueOtpChallenge({
      email: email!,
      purpose: 'signup',
      passwordHash,
      now,
    });
    res.status(202).json({
      otp_required: true,
      challenge_token: challengeToken,
      expires_at: expiresAt.toISOString(),
    });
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
    const { challengeToken, expiresAt } = await issueOtpChallenge({
      email: user.email.toLowerCase(),
      purpose: 'login',
      userId: user.id,
      now,
    });
    res.status(202).json({
      otp_required: true,
      challenge_token: challengeToken,
      expires_at: expiresAt.toISOString(),
    });
  });

  type VerifyOutcome =
    | { ok: true; user: Record<string, any>; tokens: TokenPair }
    | { ok: false; error: HttpError };

  router.post('/otp/verify', async (req, res) => {
    const f = new Fields(requireObjectBody(req.body));
    const challengeToken = f.string('challenge_token', { required: true, trim: false });
    const code = f.string('code', {
      required: true,
      pattern: /^\d{6}$/,
      patternMessage: 'Code must be 6 digits',
      trim: false,
    });
    f.throwIfErrors();

    const now = ctx.now();
    let outcome: VerifyOutcome;
    try {
      outcome = await withTransaction<VerifyOutcome>(pool, async (client) => {
        const rowRes = await client.query(
          'SELECT * FROM otp_challenges WHERE challenge_token_hash = $1 FOR UPDATE',
          [hashToken(challengeToken!)],
        );
        const challenge = rowRes.rows[0];
        const expired =
          challenge && new Date(challenge.expires_at).getTime() <= now.getTime();
        if (
          !challenge ||
          challenge.consumed_at !== null ||
          challenge.invalidated_at !== null ||
          expired
        ) {
          if (challenge && challenge.attempts >= OTP_MAX_ATTEMPTS) {
            return { ok: false, error: badRequest('Too many attempts. Start over to get a new code.') };
          }
          return { ok: false, error: badRequest('Verification code is invalid or expired.') };
        }
        if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
          return { ok: false, error: badRequest('Too many attempts. Start over to get a new code.') };
        }

        const valid = await verifyPassword(code!, challenge.code_hash);
        if (!valid) {
          const attempts = (challenge.attempts as number) + 1;
          const exhausted = attempts >= OTP_MAX_ATTEMPTS;
          await client.query(
            `UPDATE otp_challenges
             SET attempts = $1,
                 invalidated_at = CASE WHEN $2 THEN $3 ELSE invalidated_at END
             WHERE id = $4`,
            [attempts, exhausted, now, challenge.id],
          );
          if (exhausted) {
            return { ok: false, error: badRequest('Too many attempts. Start over to get a new code.') };
          }
          const remaining = OTP_MAX_ATTEMPTS - attempts;
          return {
            ok: false,
            error: badRequest(`Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`),
          };
        }

        let userRow: Record<string, any>;
        if (challenge.purpose === 'signup') {
          const existing = await client.query(
            'SELECT id FROM users WHERE lower(email) = $1 AND deleted_at IS NULL',
            [challenge.email],
          );
          if ((existing.rowCount ?? 0) > 0) {
            return { ok: false, error: conflict('Email already registered') };
          }
          if (!challenge.password_hash) {
            return { ok: false, error: badRequest('Verification code is invalid or expired.') };
          }
          const inserted = await client.query(
            `INSERT INTO users (email, password_hash, verified_at, created_at, updated_at)
             VALUES ($1, $2, $3, $3, $3) RETURNING *`,
            [challenge.email, challenge.password_hash, now],
          );
          userRow = inserted.rows[0];
        } else {
          const userRes = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [
            challenge.user_id,
          ]);
          const user = userRes.rows[0];
          if (!user || user.deleted_at !== null) {
            return { ok: false, error: unauthorized('Account is no longer available') };
          }
          if (user.suspended_at !== null) {
            return { ok: false, error: forbidden('Account is suspended') };
          }
          if (user.verified_at === null) {
            const updated = await client.query(
              'UPDATE users SET verified_at = $1, updated_at = $1 WHERE id = $2 RETURNING *',
              [now, user.id],
            );
            userRow = updated.rows[0];
          } else {
            userRow = user;
          }
        }

        await client.query('UPDATE otp_challenges SET consumed_at = $1 WHERE id = $2', [
          now,
          challenge.id,
        ]);
        const session = await createSession(client, userRow.id, config, now);
        return { ok: true, user: userRow, tokens: session.tokens };
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw conflict('Email already registered');
      throw error;
    }

    if (!outcome.ok) throw outcome.error;
    res.status(200).json({ user: serializeUser(outcome.user), tokens: outcome.tokens });
  });

  router.post('/otp/resend', async (req, res) => {
    const f = new Fields(requireObjectBody(req.body));
    const challengeToken = f.string('challenge_token', { required: true, trim: false });
    f.throwIfErrors();

    const now = ctx.now();
    const rowRes = await pool.query(
      'SELECT * FROM otp_challenges WHERE challenge_token_hash = $1',
      [hashToken(challengeToken!)],
    );
    const challenge = rowRes.rows[0];
    const expired = challenge && new Date(challenge.expires_at).getTime() <= now.getTime();
    if (
      !challenge ||
      challenge.consumed_at !== null ||
      challenge.invalidated_at !== null ||
      expired
    ) {
      if (challenge && challenge.attempts >= OTP_MAX_ATTEMPTS) {
        throw badRequest('Too many attempts. Start over to get a new code.');
      }
      throw badRequest('Verification code is invalid or expired.');
    }
    if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
      throw badRequest('Too many attempts. Start over to get a new code.');
    }

    if (challenge.purpose === 'login') {
      const userRes = await pool.query('SELECT id, deleted_at, suspended_at FROM users WHERE id = $1', [
        challenge.user_id,
      ]);
      const user = userRes.rows[0];
      if (!user || user.deleted_at !== null) throw unauthorized('Account is no longer available');
      if (user.suspended_at !== null) throw forbidden('Account is suspended');
    } else {
      const existing = await pool.query(
        'SELECT id FROM users WHERE lower(email) = $1 AND deleted_at IS NULL',
        [challenge.email],
      );
      if ((existing.rowCount ?? 0) > 0) throw conflict('Email already registered');
    }

    await assertNotCoolingDown(challenge.email, challenge.purpose, now);

    const code = generateOtpCode();
    const codeHash = await hashPassword(code);
    const expiresAt = new Date(now.getTime() + config.otpTtlSeconds * 1000);
    await pool.query(
      `UPDATE otp_challenges
       SET code_hash = $1, expires_at = $2, attempts = 0, last_sent_at = $3
       WHERE id = $4`,
      [codeHash, expiresAt, now, challenge.id],
    );
    try {
      await sendOtpMail(challenge.email, challenge.purpose, code);
    } catch (error) {
      await pool
        .query('UPDATE otp_challenges SET invalidated_at = $1 WHERE id = $2', [now, challenge.id])
        .catch(() => undefined);
      throw error;
    }
    res.status(202).json({ accepted: true, expires_at: expiresAt.toISOString() });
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
