import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { writePendingOtp } from '../auth';
import { api } from './handlers';
import { server } from './server';
import { authResponse, baseUser, otpChallenge } from './fixtures';
import { renderAnonymous } from './utils';

function digits(): string[] {
  return Array.from({ length: 6 }, (_, index) =>
    (screen.getByLabelText(`Digit ${index + 1}`) as HTMLInputElement).value,
  );
}

function seedPending(overrides: Partial<Parameters<typeof writePendingOtp>[0]> = {}) {
  writePendingOtp({
    challenge_token: 'challenge-token',
    email: 'ada@example.com',
    purpose: 'login',
    return_to: '/',
    expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    last_sent_at: Date.now(),
    ...overrides,
  });
}

describe('authentication pages', () => {
  it('signs in with a password and emailed code, stores tokens and returns to a safe in-app path', async () => {
    const loginBodies: unknown[] = [];
    const verifyBodies: unknown[] = [];
    let tokensAuth: string | null = null;
    server.use(
      http.post(api('/v1/auth/login'), async ({ request }) => {
        loginBodies.push(await request.json());
        return HttpResponse.json(otpChallenge('login-challenge'), { status: 202 });
      }),
      http.post(api('/v1/auth/otp/verify'), async ({ request }) => {
        verifyBodies.push(await request.json());
        return HttpResponse.json(authResponse(baseUser));
      }),
      http.get(api('/v1/me/api-tokens'), ({ request }) => {
        tokensAuth = request.headers.get('authorization');
        return HttpResponse.json({ data: [] });
      }),
    );

    const user = userEvent.setup();
    renderAnonymous('/login?returnTo=/account');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Email'), 'ada@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Enter verification code' })).toBeInTheDocument();
    expect(screen.getByText(/ada@example\.com/)).toBeInTheDocument();
    expect(loginBodies).toEqual([{ email: 'ada@example.com', password: 'correct-horse-battery' }]);
    expect(localStorage.getItem('openremote.refresh_token')).toBeNull();
    expect(sessionStorage.getItem('openremote.otp_challenge')).toContain('login-challenge');

    const verifyButton = screen.getByRole('button', { name: 'Verify code' });
    expect(verifyButton).toBeDisabled();
    const first = screen.getByLabelText('Digit 1');
    await user.click(first);
    await user.keyboard('123456');
    expect(digits()).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(screen.getByLabelText('Digit 6')).toHaveFocus();
    expect(verifyButton).toBeEnabled();
    expect(verifyBodies).toEqual([]);

    await user.click(verifyButton);
    expect(await screen.findByRole('heading', { name: 'Account' })).toBeInTheDocument();
    expect(verifyBodies).toEqual([{ challenge_token: 'login-challenge', code: '123456' }]);
    expect(localStorage.getItem('openremote.refresh_token')).toBe('refresh-token');
    expect(sessionStorage.getItem('openremote.otp_challenge')).toBeNull();
    await waitFor(() => expect(tokensAuth).toBe('Bearer access-token'));
  });

  it('accepts pasted codes, submits with Enter, and rejects off-site returnTo values', async () => {
    const verifyBodies: unknown[] = [];
    server.use(
      http.post(api('/v1/auth/login'), () => HttpResponse.json(otpChallenge('login-challenge'), { status: 202 })),
      http.post(api('/v1/auth/otp/verify'), async ({ request }) => {
        verifyBodies.push(await request.json());
        return HttpResponse.json(authResponse(baseUser));
      }),
    );
    const user = userEvent.setup();
    renderAnonymous('/login?returnTo=//evil.example.com/steal');
    await user.type(screen.getByLabelText('Email'), 'ada@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Enter verification code' });

    const first = screen.getByLabelText('Digit 1');
    await user.click(first);
    fireEvent.paste(first, { clipboardData: { getData: () => '654321' } });
    expect(digits()).toEqual(['6', '5', '4', '3', '2', '1']);
    expect(screen.getByLabelText('Digit 6')).toHaveFocus();
    expect(verifyBodies).toEqual([]);

    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'Remote jobs' })).toBeInTheDocument();
    expect(verifyBodies).toEqual([{ challenge_token: 'login-challenge', code: '654321' }]);
  });

  it('shows an API error on failed login without opening a challenge', async () => {
    server.use(
      http.post(api('/v1/auth/login'), () =>
        HttpResponse.json(
          { title: 'Unauthorized', status: 401, detail: 'Invalid email or password' },
          { status: 401 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderAnonymous('/login');
    await user.type(screen.getByLabelText('Email'), 'ada@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Invalid email or password')).toBeInTheDocument();
    expect(sessionStorage.getItem('openremote.otp_challenge')).toBeNull();
  });

  it('registers and finishes creating the account with the emailed code', async () => {
    const bodies: unknown[] = [];
    const verifyBodies: unknown[] = [];
    server.use(
      http.post(api('/v1/auth/register'), async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(otpChallenge('signup-challenge'), { status: 202 });
      }),
      http.post(api('/v1/auth/otp/verify'), async ({ request }) => {
        verifyBodies.push(await request.json());
        return HttpResponse.json(authResponse(baseUser));
      }),
    );
    const user = userEvent.setup();
    renderAnonymous('/register');
    await user.type(screen.getByLabelText('Email'), 'new@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenoughpassword');
    await user.type(screen.getByLabelText('Confirm password'), 'longenoughpassword');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: 'Enter verification code' })).toBeInTheDocument();
    expect(screen.getByText(/new@example\.com/)).toBeInTheDocument();
    expect(bodies).toEqual([{ email: 'new@example.com', password: 'longenoughpassword' }]);
    expect(localStorage.getItem('openremote.refresh_token')).toBeNull();
    const pending = JSON.parse(sessionStorage.getItem('openremote.otp_challenge') ?? '{}') as {
      challenge_token?: string;
      purpose?: string;
    };
    expect(pending.challenge_token).toBe('signup-challenge');
    expect(pending.purpose).toBe('signup');

    await user.click(screen.getByLabelText('Digit 1'));
    await user.keyboard('246810');
    await user.click(screen.getByRole('button', { name: 'Verify code' }));

    expect(await screen.findByRole('heading', { name: 'Remote jobs' })).toBeInTheDocument();
    expect(verifyBodies).toEqual([{ challenge_token: 'signup-challenge', code: '246810' }]);
    expect(localStorage.getItem('openremote.refresh_token')).toBe('refresh-token');
  });

  it('requests a password reset with a generic confirmation', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(api('/v1/auth/password-reset/request'), async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ accepted: true }, { status: 202 });
      }),
    );
    const user = userEvent.setup();
    renderAnonymous('/forgot-password');
    await user.type(screen.getByLabelText('Email'), 'ada@example.com');
    await user.click(screen.getByRole('button', { name: 'Send reset instructions' }));
    expect(await screen.findByText(/If an account exists for that email address/)).toBeInTheDocument();
    expect(bodies).toEqual([{ email: 'ada@example.com' }]);
  });

  it('resets the password with the URL token and redirects to login', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(api('/v1/auth/password-reset/confirm'), async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ reset: true });
      }),
    );
    const user = userEvent.setup();
    renderAnonymous('/reset-password?token=reset-token-123');
    expect(screen.queryByLabelText('Reset token')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('New password'), 'brand-new-password');
    await user.click(screen.getByRole('button', { name: 'Update password' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(await screen.findByText(/Password updated/)).toBeInTheDocument();
    expect(bodies).toEqual([{ token: 'reset-token-123', new_password: 'brand-new-password' }]);
  });

  it('redirects anonymous visitors away from protected pages', async () => {
    renderAnonymous('/saved-jobs');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});

describe('verify OTP page', () => {
  it('explains when there is no pending verification', async () => {
    renderAnonymous('/verify-otp');
    expect(await screen.findByText(/No verification is in progress/)).toBeInTheDocument();
    const main = within(screen.getByRole('main'));
    expect(main.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(main.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/register');
  });

  it('survives a reload from sessionStorage and supports auto-advance and backspace', async () => {
    seedPending({ return_to: '/saved-jobs' });
    const first = renderAnonymous('/verify-otp');
    expect(await screen.findByRole('heading', { name: 'Enter verification code' })).toBeInTheDocument();
    expect(screen.getByText(/ada@example\.com/)).toBeInTheDocument();
    first.unmount();

    const user = userEvent.setup();
    renderAnonymous('/verify-otp');
    expect(await screen.findByRole('heading', { name: 'Enter verification code' })).toBeInTheDocument();
    const verifyButton = screen.getByRole('button', { name: 'Verify code' });
    await user.click(screen.getByLabelText('Digit 1'));
    await user.keyboard('12');
    expect(digits()).toEqual(['1', '2', '', '', '', '']);
    expect(screen.getByLabelText('Digit 3')).toHaveFocus();

    await user.keyboard('{Backspace}');
    expect(digits()).toEqual(['1', '', '', '', '', '']);
    expect(screen.getByLabelText('Digit 2')).toHaveFocus();

    await user.keyboard('2345');
    expect(digits()).toEqual(['1', '2', '3', '4', '5', '']);
    expect(verifyButton).toBeDisabled();
    await user.keyboard('6');
    expect(digits()).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(verifyButton).toBeEnabled();
  });

  it('resends a fresh code with the same challenge token and starts the cooldown', async () => {
    const expiresAt = new Date(Date.now() + 20 * 60_000).toISOString();
    const bodies: unknown[] = [];
    seedPending({
      challenge_token: 'resend-challenge',
      email: 'resend@example.com',
      last_sent_at: Date.now() - 60_000,
    });
    server.use(
      http.post(api('/v1/auth/otp/resend'), async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ accepted: true, expires_at: expiresAt }, { status: 202 });
      }),
    );
    const user = userEvent.setup();
    renderAnonymous('/verify-otp');

    const resendButton = await screen.findByRole('button', { name: 'Resend code' });
    expect(resendButton).toBeEnabled();
    await user.click(resendButton);

    expect(await screen.findByText('A new code has been sent.')).toBeInTheDocument();
    expect(bodies).toEqual([{ challenge_token: 'resend-challenge' }]);
    const stored = JSON.parse(sessionStorage.getItem('openremote.otp_challenge') ?? '{}') as {
      challenge_token?: string;
      expires_at?: string;
      last_sent_at?: number;
    };
    expect(stored.challenge_token).toBe('resend-challenge');
    expect(stored.expires_at).toBe(expiresAt);
    expect(stored.last_sent_at).toBeGreaterThan(Date.now() - 5_000);
    const coolingDown = screen.getByRole('button', { name: /Resend code \(\d+s\)/ });
    expect(coolingDown).toBeDisabled();
  });

  it('keeps the challenge active after a normal wrong-code error', async () => {
    seedPending();
    server.use(
      http.post(api('/v1/auth/otp/verify'), () =>
        HttpResponse.json(
          { title: 'Bad Request', status: 400, detail: 'Incorrect code. 4 attempts remaining.' },
          { status: 400 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderAnonymous('/verify-otp');
    await user.click(await screen.findByLabelText('Digit 1'));
    await user.keyboard('000000');
    await user.click(screen.getByRole('button', { name: 'Verify code' }));

    expect(await screen.findByText('Incorrect code. 4 attempts remaining.')).toBeInTheDocument();
    expect(digits()).toEqual(['', '', '', '', '', '']);
    expect(screen.queryByRole('link', { name: 'Start over' })).not.toBeInTheDocument();
    expect(sessionStorage.getItem('openremote.otp_challenge')).not.toBeNull();
  });

  it('offers Start over when a code is exhausted and clears the pending challenge', async () => {
    seedPending({ purpose: 'signup', return_to: '/jobs/123' });
    server.use(
      http.post(api('/v1/auth/otp/verify'), () =>
        HttpResponse.json(
          { title: 'Bad Request', status: 400, detail: 'Too many attempts. Start over to get a new code.' },
          { status: 400 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderAnonymous('/verify-otp');
    await user.click(await screen.findByLabelText('Digit 1'));
    await user.keyboard('000000');
    await user.click(screen.getByRole('button', { name: 'Verify code' }));

    expect(await screen.findByText(/Too many attempts/)).toBeInTheDocument();
    const startOver = screen.getByRole('link', { name: 'Start over' });
    expect(startOver).toHaveAttribute('href', '/register');
    expect(screen.queryByRole('button', { name: 'Verify code' })).not.toBeInTheDocument();

    await user.click(startOver);
    expect(await screen.findByRole('heading', { name: 'Create an account' })).toBeInTheDocument();
    expect(sessionStorage.getItem('openremote.otp_challenge')).toBeNull();
  });

  it('treats an expired challenge as terminal immediately', async () => {
    seedPending({
      purpose: 'login',
      expires_at: new Date(Date.now() - 1000).toISOString(),
    });
    renderAnonymous('/verify-otp');
    expect(await screen.findByText(/verification code has expired/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start over' })).toHaveAttribute('href', '/login');
    expect(screen.queryByLabelText('Digit 1')).not.toBeInTheDocument();
  });

  it('returns to login without a session when cancelling', async () => {
    seedPending({ purpose: 'login' });
    const user = userEvent.setup();
    renderAnonymous('/verify-otp');
    await user.click(await screen.findByRole('link', { name: 'Back to sign in' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(sessionStorage.getItem('openremote.otp_challenge')).toBeNull();
    expect(localStorage.getItem('openremote.refresh_token')).toBeNull();
  });
});
