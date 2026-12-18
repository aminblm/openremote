import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../auth';
import { safeReturnTo } from '../lib/format';
import { Alert, Button, Field, Input, PageHeader, Spinner } from '../components/ui';

function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title={title} description={subtitle} />
      <div className="card p-6">{children}</div>
    </div>
  );
}

export function LoginPage() {
  const { user, status, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state ?? {}) as { returnTo?: string; message?: string };
  const [searchParams] = useSearchParams();
  const returnTo = safeReturnTo(state.returnTo ?? searchParams.get('returnTo') ?? '/');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'authenticated' && user) return <Navigate to={returnTo} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(returnTo, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell title="Sign in" subtitle="Welcome back to openremote.">
      <form onSubmit={submit} className="space-y-4">
        {state.message && <Alert tone="success">{state.message}</Alert>}
        {error && <Alert>{error}</Alert>}
        <Field label="Email" htmlFor="login-email">
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        <Field label="Password" htmlFor="login-password">
          <Input
            id="login-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        <Button type="submit" loading={submitting} className="w-full">
          Sign in
        </Button>
        <div className="flex items-center justify-between text-sm">
          <Link to="/forgot-password">Forgot password?</Link>
          <Link to="/register" state={{ returnTo }} className="font-medium text-emerald-700">
            Create an account
          </Link>
        </div>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { user, status, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state ?? {}) as { returnTo?: string };
  const returnTo = safeReturnTo(state.returnTo ?? '/');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'authenticated' && user) return <Navigate to={returnTo} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError('Passwords do not match');
      return;
    }
    setSubmitting(true);
    try {
      await register(email.trim(), password);
      navigate(returnTo, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell title="Create an account" subtitle="Save jobs, apply through openremote, and manage companies.">
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Email" htmlFor="register-email">
          <Input
            id="register-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        <Field label="Password" htmlFor="register-password" hint="At least 8 characters">
          <Input
            id="register-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        <Field label="Confirm password" htmlFor="register-confirm">
          <Input
            id="register-confirm"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
        </Field>
        <Button type="submit" loading={submitting} className="w-full">
          Create account
        </Button>
        <p className="text-center text-sm text-slate-600">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api('/v1/auth/password-reset/request', { method: 'POST', body: { email: email.trim() }, token: null });
      setSent(true);
    } catch (err) {
      // Only show errors for malformed input; the API is intentionally generic.
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell title="Forgot password" subtitle="Enter your email to receive a reset link.">
      {sent ? (
        <div className="space-y-4">
          <Alert tone="success">
            If an account exists for that email address, we've sent password reset instructions.
          </Alert>
          <Link to="/login" className="text-sm font-medium text-emerald-700">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert>{error}</Alert>}
          <Field label="Email" htmlFor="forgot-email">
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </Field>
          <Button type="submit" loading={submitting} className="w-full">
            Send reset instructions
          </Button>
          <p className="text-center text-sm text-slate-600">
            <Link to="/login">Back to sign in</Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const tokenParam = searchParams.get('token') ?? '';
  const [token, setToken] = useState(tokenParam);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api('/v1/auth/password-reset/confirm', {
        method: 'POST',
        body: { token, new_password: password },
        token: null,
      });
      navigate('/login', { replace: true, state: { message: 'Password updated. Sign in with your new password.' } });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell title="Reset password" subtitle="Choose a new password for your account.">
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        {!tokenParam && (
          <Field label="Reset token" htmlFor="reset-token" hint="Paste the token from your reset email">
            <Input id="reset-token" value={token} onChange={(e) => setToken(e.target.value)} required />
          </Field>
        )}
        <Field label="New password" htmlFor="reset-password" hint="At least 8 characters">
          <Input
            id="reset-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        <Button type="submit" loading={submitting} className="w-full">
          Update password
        </Button>
        <p className="text-center text-sm text-slate-600">
          <Link to="/login">Back to sign in</Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const { user, refreshUser } = useAuth();
  const [state, setState] = useState<'loading' | 'success' | 'error'>(token ? 'loading' : 'error');
  const [message, setMessage] = useState(token ? '' : 'No verification token was provided.');
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) {
      if (!token) {
        setState('error');
        setMessage('No verification token was provided.');
      }
      return;
    }
    started.current = true;
    api('/v1/auth/verify-email', { method: 'POST', body: { token }, token: null })
      .then(async () => {
        setState('success');
        if (user) await refreshUser();
      })
      .catch((error) => {
        setState('error');
        setMessage(errorMessage(error));
      });
  }, [token, user, refreshUser]);

  return (
    <AuthShell title="Verify email">
      {state === 'loading' && <Spinner label="Verifying your email" />}
      {state === 'success' && (
        <div className="space-y-4">
          <Alert tone="success">Your email address has been verified. Thank you!</Alert>
          <Link to={user ? '/account' : '/login'} className="text-sm font-medium text-emerald-700">
            {user ? 'Go to your account' : 'Sign in'}
          </Link>
        </div>
      )}
      {state === 'error' && (
        <div className="space-y-4">
          <Alert>{message || 'This verification link is invalid or has expired.'}</Alert>
          <p className="text-sm text-slate-600">
            Sign in and request a new verification email from your <Link to="/account">account page</Link>.
          </p>
        </div>
      )}
    </AuthShell>
  );
}
