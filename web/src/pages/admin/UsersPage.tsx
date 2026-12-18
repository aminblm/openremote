import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { api, errorMessage } from '../../api/client';
import type { AdminUser, Pagination } from '../../api/types';
import { useAuth } from '../../auth';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Input,
  PaginationBar,
  Select,
  Spinner,
  useToast,
} from '../../components/ui';
import { formatDate } from '../../lib/format';

const PAGE_SIZE = 20;

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const emailParam = searchParams.get('email') ?? '';
  const suspended = searchParams.get('suspended') ?? '';
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const [emailDraft, setEmailDraft] = useState(emailParam);
  const [pending, setPending] = useState<{ user: AdminUser; action: 'suspend' | 'unsuspend' } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const { notify } = useToast();

  useEffect(() => setEmailDraft(emailParam), [emailParam]);

  const offset = (page - 1) * PAGE_SIZE;
  const qs = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (emailParam.trim()) qs.set('email', emailParam.trim());
  if (suspended === 'true' || suspended === 'false') qs.set('suspended', suspended);

  const query = useQuery({
    queryKey: ['admin-users', qs.toString()],
    queryFn: () => api<{ data: AdminUser[]; pagination: Pagination }>(`/v1/admin/users?${qs.toString()}`),
  });

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (!value) next.delete(key);
      else next.set(key, value);
    }
    setSearchParams(next);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    update({ email: emailDraft.trim() || null, page: null });
  };

  const runPending = async () => {
    if (!pending) return;
    setBusyId(pending.user.id);
    try {
      await api<AdminUser>(`/v1/admin/users/${pending.user.id}/${pending.action}`, { method: 'POST' });
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      notify(pending.action === 'suspend' ? 'User suspended' : 'User unsuspended');
      setPending(null);
    } catch (error) {
      notify(errorMessage(error), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <form onSubmit={submit} className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end" role="search">
        <Field label="Search by email" htmlFor="user-email" className="flex-1">
          <Input
            id="user-email"
            value={emailDraft}
            onChange={(e) => setEmailDraft(e.target.value)}
            placeholder="name@example.com"
          />
        </Field>
        <Field label="Status" htmlFor="user-status" className="sm:w-44">
          <Select
            id="user-status"
            value={suspended}
            onChange={(e) => update({ suspended: e.target.value || null, page: null })}
          >
            <option value="">All</option>
            <option value="false">Active</option>
            <option value="true">Suspended</option>
          </Select>
        </Field>
        <Button type="submit">
          <Search className="h-4 w-4" aria-hidden="true" />
          Search
        </Button>
      </form>

      {query.isLoading && <Spinner label="Loading users" />}
      {query.isError && <Alert>{errorMessage(query.error)}</Alert>}
      {query.data && query.data.data.length === 0 && (
        <div className="card p-8 text-center text-sm text-slate-600">No users match these filters.</div>
      )}
      {query.data && query.data.data.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Users</caption>
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Created</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {query.data.data.map((user) => {
                const isSelf = user.id === currentUser?.id;
                return (
                  <tr key={user.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {user.email}
                      {isSelf && (
                        <Badge tone="sky" className="ml-2">
                          You
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {user.is_admin ? <Badge tone="violet">Admin</Badge> : <Badge>User</Badge>}
                    </td>
                    <td className="px-4 py-3">
                      {user.suspended ? <Badge tone="rose">Suspended</Badge> : <Badge tone="green">Active</Badge>}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(user.created_at)}</td>
                    <td className="px-4 py-3 text-right">
                      {user.suspended ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busyId === user.id && pending?.action === 'unsuspend'}
                          disabled={isSelf || busyId !== null}
                          onClick={() => setPending({ user, action: 'unsuspend' })}
                        >
                          Unsuspend
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="danger"
                          loading={busyId === user.id && pending?.action === 'suspend'}
                          disabled={isSelf || busyId !== null}
                          title={isSelf ? 'You cannot suspend yourself' : undefined}
                          onClick={() => setPending({ user, action: 'suspend' })}
                        >
                          Suspend
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {query.data && (
        <PaginationBar
          total={query.data.pagination.total}
          limit={PAGE_SIZE}
          offset={offset}
          onPage={(nextOffset) => update({ page: nextOffset === 0 ? null : String(nextOffset / PAGE_SIZE + 1) })}
        />
      )}

      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={() => void runPending()}
        title={pending?.action === 'suspend' ? 'Suspend this User?' : 'Unsuspend this User?'}
        confirmLabel={pending?.action === 'suspend' ? 'Suspend User' : 'Unsuspend User'}
        danger={pending?.action === 'suspend'}
        loading={busyId !== null}
      >
        {pending?.action === 'suspend' ? (
          <p>
            {pending.user.email} will be signed out everywhere and will no longer be able to sign in, use API tokens, or
            have their Jobs shown publicly until unsuspended.
          </p>
        ) : (
          <p>{pending?.user.email} will be able to sign in and use openremote again.</p>
        )}
      </ConfirmDialog>
    </div>
  );
}
