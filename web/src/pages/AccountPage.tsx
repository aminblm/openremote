import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../auth';
import {
  Alert,
  Button,
  ConfirmDialog,
  Field,
  Input,
  PageHeader,
  Spinner,
  useToast,
} from '../components/ui';
import { formatDate } from '../lib/format';

interface ApiTokenSummary {
  id: string;
  name: string;
  token_prefix: string;
  last_used_at: string | null;
  created_at: string;
}

interface ApiTokenCreated {
  id: string;
  name: string;
  token: string;
  token_prefix: string;
  created_at: string;
}

export function AccountPage() {
  const { user, endSession } = useAuth();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [resent, setResent] = useState(false);
  const [resending, setResending] = useState(false);
  const [tokenName, setTokenName] = useState('');
  const [createdToken, setCreatedToken] = useState<ApiTokenCreated | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const tokensQuery = useQuery({
    queryKey: ['api-tokens'],
    queryFn: () => api<{ data: ApiTokenSummary[] }>('/v1/me/api-tokens'),
  });

  const createToken = async (event: FormEvent) => {
    event.preventDefault();
    setTokenError(null);
    try {
      const created = await api<ApiTokenCreated>('/v1/me/api-tokens', {
        method: 'POST',
        body: { name: tokenName.trim() },
      });
      setCreatedToken(created);
      setTokenName('');
      await queryClient.invalidateQueries({ queryKey: ['api-tokens'] });
    } catch (error) {
      setTokenError(errorMessage(error));
    }
  };

  const revokeToken = async (tokenId: string) => {
    try {
      await api<void>(`/v1/me/api-tokens/${tokenId}`, { method: 'DELETE' });
      if (createdToken?.id === tokenId) setCreatedToken(null);
      await queryClient.invalidateQueries({ queryKey: ['api-tokens'] });
      notify('API token revoked');
    } catch (error) {
      notify(errorMessage(error), 'error');
    }
  };

  const resend = async () => {
    setResending(true);
    try {
      await api('/v1/auth/verify-email/resend', { method: 'POST' });
      setResent(true);
      notify('If your email is unverified, a new link is on its way');
    } catch (error) {
      notify(errorMessage(error), 'error');
    } finally {
      setResending(false);
    }
  };

  const deleteAccount = async () => {
    setDeleteError(null);
    setDeleting(true);
    try {
      await api<void>('/v1/me', { method: 'DELETE', body: { password: deletePassword } });
      queryClient.clear();
      endSession('/');
      notify('Your account has been deleted');
    } catch (error) {
      setDeleteError(errorMessage(error));
    } finally {
      setDeleting(false);
    }
  };

  if (!user) return <Spinner />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Account" description="Manage your openremote account." />

      <section className="card p-6">
        <h2 className="text-base font-semibold text-slate-900">Profile</h2>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">Email</dt>
            <dd className="font-medium text-slate-900">{user.email}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Email status</dt>
            <dd className="font-medium text-slate-900">
              {user.email_verified ? 'Verified' : 'Not verified'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Account created</dt>
            <dd className="font-medium text-slate-900">{formatDate(user.created_at)}</dd>
          </div>
        </dl>
        {!user.email_verified && (
          <div className="mt-4">
            {resent ? (
              <Alert tone="success">Verification email sent. Check your inbox for the new link.</Alert>
            ) : (
              <Button variant="secondary" onClick={() => void resend()} loading={resending}>
                Resend verification email
              </Button>
            )}
          </div>
        )}
        <p className="mt-4 text-sm text-slate-600">
          <Link to="/account/profile">Edit candidate profile</Link> ·{' '}
          <Link to="/account/applications">My applications</Link>
        </p>
      </section>

      <section className="card p-6">
        <h2 className="text-base font-semibold text-slate-900">Personal API tokens</h2>
        <p className="mt-1 text-sm text-slate-600">
          Use API tokens for scripts and automation. Treat them like passwords.
        </p>
        <form onSubmit={createToken} className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
          <Field label="Token name" htmlFor="token-name" className="flex-1">
            <Input
              id="token-name"
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              maxLength={80}
              placeholder="e.g. CI script"
              required
            />
          </Field>
          <Button type="submit">Create token</Button>
        </form>
        {tokenError && <Alert className="mt-3">{tokenError}</Alert>}
        {createdToken && (
          <Alert tone="success" className="mt-3">
            <p className="font-medium">Copy your new token now — it will not be shown again:</p>
            <code className="mt-1 block break-all rounded bg-white p-2 text-xs" data-testid="created-token">
              {createdToken.token}
            </code>
          </Alert>
        )}
        <div className="mt-4">
          {tokensQuery.isLoading && <Spinner label="Loading tokens" />}
          {tokensQuery.isError && <Alert>{errorMessage(tokensQuery.error)}</Alert>}
          {tokensQuery.data && tokensQuery.data.data.length === 0 && (
            <p className="text-sm text-slate-500">No active API tokens.</p>
          )}
          {tokensQuery.data && tokensQuery.data.data.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {tokensQuery.data.data.map((token) => (
                <li key={token.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div>
                    <p className="font-medium text-slate-900">{token.name}</p>
                    <p className="text-xs text-slate-500">
                      {token.token_prefix}… · created {formatDate(token.created_at)}
                      {token.last_used_at ? ` · last used ${formatDate(token.last_used_at)}` : ''}
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => void revokeToken(token.id)}>
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="card border-rose-200 p-6">
        <h2 className="text-base font-semibold text-rose-800">Delete account</h2>
        <p className="mt-1 text-sm text-slate-600">
          This permanently removes your personal data, saved jobs, candidate profile and applications. A sole owner of a
          Company must transfer ownership or delete the Company first.
        </p>
        <Button variant="danger" className="mt-4" onClick={() => setDeleteOpen(true)}>
          Delete my account
        </Button>
      </section>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void deleteAccount()}
        title="Delete your account?"
        confirmLabel="Delete account"
        loading={deleting}
      >
        <p>This action cannot be undone. Confirm your password to continue.</p>
        {deleteError && <Alert className="mt-3">{deleteError}</Alert>}
        <Field label="Password" htmlFor="delete-password" className="mt-3">
          <Input
            id="delete-password"
            type="password"
            value={deletePassword}
            onChange={(e) => setDeletePassword(e.target.value)}
            autoComplete="current-password"
          />
        </Field>
      </ConfirmDialog>
    </div>
  );
}
