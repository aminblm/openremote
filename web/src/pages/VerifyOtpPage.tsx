import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ApiError, api, errorMessage } from '../api/client';
import type { OtpResendResponse } from '../api/types';
import {
  OTP_RESEND_COOLDOWN_MS,
  clearPendingOtp,
  readPendingOtp,
  useAuth,
  writePendingOtp,
  type PendingOtp,
} from '../auth';
import { Alert, Button } from '../components/ui';
import { AuthShell } from './AuthPages';

function emptyDigits(): string[] {
  return Array(6).fill('');
}

function terminalOtpDetail(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 400) return null;
  const detail = error.problem.detail ?? '';
  if (/too many attempts|invalid or expired/i.test(detail)) return detail;
  return null;
}

export function VerifyOtpPage() {
  const { status, verifyOtp } = useAuth();
  const navigate = useNavigate();
  const [pending, setPending] = useState<PendingOtp | null>(() => readPendingOtp());
  const [digits, setDigits] = useState<string[]>(emptyDigits);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [terminal, setTerminal] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  if (status === 'authenticated') {
    return <Navigate to={pending?.return_to ?? '/'} replace />;
  }

  if (!pending) {
    return (
      <AuthShell title="Enter verification code">
        <div className="space-y-4">
          <Alert>No verification is in progress. Sign in or create an account to get a new code.</Alert>
          <div className="flex items-center justify-between text-sm">
            <Link to="/login" className="font-medium text-emerald-700">
              Sign in
            </Link>
            <Link to="/register" className="font-medium text-emerald-700">
              Create an account
            </Link>
          </div>
        </div>
      </AuthShell>
    );
  }

  const code = digits.join('');
  const expired = new Date(pending.expires_at).getTime() <= now;
  const cooldownRemaining = Math.max(
    0,
    Math.ceil((pending.last_sent_at + OTP_RESEND_COOLDOWN_MS - now) / 1000),
  );
  const backPath = pending.purpose === 'login' ? '/login' : '/register';
  const backLabel = pending.purpose === 'login' ? 'Back to sign in' : 'Back to sign up';
  const subtitle = `We emailed a 6-digit code to ${pending.email}.`;

  if (terminal || expired) {
    const message = terminal ?? 'Your verification code has expired. Start over to get a new code.';
    const startPath = pending.purpose === 'login' ? '/login' : '/register';
    return (
      <AuthShell title="Enter verification code" subtitle={subtitle}>
        <div className="space-y-4">
          <Alert>{message}</Alert>
          <Link
            to={startPath}
            state={{ returnTo: pending.return_to }}
            onClick={() => clearPendingOtp()}
            className="text-sm font-medium text-emerald-700"
          >
            Start over
          </Link>
        </div>
      </AuthShell>
    );
  }

  const submit = async () => {
    if (code.length !== 6 || submitting) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await verifyOtp(pending.challenge_token, code);
      navigate(pending.return_to, { replace: true });
    } catch (err) {
      const dead = terminalOtpDetail(err);
      if (dead) {
        setTerminal(dead);
      } else {
        setError(errorMessage(err));
        setDigits(emptyDigits());
        inputRefs.current[0]?.focus();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit();
  };

  const resend = async () => {
    if (resending || cooldownRemaining > 0) return;
    setError(null);
    setNotice(null);
    setResending(true);
    try {
      const res = await api<OtpResendResponse>('/v1/auth/otp/resend', {
        method: 'POST',
        body: { challenge_token: pending.challenge_token },
        token: null,
      });
      const stamp = Date.now();
      const updated: PendingOtp = {
        ...pending,
        expires_at: res.expires_at,
        last_sent_at: stamp,
      };
      writePendingOtp(updated);
      setPending(updated);
      setNow(stamp);
      setDigits(emptyDigits());
      setNotice('A new code has been sent.');
      inputRefs.current[0]?.focus();
    } catch (err) {
      const dead = terminalOtpDetail(err);
      if (dead) setTerminal(dead);
      else setError(errorMessage(err));
    } finally {
      setResending(false);
    }
  };

  const fillFrom = (start: number, incoming: string, focusAt?: number) => {
    const clean = incoming.replace(/\D/g, '');
    setDigits((previous) => {
      const next = [...previous];
      if (!clean) {
        next[start] = '';
        return next;
      }
      for (let i = 0; i < clean.length && start + i < 6; i += 1) {
        next[start + i] = clean[i];
      }
      return next;
    });
    if (focusAt !== undefined) {
      inputRefs.current[Math.min(5, Math.max(0, focusAt))]?.focus();
    }
  };

  const handleChange = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, '');
    setError(null);
    if (!clean) {
      fillFrom(index, '');
      return;
    }
    if (clean.length > 1) {
      fillFrom(index, clean, index + clean.length);
    } else {
      fillFrom(index, clean, index < 5 ? index + 1 : index);
    }
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      if (code.length === 6 && !submitting) {
        event.preventDefault();
        void submit();
      }
      return;
    }
    if (event.key === 'Backspace') {
      event.preventDefault();
      if (digits[index] !== '') {
        fillFrom(index, '');
      } else if (index > 0) {
        fillFrom(index - 1, '', index - 1);
      }
      return;
    }
    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      inputRefs.current[index - 1]?.focus();
    }
    if (event.key === 'ArrowRight' && index < 5) {
      event.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '');
    if (!pasted) return;
    setError(null);
    if (pasted.length >= 6) {
      fillFrom(0, pasted.slice(0, 6), 5);
    } else {
      fillFrom(index, pasted, index + pasted.length);
    }
  };

  return (
    <AuthShell title="Enter verification code" subtitle={subtitle}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {notice && <Alert tone="success">{notice}</Alert>}
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-between gap-2" role="group" aria-label="6-digit verification code">
          {digits.map((digit, index) => (
            <input
              key={index}
              ref={(element) => {
                inputRefs.current[index] = element;
              }}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={1}
              autoComplete={index === 0 ? 'one-time-code' : 'off'}
              aria-label={`Digit ${index + 1}`}
              value={digit}
              onChange={(event) => handleChange(index, event.target.value)}
              onKeyDown={(event) => handleKeyDown(index, event)}
              onPaste={(event) => handlePaste(index, event)}
              onFocus={(event) => event.target.select()}
              className="h-12 w-10 rounded-lg border border-slate-300 bg-white text-center text-lg font-semibold text-slate-900 shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
            />
          ))}
        </div>
        <Button type="submit" loading={submitting} disabled={code.length !== 6 || submitting} className="w-full">
          Verify code
        </Button>
        <div className="flex items-center justify-between gap-3 text-sm">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={resending}
            disabled={resending || cooldownRemaining > 0}
            onClick={() => void resend()}
          >
            {cooldownRemaining > 0 ? `Resend code (${cooldownRemaining}s)` : 'Resend code'}
          </Button>
          <Link
            to={backPath}
            state={{ returnTo: pending.return_to }}
            onClick={() => clearPendingOtp()}
            className="font-medium text-emerald-700"
          >
            {backLabel}
          </Link>
        </div>
      </form>
    </AuthShell>
  );
}
