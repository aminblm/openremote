import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { api } from './handlers';
import { server } from './server';
import { authResponse, baseUser } from './fixtures';
import { renderAnonymous } from './utils';

describe('authentication pages', () => {
  it('signs in, stores tokens and returns to a safe in-app path', async () => {
    const bodies: unknown[] = [];
    let tokensAuth: string | null = null;
    server.use(
      http.post(api('/v1/auth/login'), async ({ request }) => {
        bodies.push(await request.json());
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

    expect(await screen.findByRole('heading', { name: 'Account' })).toBeInTheDocument();
    expect(bodies).toEqual([{ email: 'ada@example.com', password: 'correct-horse-battery' }]);
    expect(localStorage.getItem('openremote.refresh_token')).toBe('refresh-token');
    await waitFor(() => expect(tokensAuth).toBe('Bearer access-token'));
  });

  it('rejects off-site returnTo values and falls back to the job list', async () => {
    server.use(
      http.post(api('/v1/auth/login'), () => HttpResponse.json(authResponse(baseUser))),
    );
    const user = userEvent.setup();
    renderAnonymous('/login?returnTo=//evil.example.com/steal');
    await user.type(screen.getByLabelText('Email'), 'ada@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Remote jobs' })).toBeInTheDocument();
  });

  it('shows an API error on failed login', async () => {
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
  });

  it('registers and signs the new user in', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(api('/v1/auth/register'), async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(authResponse({ ...baseUser, email_verified: false }), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderAnonymous('/register');
    await user.type(screen.getByLabelText('Email'), 'new@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenoughpassword');
    await user.type(screen.getByLabelText('Confirm password'), 'longenoughpassword');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: 'Remote jobs' })).toBeInTheDocument();
    expect(bodies).toEqual([{ email: 'new@example.com', password: 'longenoughpassword' }]);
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

  it('verifies email on mount using the token in the URL', async () => {
    let verifiedToken: unknown = null;
    server.use(
      http.post(api('/v1/auth/verify-email'), async ({ request }) => {
        verifiedToken = ((await request.json()) as { token: string }).token;
        return HttpResponse.json({ verified: true });
      }),
    );
    renderAnonymous('/verify-email?token=verify-token-456');
    expect(await screen.findByText(/email address has been verified/i)).toBeInTheDocument();
    expect(verifiedToken).toBe('verify-token-456');
  });

  it('redirects anonymous visitors away from protected pages', async () => {
    renderAnonymous('/saved-jobs');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});
