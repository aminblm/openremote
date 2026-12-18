import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../../api/client';
import type { Member } from '../../api/types';
import { useAuth } from '../../auth';
import { useConsoleContext } from './ConsoleLayout';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  useToast,
} from '../../components/ui';
import { formatDate } from '../../lib/format';

type PendingAction =
  | { kind: 'remove'; member: Member }
  | { kind: 'leave' }
  | { kind: 'transfer'; member: Member };

export function MembersPage() {
  const { companyId, role, company } = useConsoleContext();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const isOwner = role === 'owner';
  const [email, setEmail] = useState('');
  const [newRole, setNewRole] = useState<'member' | 'owner'>('member');
  const [addError, setAddError] = useState<unknown>(null);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['members', companyId],
    queryFn: () => api<{ data: Member[] }>(`/v1/companies/${companyId}/members`),
  });

  const members = query.data?.data ?? [];
  const owners = members.filter((m) => m.role === 'owner');
  const soleOwner = owners.length === 1 ? owners[0] : null;
  const isSoleOwner = soleOwner?.user_id === user?.id;

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['members', companyId] });
    await queryClient.invalidateQueries({ queryKey: ['my-companies'] });
  };

  const addMember = async (event: FormEvent) => {
    event.preventDefault();
    setAddError(null);
    setAdding(true);
    try {
      await api(`/v1/companies/${companyId}/members`, {
        method: 'POST',
        body: { email: email.trim(), role: newRole },
      });
      setEmail('');
      setNewRole('member');
      await refreshAll();
      notify('Member added');
    } catch (err) {
      setAddError(err);
    } finally {
      setAdding(false);
    }
  };

  const runPending = async () => {
    if (!pending) return;
    setBusy(true);
    setActionError(null);
    try {
      if (pending.kind === 'remove') {
        await api<void>(`/v1/companies/${companyId}/members/${pending.member.user_id}`, { method: 'DELETE' });
        notify('Member removed');
      } else if (pending.kind === 'leave') {
        await api<void>(`/v1/companies/${companyId}/members/me`, { method: 'DELETE' });
        notify('You left the Company');
        await queryClient.invalidateQueries({ queryKey: ['my-companies'] });
        navigate('/console');
        return;
      } else {
        await api(`/v1/companies/${companyId}/transfer-ownership`, {
          method: 'POST',
          body: { user_id: pending.member.user_id },
        });
        notify('Ownership transferred');
      }
      await refreshAll();
      setPending(null);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const dialogCopy = () => {
    if (!pending) return null;
    if (pending.kind === 'remove') {
      return {
        title: 'Remove member?',
        confirm: 'Remove member',
        body: `${pending.member.email} will lose access to ${company.name}.`,
      };
    }
    if (pending.kind === 'leave') {
      return {
        title: 'Leave this Company?',
        confirm: 'Leave Company',
        body: `You will lose access to ${company.name}'s console.`,
      };
    }
    return {
      title: 'Transfer ownership?',
      confirm: 'Transfer ownership',
      body: `${pending.member.email} will become an owner of ${company.name}, and you will become a regular member.`,
    };
  };
  const copy = dialogCopy();

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Members" description={`People who can manage Jobs for ${company.name}.`} />

      {query.isLoading && <Spinner label="Loading members" />}
      {query.isError && <Alert>{errorMessage(query.error)}</Alert>}
      {query.data && (
        <ul className="card divide-y divide-slate-100">
          {members.map((member) => {
            const isSelf = member.user_id === user?.id;
            const isLastOwner = member.role === 'owner' && owners.length <= 1;
            return (
              <li key={member.user_id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">{member.email}</span>
                    {isSelf && <Badge tone="sky">You</Badge>}
                    <Badge tone={member.role === 'owner' ? 'green' : 'slate'}>{member.role}</Badge>
                  </div>
                  <p className="text-xs text-slate-500">Joined {formatDate(member.created_at)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {isOwner && !isSelf && (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setActionError(null);
                          setPending({ kind: 'transfer', member });
                        }}
                      >
                        Transfer ownership
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={isLastOwner}
                        title={isLastOwner ? 'The last owner cannot be removed' : undefined}
                        onClick={() => {
                          setActionError(null);
                          setPending({ kind: 'remove', member });
                        }}
                      >
                        Remove
                      </Button>
                    </>
                  )}
                  {isSelf && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isLastOwner}
                      title={isLastOwner ? 'The last owner cannot leave the Company' : undefined}
                      onClick={() => {
                        setActionError(null);
                        setPending({ kind: 'leave' });
                      }}
                    >
                      Leave Company
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {isSoleOwner && (
        <p className="mt-2 text-xs text-slate-500">
          You are the last owner. Promote another member to owner or transfer ownership before leaving.
        </p>
      )}
      {actionError && <Alert className="mt-3">{actionError}</Alert>}

      {isOwner ? (
        <section className="card mt-6 p-6">
          <h2 className="text-base font-semibold text-slate-900">Add a member</h2>
          <p className="mt-1 text-sm text-slate-600">Add an existing openremote User by email.</p>
          <form onSubmit={addMember} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field label="Email" htmlFor="member-email" className="flex-1" error={addError ? errorMessage(addError) : undefined}>
              <Input
                id="member-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </Field>
            <Field label="Role" htmlFor="member-role" className="sm:w-36">
              <Select
                id="member-role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as 'member' | 'owner')}
              >
                <option value="member">Member</option>
                <option value="owner">Owner</option>
              </Select>
            </Field>
            <Button type="submit" loading={adding}>
              Add member
            </Button>
          </form>
        </section>
      ) : (
        <p className="mt-6 text-sm text-slate-600">Only Company owners can add or remove members.</p>
      )}

      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={() => void runPending()}
        title={copy?.title ?? ''}
        confirmLabel={copy?.confirm}
        loading={busy}
        danger={pending?.kind !== 'transfer'}
      >
        <p>{copy?.body}</p>
        {actionError && <Alert className="mt-3">{actionError}</Alert>}
      </ConfirmDialog>
    </div>
  );
}
